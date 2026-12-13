import { getEnv, type AppEnv } from "../env";

export interface GitHubOAuthAuthorizeInput {
  state: string;
  codeChallenge: string;
  redirectUri: string;
}

export interface GitHubOAuthCallbackInput {
  code: string;
  codeVerifier: string;
  redirectUri: string;
}

export interface GitHubOAuthUserProfile {
  githubUserId: string;
  login: string;
  email: string | null;
  emailVerified: boolean;
  avatarUrl?: string | null;
}

export interface GitHubOAuthAdapter {
  buildAuthorizationUrl(input: GitHubOAuthAuthorizeInput): string;
  exchangeCodeForProfile(input: GitHubOAuthCallbackInput): Promise<GitHubOAuthUserProfile>;
}

export class FakeGitHubOAuthAdapter implements GitHubOAuthAdapter {
  private readonly codeMap = new Map<string, GitHubOAuthUserProfile | Error>();

  registerCode(code: string, outcome: GitHubOAuthUserProfile | Error): void {
    this.codeMap.set(code, outcome);
  }

  clear(): void {
    this.codeMap.clear();
  }

  buildAuthorizationUrl(input: GitHubOAuthAuthorizeInput): string {
    const params = new URLSearchParams({
      state: input.state,
      code_challenge: input.codeChallenge,
      code_challenge_method: "S256",
      redirect_uri: input.redirectUri,
    });
    return `https://github.invalid/login/oauth/authorize?${params.toString()}`;
  }

  async exchangeCodeForProfile(input: GitHubOAuthCallbackInput): Promise<GitHubOAuthUserProfile> {
    const outcome = this.codeMap.get(input.code);
    if (!outcome) {
      throw new Error(`Unexpected fake OAuth code: ${input.code}`);
    }
    if (outcome instanceof Error) {
      throw outcome;
    }
    return { ...outcome };
  }
}

export class GitHubOAuthHttpAdapter implements GitHubOAuthAdapter {
  private readonly oauthBaseUrl: string;
  private readonly apiBaseUrl: string;

  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
    options: { oauthBaseUrl?: string; apiBaseUrl?: string } = {}
  ) {
    this.oauthBaseUrl = (options.oauthBaseUrl ?? "https://github.com").replace(/\/+$/, "");
    this.apiBaseUrl = (options.apiBaseUrl ?? "https://api.github.com").replace(/\/+$/, "");
  }

  buildAuthorizationUrl(input: GitHubOAuthAuthorizeInput): string {
    const params = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: input.redirectUri,
      scope: "read:user user:email",
      state: input.state,
      code_challenge: input.codeChallenge,
      code_challenge_method: "S256",
    });
    return `${this.oauthBaseUrl}/login/oauth/authorize?${params.toString()}`;
  }

  async exchangeCodeForProfile(input: GitHubOAuthCallbackInput): Promise<GitHubOAuthUserProfile> {
    const tokenRes = await fetch(`${this.oauthBaseUrl}/login/oauth/access_token`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        code: input.code,
        redirect_uri: input.redirectUri,
        code_verifier: input.codeVerifier,
      }),
    });

    if (!tokenRes.ok) {
      throw new Error(`GitHub token exchange failed (${tokenRes.status})`);
    }

    const tokenData = (await tokenRes.json()) as {
      access_token?: string;
      error?: string;
    };
    if (!tokenData.access_token) {
      throw new Error(`GitHub OAuth error: ${tokenData.error ?? "missing access_token"}`);
    }

    const authHeaders = {
      Authorization: `Bearer ${tokenData.access_token}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "HelloPit-OAuth",
    };

    const userRes = await fetch(`${this.apiBaseUrl}/user`, { headers: authHeaders });
    if (!userRes.ok) {
      throw new Error(`GitHub user profile request failed (${userRes.status})`);
    }
    const userJson = (await userRes.json()) as {
      id: number;
      login: string;
      email: string | null;
      avatar_url?: string | null;
    };

    const emailsRes = await fetch(`${this.apiBaseUrl}/user/emails`, { headers: authHeaders });
    let email: string | null = userJson.email;
    let emailVerified = false;

    if (emailsRes.ok) {
      const emailsJson = (await emailsRes.json()) as Array<{
        email: string;
        primary: boolean;
        verified: boolean;
      }>;
      const primaryVerified = emailsJson.find((e) => e.primary && e.verified);
      const anyVerified = emailsJson.find((e) => e.verified);
      const primaryAny = emailsJson.find((e) => e.primary);
      const selected = primaryVerified ?? anyVerified ?? primaryAny ?? emailsJson[0];
      if (selected) {
        email = selected.email;
        emailVerified = Boolean(selected.verified);
      }
    }

    return {
      githubUserId: String(userJson.id),
      login: userJson.login,
      email,
      emailVerified,
      avatarUrl: userJson.avatar_url ?? null,
    };
  }
}

let sharedFakeGitHubOAuth: FakeGitHubOAuthAdapter | null = null;

export function getSharedFakeGitHubOAuthAdapter(): FakeGitHubOAuthAdapter {
  if (!sharedFakeGitHubOAuth) {
    sharedFakeGitHubOAuth = new FakeGitHubOAuthAdapter();
  }
  return sharedFakeGitHubOAuth;
}

export function createGitHubOAuthAdapter(env: AppEnv = getEnv()): GitHubOAuthAdapter {
  if (env.GITHUB_OAUTH_MODE === "github") {
    if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) {
      throw new Error("GITHUB_OAUTH_MODE=github requires GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET");
    }
    return new GitHubOAuthHttpAdapter(env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET, {
      oauthBaseUrl: env.GITHUB_OAUTH_BASE_URL,
      apiBaseUrl: env.GITHUB_API_BASE_URL,
    });
  }
  return getSharedFakeGitHubOAuthAdapter();
}
