import crypto from "node:crypto";
import { getEnv, type AppEnv } from "../env";

export interface GoogleOAuthAuthorizeInput {
  state: string;
  nonce: string;
  codeChallenge: string;
  redirectUri: string;
}

export interface GoogleOAuthCallbackInput {
  code: string;
  codeVerifier: string;
  expectedNonce: string;
  redirectUri: string;
}

export interface GoogleOAuthUserProfile {
  googleUserId: string;
  login: string;
  name?: string | null;
  email: string | null;
  emailVerified: boolean;
  avatarUrl?: string | null;
}

export interface GoogleOAuthAdapter {
  buildAuthorizationUrl(input: GoogleOAuthAuthorizeInput): string;
  exchangeCodeForProfile(input: GoogleOAuthCallbackInput): Promise<GoogleOAuthUserProfile>;
}

interface JwkKey {
  kid?: string;
  kty: string;
  alg?: string;
  use?: string;
  n?: string;
  e?: string;
  crv?: string;
  x?: string;
  y?: string;
}

interface IdTokenHeader {
  alg?: string;
  kid?: string;
  typ?: string;
}

interface GoogleIdTokenClaims {
  iss?: string;
  aud?: string | string[];
  sub?: string;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
  picture?: string;
  nonce?: string;
  exp?: number;
  iat?: number;
}

const VALID_GOOGLE_ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

function decodeBase64UrlJson<T>(segment: string): T {
  const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
  const pad = (4 - (normalized.length % 4)) % 4;
  const decoded = Buffer.from(normalized + "=".repeat(pad), "base64").toString("utf8");
  return JSON.parse(decoded) as T;
}

function decodeBase64UrlBuffer(segment: string): Buffer {
  const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
  const pad = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + "=".repeat(pad), "base64");
}

function deriveLoginFromGoogleClaims(email: string | null, name?: string | null, sub?: string): string {
  if (email && email.includes("@")) {
    const localPart = email.split("@")[0]?.trim();
    if (localPart) return localPart;
  }
  if (name?.trim()) {
    return name.trim();
  }
  return sub ? `google_${sub.slice(-8)}` : "google_member";
}

export class FakeGoogleOAuthAdapter implements GoogleOAuthAdapter {
  private readonly codeMap = new Map<string, GoogleOAuthUserProfile | Error>();

  registerCode(code: string, outcome: GoogleOAuthUserProfile | Error): void {
    this.codeMap.set(code, outcome);
  }

  clear(): void {
    this.codeMap.clear();
  }

  buildAuthorizationUrl(input: GoogleOAuthAuthorizeInput): string {
    const params = new URLSearchParams({
      response_type: "code",
      scope: "openid email profile",
      state: input.state,
      nonce: input.nonce,
      code_challenge: input.codeChallenge,
      code_challenge_method: "S256",
      redirect_uri: input.redirectUri,
    });
    return `https://accounts.google.invalid/o/oauth2/v2/auth?${params.toString()}`;
  }

  async exchangeCodeForProfile(input: GoogleOAuthCallbackInput): Promise<GoogleOAuthUserProfile> {
    const outcome = this.codeMap.get(input.code);
    if (!outcome) {
      throw new Error(`Unexpected fake Google OAuth code: ${input.code}`);
    }
    if (outcome instanceof Error) {
      throw outcome;
    }
    return { ...outcome };
  }
}

export interface GoogleOAuthHttpAdapterOptions {
  authUrl?: string;
  tokenUrl?: string;
  userinfoUrl?: string;
  jwksUrl?: string;
  /** 允许集成测试注入静态 JWK 验证密钥，无需访问公网 JWKS */
  staticJwks?: JwkKey[];
  /** 允许测试覆盖时间校验基准 */
  nowEpochSeconds?: () => number;
}

export class GoogleOAuthHttpAdapter implements GoogleOAuthAdapter {
  private readonly authUrl: string;
  private readonly tokenUrl: string;
  private readonly userinfoUrl: string;
  private readonly jwksUrl: string;
  private readonly staticJwks?: JwkKey[];
  private readonly nowEpochSeconds: () => number;
  private cachedJwks: { keys: JwkKey[]; fetchedAtMs: number } | null = null;

  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
    options: GoogleOAuthHttpAdapterOptions = {}
  ) {
    this.authUrl = (options.authUrl ?? "https://accounts.google.com/o/oauth2/v2/auth").replace(/\/+$/, "");
    this.tokenUrl = (options.tokenUrl ?? "https://oauth2.googleapis.com/token").replace(/\/+$/, "");
    this.userinfoUrl = (
      options.userinfoUrl ?? "https://openidconnect.googleapis.com/v1/userinfo"
    ).replace(/\/+$/, "");
    this.jwksUrl = (options.jwksUrl ?? "https://www.googleapis.com/oauth2/v3/certs").replace(/\/+$/, "");
    this.staticJwks = options.staticJwks;
    this.nowEpochSeconds = options.nowEpochSeconds ?? (() => Math.floor(Date.now() / 1000));
  }

  buildAuthorizationUrl(input: GoogleOAuthAuthorizeInput): string {
    const params = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: input.redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state: input.state,
      nonce: input.nonce,
      code_challenge: input.codeChallenge,
      code_challenge_method: "S256",
      prompt: "select_account",
    });
    return `${this.authUrl}?${params.toString()}`;
  }

  private async getSigningKeyByKid(kid?: string, forceRefresh = false): Promise<JwkKey[]> {
    if (this.staticJwks) {
      return kid ? this.staticJwks.filter((k) => !k.kid || k.kid === kid) : this.staticJwks;
    }

    const nowMs = Date.now();
    if (!forceRefresh && this.cachedJwks && nowMs - this.cachedJwks.fetchedAtMs < 5 * 60 * 1000) {
      const matched = kid ? this.cachedJwks.keys.filter((k) => k.kid === kid) : this.cachedJwks.keys;
      if (matched.length > 0) return matched;
    }

    const res = await fetch(this.jwksUrl, {
      headers: { Accept: "application/json", "User-Agent": "HelloPit-OIDC" },
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error(`Google JWKS fetch failed (${res.status})`);
    }
    const body = (await res.json()) as { keys?: JwkKey[] };
    const keys = Array.isArray(body.keys) ? body.keys : [];
    this.cachedJwks = { keys, fetchedAtMs: nowMs };
    return kid ? keys.filter((k) => k.kid === kid) : keys;
  }

  private async verifyIdToken(idToken: string, expectedNonce: string): Promise<GoogleIdTokenClaims> {
    const parts = idToken.split(".");
    if (parts.length !== 3) {
      throw new Error("Invalid Google ID token structure");
    }
    const [headerB64, payloadB64, sigB64] = parts as [string, string, string];
    const header = decodeBase64UrlJson<IdTokenHeader>(headerB64);
    const claims = decodeBase64UrlJson<GoogleIdTokenClaims>(payloadB64);

    if (header.alg !== "RS256" && header.alg !== "ES256") {
      throw new Error(`Unsupported Google ID token alg: ${header.alg ?? "none"}`);
    }

    let candidateKeys = await this.getSigningKeyByKid(header.kid, false);
    if (candidateKeys.length === 0) {
      candidateKeys = await this.getSigningKeyByKid(header.kid, true);
    }
    if (candidateKeys.length === 0) {
      throw new Error("No matching Google JWKS key found for ID token");
    }

    const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, "utf8");
    const signature = decodeBase64UrlBuffer(sigB64);

    let verified = false;
    for (const jwk of candidateKeys) {
      try {
        const publicKey = crypto.createPublicKey({ key: jwk as crypto.JsonWebKey, format: "jwk" });
        const ok =
          header.alg === "ES256"
            ? crypto.verify("sha256", signingInput, { key: publicKey, dsaEncoding: "ieee-p1363" }, signature)
            : crypto.verify("sha256", signingInput, publicKey, signature);
        if (ok) {
          verified = true;
          break;
        }
      } catch {
        // try next candidate key
      }
    }

    if (!verified) {
      throw new Error("Google ID token signature verification failed");
    }

    if (!claims.iss || !VALID_GOOGLE_ISSUERS.has(claims.iss)) {
      throw new Error(`Invalid Google ID token issuer: ${claims.iss ?? "missing"}`);
    }

    const audList = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audList.includes(this.clientId)) {
      throw new Error("Google ID token audience mismatch");
    }

    const nowSec = this.nowEpochSeconds();
    if (typeof claims.exp !== "number" || claims.exp <= nowSec - 60) {
      throw new Error("Google ID token expired");
    }

    if (!claims.sub || !claims.sub.trim()) {
      throw new Error("Google ID token missing subject");
    }

    if (!claims.nonce || claims.nonce !== expectedNonce) {
      throw new Error("Google OIDC nonce mismatch");
    }

    return claims;
  }

  async exchangeCodeForProfile(input: GoogleOAuthCallbackInput): Promise<GoogleOAuthUserProfile> {
    const form = new URLSearchParams({
      client_id: this.clientId,
      client_secret: this.clientSecret,
      code: input.code,
      redirect_uri: input.redirectUri,
      grant_type: "authorization_code",
      code_verifier: input.codeVerifier,
    });

    const tokenRes = await fetch(this.tokenUrl, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
    });

    if (!tokenRes.ok) {
      throw new Error(`Google token exchange failed (${tokenRes.status})`);
    }

    const tokenData = (await tokenRes.json()) as {
      access_token?: string;
      id_token?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenData.id_token) {
      throw new Error(
        `Google OAuth error: ${tokenData.error_description ?? tokenData.error ?? "missing id_token"}`
      );
    }

    const claims = await this.verifyIdToken(tokenData.id_token, input.expectedNonce);

    let email = claims.email?.trim() || null;
    let emailVerified = claims.email_verified === true || claims.email_verified === "true";
    let name = claims.name ?? null;
    let avatarUrl = claims.picture ?? null;

    if ((!email || !name) && tokenData.access_token) {
      const uiRes = await fetch(this.userinfoUrl, {
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
          Accept: "application/json",
          "User-Agent": "HelloPit-OIDC",
        },
      });
      if (uiRes.ok) {
        const ui = (await uiRes.json()) as {
          sub?: string;
          email?: string;
          email_verified?: boolean;
          name?: string;
          picture?: string;
        };
        if (!ui.sub || ui.sub === claims.sub) {
          if (!email && ui.email) {
            email = ui.email.trim();
            emailVerified = Boolean(ui.email_verified);
          }
          if (!name && ui.name) name = ui.name;
          if (!avatarUrl && ui.picture) avatarUrl = ui.picture;
        }
      }
    }

    return {
      googleUserId: claims.sub!,
      login: deriveLoginFromGoogleClaims(email, name, claims.sub),
      name,
      email,
      emailVerified,
      avatarUrl,
    };
  }
}

let sharedFakeGoogleOAuth: FakeGoogleOAuthAdapter | null = null;

export function getSharedFakeGoogleOAuthAdapter(): FakeGoogleOAuthAdapter {
  if (!sharedFakeGoogleOAuth) {
    sharedFakeGoogleOAuth = new FakeGoogleOAuthAdapter();
  }
  return sharedFakeGoogleOAuth;
}

export function createGoogleOAuthAdapter(env: AppEnv = getEnv()): GoogleOAuthAdapter {
  if (env.GOOGLE_OAUTH_MODE === "google") {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
      throw new Error("GOOGLE_OAUTH_MODE=google requires GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET");
    }
    return new GoogleOAuthHttpAdapter(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, {
      authUrl: env.GOOGLE_OAUTH_AUTH_URL,
      tokenUrl: env.GOOGLE_OAUTH_TOKEN_URL,
      userinfoUrl: env.GOOGLE_OAUTH_USERINFO_URL,
      jwksUrl: env.GOOGLE_OAUTH_JWKS_URL,
    });
  }
  return getSharedFakeGoogleOAuthAdapter();
}
