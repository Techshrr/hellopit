import { randomBytes } from "node:crypto";

export const PUBLIC_ID_ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";
export const PUBLIC_ID_LENGTH = 12;
export const PUBLIC_ID_REGEX = /^[0-9a-z]{12}$/;

// 使用拒绝采样从单字节 [0..255] 无偏映射到 Base36（36 * 7 = 252）
const MAX_UNBIASED_BYTE = 252;

export function generatePublicId(
  bytesProvider: (size: number) => Uint8Array = (size) => randomBytes(size)
): string {
  let result = "";
  while (result.length < PUBLIC_ID_LENGTH) {
    const needed = PUBLIC_ID_LENGTH - result.length;
    const buf = bytesProvider(needed * 2);
    for (let i = 0; i < buf.length && result.length < PUBLIC_ID_LENGTH; i++) {
      const byte = buf[i];
      if (byte !== undefined && byte < MAX_UNBIASED_BYTE) {
        result += PUBLIC_ID_ALPHABET[byte % 36];
      }
    }
  }
  return result;
}

export function isValidPublicId(value: string): boolean {
  return PUBLIC_ID_REGEX.test(value);
}

export class PublicIdCollisionExhaustedError extends Error {
  constructor(attempts: number) {
    super(`Failed to allocate unique public ID after ${attempts} attempts`);
    this.name = "PublicIdCollisionExhaustedError";
  }
}

function getPgErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const direct = (error as { code?: unknown }).code;
  if (typeof direct === "string") {
    return direct;
  }
  const cause = (error as { cause?: unknown }).cause;
  return getPgErrorCode(cause);
}

export function isUniqueViolationError(error: unknown): boolean {
  return getPgErrorCode(error) === "23505";
}

export async function withPublicIdCollisionRetry<T>(
  execute: (publicId: string, attempt: number) => Promise<T>,
  options: {
    maxAttempts?: number;
    idGenerator?: () => string;
  } = {}
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 5;
  const idGenerator = options.idGenerator ?? (() => generatePublicId());

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const publicId = idGenerator();
    try {
      return await execute(publicId, attempt);
    } catch (error) {
      if (isUniqueViolationError(error) && attempt < maxAttempts) {
        continue;
      }
      if (isUniqueViolationError(error)) {
        throw new PublicIdCollisionExhaustedError(maxAttempts);
      }
      throw error;
    }
  }

  throw new PublicIdCollisionExhaustedError(maxAttempts);
}
