import crypto from "node:crypto";
import net from "node:net";
import tls from "node:tls";
import { getEnv, type AppEnv } from "../env";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  idempotencyKey?: string;
}

export interface MailSendResult {
  messageId: string;
  accepted: boolean;
}

export interface MailAdapter {
  send(message: MailMessage): Promise<MailSendResult>;
}

export class FakeMailAdapter implements MailAdapter {
  public readonly sentMessages: MailMessage[] = [];
  private nextError: Error | null = null;
  private sequence = 0;

  failNext(error: Error): void {
    this.nextError = error;
  }

  clear(): void {
    this.sentMessages.length = 0;
    this.nextError = null;
  }

  async send(message: MailMessage): Promise<MailSendResult> {
    if (this.nextError) {
      const err = this.nextError;
      this.nextError = null;
      throw err;
    }

    this.sentMessages.push({ ...message });
    this.sequence += 1;
    return {
      messageId: `fake-mail-${this.sequence}`,
      accepted: true,
    };
  }
}

export interface HttpMailConfig {
  endpoint: string;
  from: string;
  apiKey?: string;
}

export class HttpMailAdapter implements MailAdapter {
  constructor(private readonly config: HttpMailConfig) {}

  async send(message: MailMessage): Promise<MailSendResult> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.config.apiKey) {
      headers.Authorization = `Bearer ${this.config.apiKey}`;
    }
    if (message.idempotencyKey) {
      headers["Idempotency-Key"] = message.idempotencyKey;
    }

    const res = await fetch(this.config.endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        from: this.config.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`HTTP mail adapter failed (${res.status}): ${body.slice(0, 200)}`);
    }

    const data = (await res.json().catch(() => ({}))) as { id?: string; messageId?: string };
    return {
      messageId: data.messageId ?? data.id ?? crypto.randomUUID(),
      accepted: true,
    };
  }
}

export interface SmtpMailConfig {
  host: string;
  port: number;
  from: string;
  user?: string;
  pass?: string;
  secure?: boolean;
}

class SmtpLineReader {
  private buffer = "";
  private queuedLines: string[] = [];
  private waiters: Array<{ resolve: (line: string) => void; reject: (err: Error) => void }> = [];

  constructor(private socket: net.Socket | tls.TLSSocket) {
    this.attach(socket);
  }

  rebind(socket: net.Socket | tls.TLSSocket): void {
    this.socket = socket;
    this.buffer = "";
    this.queuedLines = [];
    this.attach(socket);
  }

  private rejectAllWaiters(err: Error): void {
    while (this.waiters.length > 0) {
      this.waiters.shift()?.reject(err);
    }
  }

  private attach(socket: net.Socket | tls.TLSSocket): void {
    socket.on("data", (chunk: Buffer) => {
      this.buffer += chunk.toString("utf8");
      while (true) {
        const idx = this.buffer.indexOf("\n");
        if (idx === -1) break;
        const line = this.buffer.slice(0, idx).replace(/\r$/, "");
        this.buffer = this.buffer.slice(idx + 1);
        const waiter = this.waiters.shift();
        if (waiter) {
          waiter.resolve(line);
        } else {
          this.queuedLines.push(line);
        }
      }
    });
    socket.on("error", (err) => {
      this.rejectAllWaiters(err);
    });
    socket.on("close", () => {
      this.rejectAllWaiters(new Error("SMTP connection closed unexpectedly"));
    });
  }

  private nextLine(): Promise<string> {
    if (this.queuedLines.length > 0) {
      return Promise.resolve(this.queuedLines.shift()!);
    }
    const idx = this.buffer.indexOf("\n");
    if (idx !== -1) {
      const line = this.buffer.slice(0, idx).replace(/\r$/, "");
      this.buffer = this.buffer.slice(idx + 1);
      return Promise.resolve(line);
    }
    return new Promise((resolve, reject) => {
      this.waiters.push({ resolve, reject });
    });
  }

  async readResponse(): Promise<{ code: number; lines: string[] }> {
    const lines: string[] = [];
    while (true) {
      const line = await this.nextLine();
      lines.push(line);
      if (line.length >= 4 && line[3] === " ") {
        return { code: Number(line.slice(0, 3)), lines };
      }
      if (line.length === 3 && /^\d{3}$/.test(line)) {
        return { code: Number(line), lines };
      }
    }
  }

  async sendCommand(cmd: string, expectedCodes: number[]): Promise<{ code: number; lines: string[] }> {
    this.socket.write(`${cmd}\r\n`);
    const res = await this.readResponse();
    if (!expectedCodes.includes(res.code)) {
      throw new Error(`SMTP error (${res.code}) for command "${cmd.split(" ")[0]}": ${res.lines.join(" | ")}`);
    }
    return res;
  }
}

function extractAngleAddress(address: string): string {
  const match = /<([^>]+)>/.exec(address);
  return (match?.[1] ?? address).trim();
}

function dotStuff(content: string): string {
  return content.replace(/\r?\n/g, "\r\n").replace(/(^|\r\n)\./g, "$1..");
}

/**
 * 标准 SMTP 邮件发送适配器（零额外依赖，支持 AUTH PLAIN 与 STARTTLS/TLS）。
 */
export class SmtpMailAdapter implements MailAdapter {
  constructor(private readonly config: SmtpMailConfig) {}

  async send(message: MailMessage): Promise<MailSendResult> {
    const messageId = `<${crypto.randomUUID()}@hellopit>`;
    const mailFrom = extractAngleAddress(this.config.from);
    const rcptTo = extractAngleAddress(message.to);

    let socket: net.Socket | tls.TLSSocket = this.config.secure
      ? tls.connect({ host: this.config.host, port: this.config.port })
      : net.connect({ host: this.config.host, port: this.config.port });

    const reader = new SmtpLineReader(socket);

    try {
      await new Promise<void>((resolve, reject) => {
        socket.once("error", reject);
        socket.once(this.config.secure ? "secureConnect" : "connect", () => resolve());
      });

      socket.setTimeout(15_000, () => {
        socket.destroy(new Error("SMTP socket timeout"));
      });

      const greeting = await reader.readResponse();
      if (greeting.code !== 220) {
        throw new Error(`SMTP unexpected greeting (${greeting.code})`);
      }

      const ehloRes = await reader.sendCommand("EHLO hellopit.local", [250]);
      const supportsStartTls =
        !this.config.secure &&
        ehloRes.lines.some((line) => line.toUpperCase().includes("STARTTLS"));

      if (supportsStartTls) {
        await reader.sendCommand("STARTTLS", [220]);
        socket = await new Promise<tls.TLSSocket>((resolve, reject) => {
          const upgraded = tls.connect({ socket, servername: this.config.host });
          upgraded.once("error", reject);
          upgraded.once("secureConnect", () => resolve(upgraded));
        });
        reader.rebind(socket);
        await reader.sendCommand("EHLO hellopit.local", [250]);
      }

      if (this.config.user && this.config.pass !== undefined) {
        const authPayload = Buffer.from(
          `\u0000${this.config.user}\u0000${this.config.pass}`,
          "utf8"
        ).toString("base64");
        await reader.sendCommand(`AUTH PLAIN ${authPayload}`, [235]);
      }

      await reader.sendCommand(`MAIL FROM:<${mailFrom}>`, [250]);
      await reader.sendCommand(`RCPT TO:<${rcptTo}>`, [250, 251]);
      await reader.sendCommand("DATA", [354]);

      const headers = [
        `From: ${this.config.from}`,
        `To: ${message.to}`,
        `Subject: =?UTF-8?B?${Buffer.from(message.subject, "utf8").toString("base64")}?=`,
        `Message-ID: ${messageId}`,
        `MIME-Version: 1.0`,
        `Content-Type: text/plain; charset=UTF-8`,
        `Content-Transfer-Encoding: 8bit`,
      ].join("\r\n");

      const mimePayload = `${headers}\r\n\r\n${dotStuff(message.text)}\r\n.`;
      await reader.sendCommand(mimePayload, [250]);
      await reader.sendCommand("QUIT", [221]).catch(() => undefined);

      return { messageId, accepted: true };
    } finally {
      socket.destroy();
    }
  }
}

let sharedFakeMail: FakeMailAdapter | null = null;

export function getSharedFakeMailAdapter(): FakeMailAdapter {
  if (!sharedFakeMail) {
    sharedFakeMail = new FakeMailAdapter();
  }
  return sharedFakeMail;
}

export function createMailAdapter(env: AppEnv = getEnv()): MailAdapter {
  if (env.MAIL_TRANSPORT === "http") {
    if (!env.MAIL_HTTP_ENDPOINT) {
      throw new Error("MAIL_TRANSPORT=http requires MAIL_HTTP_ENDPOINT");
    }
    return new HttpMailAdapter({
      endpoint: env.MAIL_HTTP_ENDPOINT,
      from: env.MAIL_FROM,
      apiKey: env.MAIL_HTTP_API_KEY,
    });
  }

  if (env.MAIL_TRANSPORT === "smtp") {
    if (!env.SMTP_HOST) {
      throw new Error("MAIL_TRANSPORT=smtp requires SMTP_HOST");
    }
    return new SmtpMailAdapter({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      from: env.MAIL_FROM,
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
      secure: env.SMTP_SECURE ?? env.SMTP_PORT === 465,
    });
  }

  return getSharedFakeMailAdapter();
}
