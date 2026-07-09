// Unified API response helpers.
// Every route handler returns a JSON envelope: { ok: true, data } | { ok: false, error }.

import { NextResponse } from "next/server";
import { ZodError } from "zod";

export type ApiResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string; details?: unknown } };

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number = 400,
    public details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new ApiError("bad_request", message, 400, details);
export const unauthorized = (message: string = "未登录") =>
  new ApiError("unauthorized", message, 401);
export const forbidden = (message: string = "无权访问") =>
  new ApiError("forbidden", message, 403);
export const notFound = (resource: string) =>
  new ApiError("not_found", `${resource} not found`, 404);
export const conflict = (message: string, details?: unknown) =>
  new ApiError("conflict", message, 409, details);
export const internal = (message: string, details?: unknown) =>
  new ApiError("internal", message, 500, details);
export const serviceUnavailable = (message: string, details?: unknown) =>
  new ApiError("service_unavailable", message, 503, details);

export function ok<T>(data: T, status: number = 200) {
  return NextResponse.json({ ok: true, data } satisfies ApiResponse<T>, { status });
}

export function fail(error: ApiError) {
  return NextResponse.json(
    { ok: false, error: { code: error.code, message: error.message, details: error.details } },
    { status: error.status },
  );
}

/** Wrap a route handler with unified error handling. */
export function handler<T>(
  fn: () => Promise<NextResponse | T>,
): Promise<NextResponse> {
  return fn()
    .then((result) => (result instanceof NextResponse ? result : ok(result as T)))
    .catch((err: unknown) => {
      if (err instanceof ApiError) return fail(err);
      if (err instanceof ZodError) {
        return fail(
          new ApiError("validation_error", "Request validation failed", 400, err.issues),
        );
      }
      console.error("[api] unhandled error", err);
      return fail(new ApiError("internal", "Internal server error", 500));
    });
}

/** Parse JSON body with a Zod schema. Throws ApiError on invalid JSON or schema mismatch. */
export async function parseBody<T>(
  req: Request,
  schema: { parse: (v: unknown) => T },
): Promise<T> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw badRequest("Invalid JSON body");
  }
  return schema.parse(json);
}
