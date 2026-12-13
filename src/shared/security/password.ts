import crypto from "node:crypto";

type NodeArgon2Callback = (err: Error | null, derivedKey: Buffer) => void;
type NodeArgon2Fn = (
  algorithm: "argon2id" | "argon2i" | "argon2d",
  parameters: {
    message: Uint8Array;
    nonce: Uint8Array;
    parallelism: number;
    tagLength: number;
    memory: number;
    passes: number;
  },
  callback: NodeArgon2Callback
) => void;

const DEFAULT_PARAMS = {
  memory: 19456, // 19 MiB (OWASP Argon2id 基线)
  passes: 2,
  parallelism: 1,
  tagLength: 32,
  saltLength: 16,
} as const;

function getNodeArgon2(): NodeArgon2Fn {
  const fn = (crypto as unknown as { argon2?: NodeArgon2Fn }).argon2;
  if (typeof fn !== "function") {
    throw new Error("Current Node.js runtime does not support native crypto.argon2 (Node >= 24 required)");
  }
  return fn;
}

function runArgon2id(
  password: string,
  nonce: Uint8Array,
  memory: number,
  passes: number,
  parallelism: number,
  tagLength: number
): Promise<Buffer> {
  const argon2Fn = getNodeArgon2();
  return new Promise((resolve, reject) => {
    argon2Fn(
      "argon2id",
      {
        message: Buffer.from(password, "utf8"),
        nonce,
        memory,
        passes,
        parallelism,
        tagLength,
      },
      (err, derivedKey) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(derivedKey);
      }
    );
  });
}

function toPhcBase64(buf: Uint8Array): string {
  return Buffer.from(buf).toString("base64").replace(/=+$/g, "");
}

function fromPhcBase64(value: string): Buffer {
  return Buffer.from(value, "base64");
}

/**
 * 使用 Node 24 原生 Argon2id 算法对密码生成 PHC 格式哈希。
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(DEFAULT_PARAMS.saltLength);
  const derived = await runArgon2id(
    password,
    salt,
    DEFAULT_PARAMS.memory,
    DEFAULT_PARAMS.passes,
    DEFAULT_PARAMS.parallelism,
    DEFAULT_PARAMS.tagLength
  );

  return `$argon2id$v=19$m=${DEFAULT_PARAMS.memory},t=${DEFAULT_PARAMS.passes},p=${DEFAULT_PARAMS.parallelism}$${toPhcBase64(salt)}$${toPhcBase64(derived)}`;
}

/**
 * 常量时间校验明文密码与 Argon2id PHC 哈希是否匹配。
 */
export async function verifyPassword(password: string, encodedHash: string): Promise<boolean> {
  if (!encodedHash.startsWith("$argon2id$")) {
    return false;
  }

  const parts = encodedHash.split("$");
  // ["", "argon2id", "v=19", "m=...,t=...,p=...", "<salt>", "<hash>"]
  if (parts.length !== 6) {
    return false;
  }

  const versionPart = parts[2];
  const paramsPart = parts[3];
  const saltPart = parts[4];
  const hashPart = parts[5];
  if (versionPart !== "v=19" || !paramsPart || !saltPart || !hashPart) {
    return false;
  }

  let memory = 0;
  let passes = 0;
  let parallelism = 0;
  for (const segment of paramsPart.split(",")) {
    const [key, rawValue] = segment.split("=");
    const num = Number(rawValue);
    if (!Number.isInteger(num) || num <= 0) {
      return false;
    }
    if (key === "m") memory = num;
    else if (key === "t") passes = num;
    else if (key === "p") parallelism = num;
    else return false;
  }

  if (memory <= 0 || passes <= 0 || parallelism <= 0) {
    return false;
  }

  try {
    const salt = fromPhcBase64(saltPart);
    const expected = fromPhcBase64(hashPart);
    if (salt.length < 8 || expected.length < 16) {
      return false;
    }
    const derived = await runArgon2id(
      password,
      salt,
      memory,
      passes,
      parallelism,
      expected.length
    );
    if (derived.length !== expected.length) {
      return false;
    }
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}
