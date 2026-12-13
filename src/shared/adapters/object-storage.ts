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
  private readonly store = new Map<string, { body: Uint8Array; contentType: string; url: string }>();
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
