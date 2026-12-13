export interface TurnstileVerifyInput {
  token: string;
  remoteIp?: string;
}

export interface TurnstileVerifyResult {
  success: boolean;
  errorCodes?: string[];
}

export interface TurnstileAdapter {
  verifyToken(input: TurnstileVerifyInput): Promise<TurnstileVerifyResult>;
}

export class FakeTurnstileAdapter implements TurnstileAdapter {
  private readonly rejectedTokens = new Set<string>(["invalid-token", "expired-token"]);
  private forceFailAll = false;

  rejectToken(token: string): void {
    this.rejectedTokens.add(token);
  }

  setForceFailAll(fail: boolean): void {
    this.forceFailAll = fail;
  }

  async verifyToken(input: TurnstileVerifyInput): Promise<TurnstileVerifyResult> {
    if (this.forceFailAll || !input.token || this.rejectedTokens.has(input.token)) {
      return {
        success: false,
        errorCodes: ["invalid-input-response"],
      };
    }

    return { success: true };
  }
}
