import crypto from "node:crypto";
import { getEnv, type AppEnv } from "../env";

export interface PutObjectInput {
  key: string;
  body: Uint8Array;
  contentType: string;
  cacheControl?: string;
}

export interface StoredObjectMeta {
  key: string;
  url: string;
  contentType: string;
  sizeBytes: number;
}

export interface ObjectStorageAdapter {
  putObject(input: PutObjectInput): Promise<StoredObjectMeta>;
  getObject(key: string): Promise<Uint8Array | null>;
  deleteObject(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
}

export class FakeObjectStorageAdapter implements ObjectStorageAdapter {
  private readonly store = new Map<
    string,
    { body: Uint8Array; contentType: string; url: string }
  >();
  private nextError: Error | null = null;

  constructor(private readonly publicBaseUrl: string = "https://cdn.hellopit.invalid") {}

  failNext(error: Error): void {
    this.nextError = error;
  }

  clear(): void {
    this.store.clear();
    this.nextError = null;
  }

  size(): number {
    return this.store.size;
  }

  async putObject(input: PutObjectInput): Promise<StoredObjectMeta> {
    if (this.nextError) {
      const err = this.nextError;
      this.nextError = null;
      throw err;
    }

    const url = `${this.publicBaseUrl.replace(/\/$/, "")}/${input.key.replace(/^\//, "")}`;
    const copy = new Uint8Array(input.body);
    this.store.set(input.key, {
      body: copy,
      contentType: input.contentType,
      url,
    });

    return {
      key: input.key,
      url,
      contentType: input.contentType,
      sizeBytes: copy.byteLength,
    };
  }

  async getObject(key: string): Promise<Uint8Array | null> {
    const item = this.store.get(key);
    return item ? new Uint8Array(item.body) : null;
  }

  async deleteObject(key: string): Promise<void> {
    this.store.delete(key);
  }

  async exists(key: string): Promise<boolean> {
    return this.store.has(key);
  }
}

export interface S3ObjectStorageConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicBaseUrl: string;
  forcePathStyle?: boolean;
}

function sha256Hex(data: Uint8Array | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data, "utf8").digest();
}

function encodeS3PathSegments(key: string): string {
  return key
    .replace(/^\/+/, "")
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

/**
 * S3 兼容对象存储适配器（基于 AWS Signature V4，兼容 Cloudflare R2 / MinIO / RustFS / AWS S3）。
 */
export class S3ObjectStorageAdapter implements ObjectStorageAdapter {
  private readonly forcePathStyle: boolean;

  constructor(private readonly config: S3ObjectStorageConfig) {
    this.forcePathStyle = config.forcePathStyle ?? true;
  }

  private buildRequestTarget(key: string): { url: URL; canonicalUri: string } {
    const base = new URL(this.config.endpoint);
    const encodedKey = encodeS3PathSegments(key);
    const basePath = base.pathname.replace(/\/+$/, "");

    if (this.forcePathStyle) {
      const path = `${basePath}/${encodeURIComponent(this.config.bucket)}/${encodedKey}`;
      const url = new URL(base.toString());
      url.pathname = path;
      return { url, canonicalUri: path };
    }

    const url = new URL(base.toString());
    url.hostname = `${this.config.bucket}.${base.hostname}`;
    const path = `${basePath}/${encodedKey}`;
    url.pathname = path;
    return { url, canonicalUri: path };
  }

  private signHeaders(
    method: "PUT" | "GET" | "HEAD" | "DELETE",
    url: URL,
    canonicalUri: string,
    payload: Uint8Array | string,
    extraHeaders: Record<string, string> = {}
  ): Record<string, string> {
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = sha256Hex(payload);

    const lowerHeaders: Record<string, string> = {
      host: url.host,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
    };

    for (const [k, v] of Object.entries(extraHeaders)) {
      lowerHeaders[k.toLowerCase()] = v.trim();
    }

    const headerKeys = Object.keys(lowerHeaders).sort();
    const canonicalHeaders = headerKeys.map((k) => `${k}:${lowerHeaders[k]}\n`).join("");
    const signedHeaders = headerKeys.join(";");

    const canonicalRequest = [
      method,
      canonicalUri,
      "",
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join("\n");

    const credentialScope = `${dateStamp}/${this.config.region}/s3/aws4_request`;
    const stringToSign = [
      "AWS4-HMAC-SHA256",
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join("\n");

    const kDate = hmacSha256(`AWS4${this.config.secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, this.config.region);
    const kService = hmacSha256(kRegion, "s3");
    const kSigning = hmacSha256(kService, "aws4_request");
    const signature = crypto
      .createHmac("sha256", kSigning)
      .update(stringToSign, "utf8")
      .digest("hex");

    return {
      ...lowerHeaders,
      Authorization: `AWS4-HMAC-SHA256 Credential=${this.config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    };
  }

  async putObject(input: PutObjectInput): Promise<StoredObjectMeta> {
    const { url, canonicalUri } = this.buildRequestTarget(input.key);
    const headers = this.signHeaders("PUT", url, canonicalUri, input.body, {
      "content-type": input.contentType,
      ...(input.cacheControl ? { "cache-control": input.cacheControl } : {}),
    });

    const res = await fetch(url, {
      method: "PUT",
      headers,
      body: Buffer.from(input.body),
    });

    if (!res.ok) {
      const msg = await res.text().catch(() => "");
      throw new Error(`S3 PUT failed (${res.status}): ${msg.slice(0, 200)}`);
    }

    const publicUrl = `${this.config.publicBaseUrl.replace(/\/+$/, "")}/${input.key.replace(/^\/+/, "")}`;
    return {
      key: input.key,
      url: publicUrl,
      contentType: input.contentType,
      sizeBytes: input.body.byteLength,
    };
  }

  async getObject(key: string): Promise<Uint8Array | null> {
    const { url, canonicalUri } = this.buildRequestTarget(key);
    const headers = this.signHeaders("GET", url, canonicalUri, "");
    const res = await fetch(url, { method: "GET", headers });
    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      throw new Error(`S3 GET failed (${res.status})`);
    }
    return new Uint8Array(await res.arrayBuffer());
  }

  async deleteObject(key: string): Promise<void> {
    const { url, canonicalUri } = this.buildRequestTarget(key);
    const headers = this.signHeaders("DELETE", url, canonicalUri, "");
    const res = await fetch(url, { method: "DELETE", headers });
    if (res.status === 404 || res.ok) {
      return;
    }
    throw new Error(`S3 DELETE failed (${res.status})`);
  }

  async exists(key: string): Promise<boolean> {
    const { url, canonicalUri } = this.buildRequestTarget(key);
    const headers = this.signHeaders("HEAD", url, canonicalUri, "");
    const res = await fetch(url, { method: "HEAD", headers });
    if (res.status === 404) {
      return false;
    }
    if (!res.ok) {
      throw new Error(`S3 HEAD failed (${res.status})`);
    }
    return true;
  }
}

let sharedFakeStorage: FakeObjectStorageAdapter | null = null;

export function getSharedFakeObjectStorageAdapter(
  publicBaseUrl = "https://cdn.hellopit.invalid"
): FakeObjectStorageAdapter {
  if (!sharedFakeStorage) {
    sharedFakeStorage = new FakeObjectStorageAdapter(publicBaseUrl);
  }
  return sharedFakeStorage;
}

export function createObjectStorageAdapter(env: AppEnv = getEnv()): ObjectStorageAdapter {
  if (env.MEDIA_STORAGE_MODE === "s3") {
    if (!env.S3_ENDPOINT || !env.S3_BUCKET || !env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY) {
      throw new Error(
        "MEDIA_STORAGE_MODE=s3 requires S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY"
      );
    }
    return new S3ObjectStorageAdapter({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      bucket: env.S3_BUCKET,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      publicBaseUrl: env.MEDIA_PUBLIC_BASE_URL,
      forcePathStyle: env.S3_FORCE_PATH_STYLE ?? true,
    });
  }

  return getSharedFakeObjectStorageAdapter(env.MEDIA_PUBLIC_BASE_URL);
}
