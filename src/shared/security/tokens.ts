import crypto from "node:crypto";

/**
 * 生成加密安全的高熵不透明随机令牌（URL 安全 Base64）。
 */
export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

/**
 * 计算令牌的 SHA-256 十六进制摘要（数据库与缓存仅持久化哈希值）。
 */
export function hashSecretToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * 生成 PKCE code_verifier 与对应的 S256 code_challenge（RFC 7636）。
 */
export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = generateOpaqueToken(32);
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier, "ascii")
    .digest("base64url");
  return { codeVerifier, codeChallenge };
}
