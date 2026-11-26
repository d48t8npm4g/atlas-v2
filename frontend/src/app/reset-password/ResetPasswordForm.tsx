"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  API_BASE_URL,
  AUTH_REQUEST_TIMEOUT_MS,
  apiFetch,
  createApiRequestTimeout,
  readApiResponse,
} from "@/lib/api";

function isPasswordResetConfirmation(value: unknown): value is { ok: true } {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    "ok" in value &&
    value.ok === true
  );
}

export default function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const queryToken = searchParams.get("token") ?? "";
  const tokenRef = useRef(queryToken);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasCompleted, setHasCompleted] = useState(false);
  const submitInFlight = useRef(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);

  useEffect(() => {
    const currentUrl = new URL(window.location.href);
    const fragmentParams = new URLSearchParams(currentUrl.hash.slice(1));
    const queryToken = currentUrl.searchParams.get("token") ?? "";
    const fragmentToken = fragmentParams.get("token") ?? "";
    if (!queryToken && fragmentToken) tokenRef.current = fragmentToken;

    const hasQueryToken = currentUrl.searchParams.has("token");
    const hasFragmentToken = fragmentParams.has("token");
    if (!hasQueryToken && !hasFragmentToken) return;

    currentUrl.searchParams.delete("token");
    fragmentParams.delete("token");
    currentUrl.hash = fragmentParams.toString();
    window.history.replaceState(
      window.history.state,
      "",
      `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`,
    );
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitInFlight.current || hasCompleted) return;
    setMessage("");
    setError("");
    if (!tokenRef.current) {
      setError("This reset link is missing its token. Request a new one.");
      return;
    }
    if (password !== confirmation) {
      setError("The passwords do not match.");
      return;
    }

    submitInFlight.current = true;
    setIsSubmitting(true);
    const requestTimeout = createApiRequestTimeout(
      AUTH_REQUEST_TIMEOUT_MS,
    );
    try {
      const response = await apiFetch(
        `${API_BASE_URL}/auth/password-reset/confirm`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: requestTimeout.signal,
          body: JSON.stringify({ token: tokenRef.current, password }),
        },
      );
      if (!response.ok) {
        setError("This reset link is invalid or expired. Request a new one.");
        return;
      }
      try {
        await readApiResponse(
          response,
          "Confirm password reset",
          isPasswordResetConfirmation,
        );
      } catch {
        setError(
          "The reset service returned an invalid response. Request a new link.",
        );
        return;
      }
      setMessage("Your password has been updated. You can now sign in.");
      tokenRef.current = "";
      setPassword("");
      setConfirmation("");
      setShowPassword(false);
      setShowConfirmation(false);
      setHasCompleted(true);
    } catch {
      setError(
        requestTimeout.didTimeout()
          ? "The request timed out. Try signing in with the new password; if it does not work, request a new reset link."
          : "The server could not be reached. Please try again.",
      );
    } finally {
      requestTimeout.clear();
      submitInFlight.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#09090B] px-4 py-10 text-white">
      <section className="w-full max-w-md rounded-3xl border border-white/10 bg-white/[0.03] p-8 backdrop-blur-xl sm:p-10">
        <div className="mb-8 text-center">
          <h1 className="text-3xl font-bold">Choose a new password</h1>
          <p className="mt-3 text-sm text-zinc-400">
            Use 12–128 characters. Reset links expire after 30 minutes.
          </p>
        </div>
        <form className="space-y-5" onSubmit={handleSubmit}>
          <div>
            <label
              className="mb-2 block text-sm font-medium text-zinc-300"
              htmlFor="password"
            >
              New password
            </label>
            <div className="relative">
              <input
                autoComplete="new-password"
                className="w-full rounded-2xl border border-white/10 bg-black/30 px-5 py-4 pr-20 text-white outline-none transition focus:border-blue-500"
                id="password"
                maxLength={128}
                minLength={12}
                disabled={isSubmitting || hasCompleted}
                onChange={(event) => setPassword(event.target.value)}
                required
                type={showPassword ? "text" : "password"}
                value={password}
              />
              <button
                aria-label={
                  showPassword ? "Hide new password" : "Show new password"
                }
                className="absolute inset-y-0 right-4 text-xs text-blue-400 hover:text-blue-300"
                onClick={() => setShowPassword((visible) => !visible)}
                disabled={isSubmitting || hasCompleted}
                type="button"
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
          </div>
          <div>
            <label
              className="mb-2 block text-sm font-medium text-zinc-300"
              htmlFor="confirmation"
            >
              Confirm password
            </label>
            <div className="relative">
              <input
                autoComplete="new-password"
                className="w-full rounded-2xl border border-white/10 bg-black/30 px-5 py-4 pr-20 text-white outline-none transition focus:border-blue-500"
                id="confirmation"
                maxLength={128}
                minLength={12}
                disabled={isSubmitting || hasCompleted}
                onChange={(event) => setConfirmation(event.target.value)}
                required
                type={showConfirmation ? "text" : "password"}
                value={confirmation}
              />
              <button
                aria-label={
                  showConfirmation
                    ? "Hide password confirmation"
                    : "Show password confirmation"
                }
                className="absolute inset-y-0 right-4 text-xs text-blue-400 hover:text-blue-300"
                onClick={() => setShowConfirmation((visible) => !visible)}
                disabled={isSubmitting || hasCompleted}
                type="button"
              >
                {showConfirmation ? "Hide" : "Show"}
              </button>
            </div>
          </div>
          {message && (
            <p
              className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200"
              role="status"
            >
              {message}
            </p>
          )}
          {error && (
            <p
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300"
              role="alert"
            >
              {error}
            </p>
          )}
          <button
            className="w-full rounded-2xl bg-blue-600 py-4 font-semibold transition hover:bg-blue-500 disabled:opacity-60"
            disabled={isSubmitting || hasCompleted}
            type="submit"
          >
            {isSubmitting ? "Updating…" : "Update password"}
          </button>
        </form>
        <p className="mt-6 text-center text-sm text-zinc-400">
          <Link className="text-blue-400 hover:text-blue-300" href="/">
            Back to sign in
          </Link>
        </p>
      </section>
    </main>
  );
}
