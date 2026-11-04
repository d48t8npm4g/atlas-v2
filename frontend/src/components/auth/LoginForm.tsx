"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { type FormEvent, useEffect, useState } from "react";
import { API_BASE_URL, apiFetch } from "@/lib/api";

type ApiError = {
  message?: string | string[];
  retryAfterSeconds?: number;
};

type BackendStatus = "checking" | "connected" | "unavailable";

function getErrorMessage(payload: ApiError): string {
  if (Array.isArray(payload.message)) {
    return payload.message.join(" ");
  }

  if (payload.message === "Invalid credentials") {
    return "E-posta veya şifre hatalı.";
  }

  return payload.message ?? "Giriş yapılamadı. Bilgilerinizi kontrol edin.";
}

function getSafeReturnTo(requestedRoute: string | null): string {
  if (
    !requestedRoute ||
    !requestedRoute.startsWith("/") ||
    requestedRoute.startsWith("//") ||
    requestedRoute.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(requestedRoute)
  ) {
    return "/dashboard";
  }

  try {
    const destination = new URL(requestedRoute, window.location.origin);
    if (destination.origin !== window.location.origin) return "/dashboard";
    return `${destination.pathname}${destination.search}${destination.hash}`;
  } catch {
    return "/dashboard";
  }
}

export default function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [retryAfterSeconds, setRetryAfterSeconds] = useState(0);
  const [backendStatus, setBackendStatus] = useState<BackendStatus>("checking");
  const [healthCheckAttempt, setHealthCheckAttempt] = useState(0);

  useEffect(() => {
    if (retryAfterSeconds <= 0) return;

    const countdown = window.setInterval(() => {
      setRetryAfterSeconds((remaining) => Math.max(0, remaining - 1));
    }, 1000);

    return () => window.clearInterval(countdown);
  }, [retryAfterSeconds]);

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
        const health = (await response.json().catch(() => ({}))) as {
          database?: string;
        };

        if (active && !controller.signal.aborted) {
          setBackendStatus(
            response.ok && health.database === "connected"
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
    setError("");
    setIsSubmitting(true);

    try {
      const response = await apiFetch(`${API_BASE_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email: email.trim(), password }),
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as ApiError;
        if (
          response.status === 429 &&
          typeof payload.retryAfterSeconds === "number" &&
          Number.isFinite(payload.retryAfterSeconds)
        ) {
          setRetryAfterSeconds(Math.max(1, Math.ceil(payload.retryAfterSeconds)));
          setError("Çok fazla giriş denemesi. Güvenlik için giriş geçici olarak kilitlendi.");
          return;
        }
        setError(getErrorMessage(payload));
        return;
      }

      const user = (await response.json()) as {
        mustChangePassword?: boolean;
      };

      if (user.mustChangePassword) {
        router.replace("/settings/account");
        return;
      }

      const requestedRoute = new URLSearchParams(window.location.search).get(
        "returnTo",
      );
      router.replace(getSafeReturnTo(requestedRoute));
    } catch {
      setError(
        "Sunucuya ulaşılamadı. Backend servisinin çalıştığını kontrol edin.",
      );
    } finally {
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
              name="email"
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
              name="password"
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
