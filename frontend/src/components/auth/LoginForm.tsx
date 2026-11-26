"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  API_BASE_URL,
  AUTH_REQUEST_TIMEOUT_MS,
  apiFetch,
  createApiRequestTimeout,
  parseApiErrorResponse,
} from "@/lib/api";
import { isAuthSession } from "@/lib/authSession";
import { getSafeReturnTo } from "@/lib/auth-return-to.mjs";

type BackendStatus = "checking" | "connected" | "unavailable";
const MAX_LOGIN_LOCK_SECONDS = 15 * 60;

function isHealthyAtlasResponse(value: unknown): value is {
  application: "Atlas Factory OS";
  status: "ok";
  database: "connected";
} {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    "application" in value &&
    value.application === "Atlas Factory OS" &&
    "status" in value &&
    value.status === "ok" &&
    "database" in value &&
    value.database === "connected"
  );
}

function getRetryAfterHeaderSeconds(headerValue: string | null): number | null {
  if (!headerValue) return null;

  const trimmedValue = headerValue.trim();
  if (/^\d+$/.test(trimmedValue)) {
    const seconds = Number(trimmedValue);
    return Number.isSafeInteger(seconds) ? seconds : null;
  }

  const retryAt = Date.parse(trimmedValue);
  return Number.isNaN(retryAt)
    ? null
    : Math.max(0, Math.ceil((retryAt - Date.now()) / 1000));
}

function getErrorMessage(
  payload: Awaited<ReturnType<typeof parseApiErrorResponse>>,
): string {
  if (Array.isArray(payload.message)) {
    return payload.message.join(" ");
  }

  if (payload.message === "Invalid credentials") {
    return "Invalid email or password.";
  }

  return payload.message ?? "Sign-in failed. Check your details and try again.";
}

export default function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [retryAfterSeconds, setRetryAfterSeconds] = useState(0);
  const [retryDeadlineMs, setRetryDeadlineMs] = useState<number | null>(null);
  const [backendStatus, setBackendStatus] = useState<BackendStatus>("checking");
  const [healthCheckAttempt, setHealthCheckAttempt] = useState(0);
  const submitInFlight = useRef(false);

  useEffect(() => {
    if (retryDeadlineMs === null) return;

    const updateRemainingTime = () => {
      const remaining = Math.max(
        0,
        Math.ceil((retryDeadlineMs - window.performance.now()) / 1000),
      );
      setRetryAfterSeconds(remaining);
      if (remaining === 0) setRetryDeadlineMs(null);
    };

    updateRemainingTime();
    const countdown = window.setInterval(updateRemainingTime, 1000);
    document.addEventListener("visibilitychange", updateRemainingTime);
    return () => {
      window.clearInterval(countdown);
      document.removeEventListener("visibilitychange", updateRemainingTime);
    };
  }, [retryDeadlineMs]);

  useEffect(() => {
    const currentUrl = new URL(window.location.href);
    const hadCredentialParams =
      currentUrl.searchParams.has("email") ||
      currentUrl.searchParams.has("password");

    if (hadCredentialParams) {
      currentUrl.searchParams.delete("email");
      currentUrl.searchParams.delete("password");
      window.history.replaceState(
        window.history.state,
        "",
        `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`,
      );
    }
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      controller.abort();
      if (active) setBackendStatus("unavailable");
    }, 5000);

    apiFetch(`${API_BASE_URL}/health`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const health: unknown = await response.json().catch(() => null);

        if (active && !controller.signal.aborted) {
          setBackendStatus(
            response.ok && isHealthyAtlasResponse(health)
              ? "connected"
              : "unavailable",
          );
        }
      })
      .catch(() => {
        if (active) setBackendStatus("unavailable");
      })
      .finally(() => window.clearTimeout(timeout));

    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [healthCheckAttempt]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitInFlight.current || isSubmitting || retryAfterSeconds > 0) {
      return;
    }

    submitInFlight.current = true;
    setError("");
    setIsSubmitting(true);
    const requestTimeout = createApiRequestTimeout(AUTH_REQUEST_TIMEOUT_MS);

    try {
      const response = await apiFetch(`${API_BASE_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        signal: requestTimeout.signal,
        body: JSON.stringify({ email: email.trim(), password }),
      });

      if (!response.ok) {
        const payload = await parseApiErrorResponse(response);
        if (response.status === 429) {
          if (payload.rateLimitScope === "ip") {
            setError(
              "This network has had many failed sign-in attempts. Check your password and try again.",
            );
            return;
          }

          const retrySeconds =
            payload.retryAfterSeconds ??
            getRetryAfterHeaderSeconds(response.headers.get("Retry-After")) ??
            MAX_LOGIN_LOCK_SECONDS;
          const boundedRetrySeconds = Math.min(
            retrySeconds,
            MAX_LOGIN_LOCK_SECONDS,
          );
          setRetryAfterSeconds(boundedRetrySeconds);
          setRetryDeadlineMs(
            window.performance.now() + boundedRetrySeconds * 1000,
          );
          setError(
            "Too many failed sign-in attempts for this account. Sign-in is temporarily locked for your security.",
          );
          return;
        }
        setError(getErrorMessage(payload));
        return;
      }

      const payload: unknown = await response.json().catch(() => null);
      if (!isAuthSession(payload)) {
        await apiFetch(`${API_BASE_URL}/auth/logout`, { method: "POST" }).catch(
          () => undefined,
        );
        setError(
          "The sign-in response could not be verified. Please try again.",
        );
        return;
      }

      if (payload.mustChangePassword) {
        router.replace("/settings/account");
        return;
      }

      const requestedRoute = new URLSearchParams(window.location.search).get(
        "returnTo",
      );
      router.replace(getSafeReturnTo(requestedRoute, window.location.origin));
    } catch {
      setError(
        requestTimeout.didTimeout()
          ? "The sign-in request timed out. Check the server connection and try again."
          : "Could not reach the server. Check that the backend is running.",
      );
    } finally {
      requestTimeout.clear();
      submitInFlight.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#09090B] px-4 py-10">
      <div className="absolute left-1/2 top-0 h-[500px] w-[500px] -translate-x-1/2 rounded-full bg-blue-600/10 blur-[160px]" />

      <section className="relative w-full max-w-md rounded-3xl border border-white/10 bg-white/[0.03] p-8 backdrop-blur-xl sm:p-10">
        <div className="mb-10 text-center">
          <h1 className="text-5xl font-black tracking-wide text-white">
            ATLAS
          </h1>
          <p className="mt-3 text-sm uppercase tracking-[0.25em] text-blue-400">
            Factory Operating System
          </p>
        </div>

        <div className="mb-6 flex min-h-5 items-center justify-center gap-3">
          <p
            aria-live="polite"
            className="flex items-center gap-2 text-xs text-zinc-400"
            role="status"
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full ${
                backendStatus === "connected"
                  ? "bg-emerald-400"
                  : backendStatus === "unavailable"
                    ? "bg-red-400"
                    : "motion-safe:animate-pulse bg-amber-400"
              }`}
            />
            {backendStatus === "connected"
              ? "Server and database connected"
              : backendStatus === "unavailable"
                ? "Server or database unavailable"
                : "Checking server and database…"}
          </p>
          {backendStatus === "unavailable" && (
            <button
              className="text-xs font-medium text-blue-400 transition hover:text-blue-300"
              onClick={() => {
                setBackendStatus("checking");
                setHealthCheckAttempt((attempt) => attempt + 1);
              }}
              type="button"
            >
              Check again
            </button>
          )}
        </div>

        <form
          aria-busy={isSubmitting}
          className="space-y-6"
          method="post"
          onSubmit={handleSubmit}
        >
          <div>
            <label
              className="mb-2 block text-sm font-medium text-zinc-300"
              htmlFor="email"
            >
              Email
            </label>
            <input
              autoComplete="username"
              className="w-full rounded-2xl border border-white/10 bg-black/30 px-5 py-4 text-white outline-none transition focus:border-blue-500"
              id="email"
              maxLength={254}
              name="email"
              disabled={isSubmitting}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@company.com"
              required
              type="email"
              value={email}
            />
            <div className="mt-2 text-right">
              <Link
                className="text-sm text-blue-400 transition hover:text-blue-300"
                href="/forgot-password"
              >
                Forgot password?
              </Link>
            </div>
          </div>

          <div>
            <label
              className="mb-2 block text-sm font-medium text-zinc-300"
              htmlFor="password"
            >
              Password
            </label>
            <input
              autoComplete="current-password"
              className="w-full rounded-2xl border border-white/10 bg-black/30 px-5 py-4 text-white outline-none transition focus:border-blue-500"
              id="password"
              maxLength={1024}
              name="password"
              disabled={isSubmitting}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="••••••••"
              required
              type="password"
              value={password}
            />
          </div>

          {error && (
            <p
              aria-live="polite"
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300"
              role="alert"
            >
              {error}
            </p>
          )}

          <button
            className="mt-2 w-full rounded-2xl bg-blue-600 py-4 text-lg font-semibold text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={isSubmitting || retryAfterSeconds > 0}
            type="submit"
          >
            {isSubmitting
              ? "Signing in…"
              : retryAfterSeconds > 0
                ? `Try again in ${Math.floor(retryAfterSeconds / 60)}:${String(retryAfterSeconds % 60).padStart(2, "0")}`
                : "Sign In"}
          </button>
        </form>
      </section>
    </main>
  );
}
