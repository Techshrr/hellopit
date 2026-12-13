import { getEnv, type AppEnv } from "../env";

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

export class CloudflareTurnstileAdapter implements TurnstileAdapter {
  constructor(
    private readonly secretKey: string,
    private readonly endpoint = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
  ) {}

  async verifyToken(input: TurnstileVerifyInput): Promise<TurnstileVerifyResult> {
    if (!input.token) {
      return { success: false, errorCodes: ["missing-input-response"] };
    }

    const body = new URLSearchParams();
    body.set("secret", this.secretKey);
    body.set("response", input.token);
    if (input.remoteIp) {
      body.set("remoteip", input.remoteIp);
    }

    try {
      const response = await fetch(this.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      });

      if (!response.ok) {
        return { success: false, errorCodes: [`http-${response.status}`] };
      }

      const payload = (await response.json()) as {
        success?: boolean;
        "error-codes"?: string[];
      };

      return {
        success: Boolean(payload.success),
        errorCodes: payload["error-codes"],
      };
    } catch {
      return { success: false, errorCodes: ["turnstile-network-error"] };
    }
  }
}

let sharedFakeTurnstile: FakeTurnstileAdapter | null = null;

export function getSharedFakeTurnstileAdapter(): FakeTurnstileAdapter {
  if (!sharedFakeTurnstile) {
    sharedFakeTurnstile = new FakeTurnstileAdapter();
  }
  return sharedFakeTurnstile;
}

export function createTurnstileAdapter(env: AppEnv = getEnv()): TurnstileAdapter {
  if (env.TURNSTILE_MODE === "cloudflare") {
    if (!env.TURNSTILE_SECRET_KEY) {
      throw new Error("TURNSTILE_MODE=cloudflare requires TURNSTILE_SECRET_KEY");
    }
    return new CloudflareTurnstileAdapter(env.TURNSTILE_SECRET_KEY);
  }
  return getSharedFakeTurnstileAdapter();
}
