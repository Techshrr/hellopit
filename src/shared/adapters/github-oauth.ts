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
