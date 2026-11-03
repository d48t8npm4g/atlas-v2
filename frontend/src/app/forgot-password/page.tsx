"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import { API_BASE_URL, apiFetch } from "@/lib/api";

const GENERIC_MESSAGE =
  "If an active account exists for that email, reset instructions will be sent.";
const DELIVERY_UNAVAILABLE_MESSAGE =
  "Password reset email is not configured for this Atlas instance, so no email was sent. Ask your administrator to configure SMTP or reset the password from the backend terminal.";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deliveryUnavailable, setDeliveryUnavailable] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setError("");
    setDeliveryUnavailable(false);
    setIsSubmitting(true);

    try {
      const response = await apiFetch(`${API_BASE_URL}/auth/password-reset/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });

      if (!response.ok) {
        setError("The request could not be submitted. Check the email address and try again.");
        return;
      }

      const payload = (await response.json().catch(() => ({}))) as {
        message?: string;
        emailDeliveryConfigured?: boolean;
      };
      const isDeliveryUnavailable = payload.emailDeliveryConfigured === false;
      setDeliveryUnavailable(isDeliveryUnavailable);
      setMessage(
        isDeliveryUnavailable
          ? DELIVERY_UNAVAILABLE_MESSAGE
          : payload.message ?? GENERIC_MESSAGE,
      );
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
          <h1 className="text-3xl font-bold">Reset your password</h1>
          <p className="mt-3 text-sm text-zinc-400">
            Enter your account email. Reset instructions can be sent when email delivery is configured and the account is active.
          </p>
        </div>
        <form className="space-y-5" onSubmit={handleSubmit}>
          <div>
            <label className="mb-2 block text-sm font-medium text-zinc-300" htmlFor="email">
              Email
            </label>
            <input
              autoComplete="email"
              className="w-full rounded-2xl border border-white/10 bg-black/30 px-5 py-4 text-white outline-none transition focus:border-blue-500"
              id="email"
              maxLength={254}
              onChange={(event) => setEmail(event.target.value)}
              required
              type="email"
              value={email}
            />
          </div>
          {message && (
            <p
              className={`rounded-xl border px-4 py-3 text-sm ${
                deliveryUnavailable
                  ? "border-amber-500/30 bg-amber-500/10 text-amber-200"
                  : "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
              }`}
              role="status"
            >
              {message}
            </p>
          )}
          {error && <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300" role="alert">{error}</p>}
          <button className="w-full rounded-2xl bg-blue-600 py-4 font-semibold transition hover:bg-blue-500 disabled:opacity-60" disabled={isSubmitting} type="submit">
            {isSubmitting ? "Sending…" : "Send reset link"}
          </button>
        </form>
        <p className="mt-6 text-center text-sm text-zinc-400">
          <Link className="text-blue-400 hover:text-blue-300" href="/">Back to sign in</Link>
        </p>
      </section>
    </main>
  );
}
