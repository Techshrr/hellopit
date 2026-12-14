export class UpdaterError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = "UpdaterError";
    this.code = code;
    this.status = status;
  }
}
