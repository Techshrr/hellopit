import crypto from "node:crypto";
import net from "node:net";
import tls from "node:tls";
import { getEnv, type AppEnv } from "../env";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  headers?: Record<string, string>;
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

    const sanitizedCustomHeaders: Record<string, string> = {};
    if (message.headers) {
      for (const [key, val] of Object.entries(message.headers)) {
        assertValidHeaderName(key);
        assertNoHeaderCrlf(val, `headers.${key}`);
        sanitizedCustomHeaders[key] = val;
      }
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
        headers: Object.keys(sanitizedCustomHeaders).length > 0 ? sanitizedCustomHeaders : undefined,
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
  ehloDomain?: string;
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

const RESERVED_MIME_HEADERS = new Set([
  "from",
  "to",
  "subject",
  "date",
  "message-id",
  "mime-version",
  "content-type",
  "content-transfer-encoding",
]);

function assertNoHeaderCrlf(value: string, fieldName: string): string {
  if (/[\r\n\0]/.test(value)) {
    throw new Error(`Unsafe header control characters rejected in ${fieldName}`);
  }
  return value;
}

function assertValidHeaderName(name: string): string {
  assertNoHeaderCrlf(name, "header name");
  if (!/^[A-Za-z0-9-]+$/.test(name)) {
    throw new Error(`Invalid MIME header name: ${name}`);
  }
  if (RESERVED_MIME_HEADERS.has(name.toLowerCase())) {
    throw new Error(`Cannot override reserved MIME header: ${name}`);
  }
  return name;
}

function deriveMailDomain(fromAddress: string, explicitDomain?: string): string {
  if (explicitDomain) {
    const clean = assertNoHeaderCrlf(explicitDomain.trim(), "ehloDomain");
    if (clean && !/\s/.test(clean)) {
      return clean;
    }
  }
  const bare = extractAngleAddress(fromAddress);
  const atIdx = bare.lastIndexOf("@");
  if (atIdx !== -1) {
    const domain = bare.slice(atIdx + 1).trim();
    if (domain && !/\s/.test(domain)) {
      return domain;
    }
  }
  return "localhost.localdomain";
}

function extractAngleAddress(address: string): string {
  assertNoHeaderCrlf(address, "address");
  const match = /<([^>]+)>/.exec(address);
  return assertNoHeaderCrlf((match?.[1] ?? address).trim(), "address");
}

function dotStuff(content: string): string {
  return content.replace(/\r?\n/g, "\r\n").replace(/(^|\r\n)\./g, "$1..");
}

function foldBase6476(text: string): string {
  const b64 = Buffer.from(text, "utf8").toString("base64");
  if (!b64) return "";
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += 76) {
    lines.push(b64.slice(i, i + 76));
  }
  return lines.join("\r\n");
}

function encodeRfc2047Subject(subject: string): string {
  assertNoHeaderCrlf(subject, "subject");
  const bytes = Buffer.from(subject, "utf8");
  // 按多行 UTF-8 Base64 编码字分段，每段远低于 998 字节限制
  const chunks: string[] = [];
  let offset = 0;
  while (offset < bytes.length) {
    let end = Math.min(bytes.length, offset + 42);
    // 避免在多字节 UTF-8 续字节中间切分
    while (end < bytes.length && (bytes[end]! & 0xc0) === 0x80) {
      end -= 1;
    }
    if (end <= offset) {
      end = Math.min(bytes.length, offset + 45);
    }
    const piece = bytes.subarray(offset, end).toString("base64");
    chunks.push(`=?UTF-8?B?${piece}?=`);
    offset = end;
  }
  return chunks.length > 0 ? chunks.join("\r\n ") : "=?UTF-8?B??=";
}

function fallbackTextToHtml(text: string): string {
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<!DOCTYPE html><html lang="zh-CN"><body><pre style="font-family:sans-serif;white-space:pre-wrap;line-height:1.6;">${escaped}</pre></body></html>`;
}

/**
 * 构造符合 RFC 5322 & MIME multipart/alternative（text/plain + text/html）的安全原始邮件报文：
 * - 严格拒绝地址、主题与自定义头中的 CR/LF/NUL 注入；
 * - 使用 76 字符 Base64 折行，确保所有单行严格 <= 998 字节且正确执行 SMTP 点填充；
 * - 生成合规 Date 与基于配置域名的 Message-ID。
 */
export function buildRawMimeMessage(
  config: { from: string; ehloDomain?: string; messageId?: string; date?: Date },
  message: MailMessage
): { raw: string; messageId: string; ehloDomain: string } {
  const from = assertNoHeaderCrlf(config.from.trim(), "from");
  const to = assertNoHeaderCrlf(message.to.trim(), "to");
  const ehloDomain = deriveMailDomain(from, config.ehloDomain);
  const messageId = config.messageId
    ? assertNoHeaderCrlf(config.messageId.trim(), "messageId")
    : `<${crypto.randomUUID()}@${ehloDomain}>`;
  const rfcDate = (config.date ?? new Date()).toUTCString();
  const boundary = `----=_HelloPit_${crypto.randomBytes(12).toString("hex")}`;

  const headerLines = [
    `Date: ${rfcDate}`,
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${encodeRfc2047Subject(message.subject)}`,
    `Message-ID: ${messageId}`,
    `MIME-Version: 1.0`,
  ];

  if (message.headers) {
    for (const [rawKey, rawValue] of Object.entries(message.headers)) {
      const key = assertValidHeaderName(rawKey.trim());
      const value = assertNoHeaderCrlf(rawValue, `headers.${key}`);
      headerLines.push(`${key}: ${value}`);
    }
  }

  headerLines.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);

  const normalizedText = message.text.replace(/\r?\n/g, "\r\n");
  const canUsePlain8Bit = normalizedText
    .split("\r\n")
    .every((line) => Buffer.byteLength(line, "utf8") <= 900);
  const htmlContent = (message.html ?? fallbackTextToHtml(message.text)).replace(/\r?\n/g, "\r\n");

  const body = [
    `--${boundary}`,
    `Content-Type: text/plain; charset=UTF-8`,
    `Content-Transfer-Encoding: ${canUsePlain8Bit ? "8bit" : "base64"}`,
    ``,
    canUsePlain8Bit ? normalizedText : foldBase6476(normalizedText),
    `--${boundary}`,
    `Content-Type: text/html; charset=UTF-8`,
    `Content-Transfer-Encoding: base64`,
    ``,
    foldBase6476(htmlContent),
    `--${boundary}--`,
  ].join("\r\n");

  const fullMessage = `${headerLines.join("\r\n")}\r\n\r\n${body}`;
  return {
    raw: dotStuff(fullMessage),
    messageId,
    ehloDomain,
  };
}

/**
 * 标准 SMTP 邮件发送适配器（零额外依赖，支持 AUTH PLAIN、STARTTLS/TLS 与 MIME multipart/alternative）。
 */
export class SmtpMailAdapter implements MailAdapter {
  constructor(private readonly config: SmtpMailConfig) {}

  async send(message: MailMessage): Promise<MailSendResult> {
    const mailFrom = extractAngleAddress(this.config.from);
    const rcptTo = extractAngleAddress(message.to);
    const { raw, messageId, ehloDomain } = buildRawMimeMessage(
      { from: this.config.from, ehloDomain: this.config.ehloDomain },
      message
    );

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

      const ehloRes = await reader.sendCommand(`EHLO ${ehloDomain}`, [250]);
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
        await reader.sendCommand(`EHLO ${ehloDomain}`, [250]);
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

      const mimePayload = `${raw}\r\n.`;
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
      ehloDomain: env.MAIL_EHLO_DOMAIN ?? new URL(env.APP_URL).hostname,
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
      secure: env.SMTP_SECURE ?? env.SMTP_PORT === 465,
    });
  }

  return getSharedFakeMailAdapter();
}
