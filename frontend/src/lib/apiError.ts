export class ApiError extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

/** Translate a backend/demo error code to a user-facing key. */
export function errorKey(code: string | undefined | null): string {
  return `errors.${code || "GENERIC"}`;
}
