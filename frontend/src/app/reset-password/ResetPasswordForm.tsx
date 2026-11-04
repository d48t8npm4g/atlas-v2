"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { API_BASE_URL, apiFetch } from "@/lib/api";

export default function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const queryToken = searchParams.get("token") ?? "";
  const [token, setToken] = useState(queryToken);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);

  useEffect(() => {
    if (queryToken) setToken(queryToken);

    const currentUrl = new URL(window.location.href);
    if (!currentUrl.searchParams.has("token")) return;

    currentUrl.searchParams.delete("token");
    window.history.replaceState(
      window.history.state,
      "",
      `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`,
    );
  }, [queryToken]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setError("");
    if (!token) {
      setError("This reset link is missing its token. Request a new one.");
      return;
    }
    if (password !== confirmation) {
      setError("The passwords do not match.");
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await apiFetch(`${API_BASE_URL}/auth/password-reset/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      if (!response.ok) {
        setError("This reset link is invalid or expired. Request a new one.");
        return;
      }
      setMessage("Your password has been updated. You can now sign in.");
      setPassword("");
      setConfirmation("");
    } catch {
      setError("The server could not be reached. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#09090B] px-4 py-10 text-white">
      <section className="w-full max-w-md rounded-3xl border border-white/10 bg-white/[0.03] p-8 backdrop-blur-xl sm:p-10">
        <div className="mb-8 text-center">
          <h1 className="text-3xl font-bold">Choose a new password</h1>
          <p className="mt-3 text-sm text-zinc-400">Use 12–128 characters. Reset links expire after 30 minutes.</p>
        </div>
        <form className="space-y-5" onSubmit={handleSubmit}>
          <div>
            <label className="mb-2 block text-sm font-medium text-zinc-300" htmlFor="password">New password</label>
            <div className="relative">
              <input autoComplete="new-password" className="w-full rounded-2xl border border-white/10 bg-black/30 px-5 py-4 pr-20 text-white outline-none transition focus:border-blue-500" id="password" maxLength={128} minLength={12} onChange={(event) => setPassword(event.target.value)} required type={showPassword ? "text" : "password"} value={password} />
              <button aria-label={showPassword ? "Hide new password" : "Show new password"} className="absolute inset-y-0 right-4 text-xs text-blue-400 hover:text-blue-300" onClick={() => setShowPassword((visible) => !visible)} type="button">
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
          </div>
          <div>
            <label className="mb-2 block text-sm font-medium text-zinc-300" htmlFor="confirmation">Confirm password</label>
            <div className="relative">
              <input autoComplete="new-password" className="w-full rounded-2xl border border-white/10 bg-black/30 px-5 py-4 pr-20 text-white outline-none transition focus:border-blue-500" id="confirmation" maxLength={128} minLength={12} onChange={(event) => setConfirmation(event.target.value)} required type={showConfirmation ? "text" : "password"} value={confirmation} />
              <button aria-label={showConfirmation ? "Hide password confirmation" : "Show password confirmation"} className="absolute inset-y-0 right-4 text-xs text-blue-400 hover:text-blue-300" onClick={() => setShowConfirmation((visible) => !visible)} type="button">
                {showConfirmation ? "Hide" : "Show"}
              </button>
            </div>
          </div>
          {message && <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200" role="status">{message}</p>}
          {error && <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300" role="alert">{error}</p>}
          <button className="w-full rounded-2xl bg-blue-600 py-4 font-semibold transition hover:bg-blue-500 disabled:opacity-60" disabled={isSubmitting} type="submit">{isSubmitting ? "Updating…" : "Update password"}</button>
        </form>
        <p className="mt-6 text-center text-sm text-zinc-400"><Link className="text-blue-400 hover:text-blue-300" href="/">Back to sign in</Link></p>
      </section>
    </main>
  );
}
