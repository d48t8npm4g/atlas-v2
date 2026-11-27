function resolveApiBaseUrl(configuredUrl: string | undefined): string {
  const candidate = configuredUrl ?? "http://localhost:3001";
  let parsed: URL;

  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error("NEXT_PUBLIC_API_URL must be an absolute HTTP(S) URL.");
  }

  const schemeSeparator = candidate.indexOf("://");
  if (schemeSeparator < 0) {
    throw new Error("NEXT_PUBLIC_API_URL must be an absolute HTTP(S) URL.");
  }
  const authority = candidate.slice(schemeSeparator + 3).split(/[/?#]/, 1)[0];

  if (
    !["http:", "https:"].includes(parsed.protocol) ||
    (process.env.NODE_ENV === "production" &&
      parsed.protocol !== "https:" &&
      !["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname)) ||
    authority.includes("@") ||
    parsed.username ||
    parsed.password ||
    candidate.includes("?") ||
    candidate.includes("#")
  ) {
    throw new Error(
      "NEXT_PUBLIC_API_URL must use HTTPS in production except for loopback addresses, and must not include credentials, query, or fragment.",
    );
  }

  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
}

export const API_BASE_URL = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);
export const API_REQUEST_TIMEOUT_MS = 30_000;
export const AUTH_REQUEST_TIMEOUT_MS = 15_000;
const ACTIVE_FACTORY_STORAGE_KEY = "atlas.activeFactoryId";

export function getActiveFactoryId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(ACTIVE_FACTORY_STORAGE_KEY);
    return value?.trim() || null;
  } catch {
    return null;
  }
}

export function setActiveFactoryId(factoryId: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (factoryId) {
      window.localStorage.setItem(ACTIVE_FACTORY_STORAGE_KEY, factoryId);
    } else {
      window.localStorage.removeItem(ACTIVE_FACTORY_STORAGE_KEY);
    }
    window.dispatchEvent(
      new CustomEvent("atlas:factory-change", { detail: factoryId }),
    );
  } catch {
    // The server continues to use the user's default factory if storage is unavailable.
  }
}

type ResponseGuard<T> = (value: unknown) => value is T;
const MAX_API_ERROR_BYTES = 8 * 1024;
const MAX_API_ERROR_MESSAGES = 10;
const MAX_API_ERROR_MESSAGE_LENGTH = 1000;

export interface ApiErrorPayload {
  message?: string | string[];
  retryAfterSeconds?: number;
  rateLimitScope?: "account" | "ip";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseApiErrorPayload(value: unknown): ApiErrorPayload {
  if (!isRecord(value)) return {};

  const payload: ApiErrorPayload = {};
  if (typeof value.message === "string" && value.message.trim()) {
    payload.message = value.message
      .trim()
      .slice(0, MAX_API_ERROR_MESSAGE_LENGTH);
  } else if (Array.isArray(value.message)) {
    const messages = value.message
      .slice(0, MAX_API_ERROR_MESSAGES)
      .filter(
        (message): message is string =>
          typeof message === "string" && message.trim().length > 0,
      )
      .map((message) => message.trim().slice(0, MAX_API_ERROR_MESSAGE_LENGTH));
    if (messages.length > 0) payload.message = messages;
  }

  if (
    typeof value.retryAfterSeconds === "number" &&
    Number.isSafeInteger(value.retryAfterSeconds) &&
    value.retryAfterSeconds > 0
  ) {
    payload.retryAfterSeconds = value.retryAfterSeconds;
  }

  if (value.rateLimitScope === "account" || value.rateLimitScope === "ip") {
    payload.rateLimitScope = value.rateLimitScope;
  }

  return payload;
}

async function readBoundedResponseText(
  response: Response,
): Promise<{ text: string; truncated: boolean }> {
  if (!response.body) return { text: "", truncated: false };

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let truncated = false;
  const readLimit = MAX_API_ERROR_BYTES + 1;
  try {
    while (totalBytes < readLimit) {
      const { done, value } = await reader.read();
      if (done) break;

      const remainingBytes = readLimit - totalBytes;
      const chunk = value.slice(0, remainingBytes);
      chunks.push(chunk);
      totalBytes += chunk.byteLength;
      if (chunk.byteLength < value.byteLength) {
        truncated = true;
        void reader.cancel().catch(() => undefined);
        break;
      }
      if (totalBytes === readLimit) {
        truncated = true;
        void reader.cancel().catch(() => undefined);
      }
    }
  } catch {
    // Preserve any bytes already received so the error still has context.
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(Math.min(totalBytes, MAX_API_ERROR_BYTES));
  let offset = 0;
  for (const chunk of chunks) {
    const remainingBytes = body.byteLength - offset;
    if (remainingBytes <= 0) break;
    const bytes = chunk.subarray(0, remainingBytes);
    body.set(bytes, offset);
    offset += bytes.byteLength;
  }
  return { text: new TextDecoder().decode(body), truncated };
}

export async function parseApiErrorResponse(
  response: Response,
): Promise<ApiErrorPayload> {
  const { text, truncated } = await readBoundedResponseText(response);
  if (truncated) return {};

  try {
    return parseApiErrorPayload(JSON.parse(text));
  } catch {
    return {};
  }
}

function parseApiErrorMessage(text: string, fallback: string): string {
  if (!text.trim()) return fallback;

  try {
    const payload = parseApiErrorPayload(JSON.parse(text));
    const message = Array.isArray(payload.message)
      ? payload.message.join(", ")
      : payload.message;
    if (message) return message.slice(0, 1000);
  } catch {
    // Keep a plain-text error response readable.
  }

  return text.trim().slice(0, 1000) || fallback;
}

export async function formatApiError(
  response: Response,
  operation: string,
): Promise<string> {
  const { text, truncated } = await readBoundedResponseText(response);
  const message = truncated
    ? "The error response was too large to display."
    : parseApiErrorMessage(
        text,
        response.statusText || "No error details were returned.",
      );
  return `${operation} failed. HTTP ${response.status}: ${message}`;
}

export async function readApiResponse<T>(
  response: Response,
  operation: string,
  isExpected: ResponseGuard<T>,
): Promise<T> {
  if (!response.ok) {
    throw new Error(await formatApiError(response, operation));
  }
  if (response.status === 204) {
    throw new Error(`${operation} returned an empty response.`);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`${operation} returned invalid JSON.`);
  }
  if (!isExpected(payload)) {
    throw new Error(`${operation} returned an unexpected response format.`);
  }
  return payload;
}

export async function assertApiSuccess(
  response: Response,
  operation: string,
): Promise<void> {
  if (!response.ok) {
    throw new Error(await formatApiError(response, operation));
  }
}

export function apiFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
): Promise<Response> {
  const timeoutSignal = AbortSignal.timeout(API_REQUEST_TIMEOUT_MS);
  const signal = init.signal
    ? AbortSignal.any([init.signal, timeoutSignal])
    : timeoutSignal;
  const headers = new Headers(init.headers);
  const factoryId = getActiveFactoryId();
  if (factoryId && !headers.has("X-Atlas-Factory-Id")) {
    headers.set("X-Atlas-Factory-Id", factoryId);
  }

  return fetch(input, {
    ...init,
    headers,
    signal,
    credentials: init.credentials ?? "include",
  });
}

export function createApiRequestTimeout(timeoutMs: number) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) {
    throw new RangeError("Request timeout must be a positive safe integer.");
  }

  const controller = new AbortController();
  let didTimeout = false;
  const timeout = globalThis.setTimeout(() => {
    didTimeout = true;
    controller.abort();
  }, timeoutMs);

  return {
    signal: controller.signal,
    didTimeout: () => didTimeout,
    clear: () => globalThis.clearTimeout(timeout),
  };
}
