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
