"use client";

import { type FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { API_BASE_URL, apiFetch } from "@/lib/api";

type ApiError = { message?: string | string[] };
type AccountUser = {
  email: string;
  name: string | null;
  role: string;
  isActive: boolean;
  mustChangePassword: boolean;
};

async function responseError(response: Response) {
  const payload = (await response.json().catch(() => ({}))) as ApiError;
  if (Array.isArray(payload.message)) return payload.message.join(" ");
  return payload.message ?? "Password could not be changed. Try again.";
}

export default function MyAccountPage() {
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [accountUser, setAccountUser] = useState<AccountUser | null>(null);
  const [accountLoadError, setAccountLoadError] = useState(false);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  useEffect(() => {
    apiFetch(`${API_BASE_URL}/auth/me`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) {
          setAccountLoadError(true);
          return;
        }
        const user = (await response.json()) as AccountUser;
        setAccountUser(user);
        setMustChangePassword(Boolean(user.mustChangePassword));
      })
      .catch(() => setAccountLoadError(true));
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (newPassword !== confirmPassword) {
      setError("The new passwords do not match.");
      return;
    }

    setIsSaving(true);
    try {
      const response = await apiFetch(`${API_BASE_URL}/auth/me/password`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });

      if (!response.ok) {
        throw new Error(await responseError(response));
      }

      setSuccess(true);
      window.setTimeout(() => {
        router.replace("/");
        router.refresh();
      }, 900);
    } catch (changeError) {
      setError(
        changeError instanceof Error
          ? changeError.message
          : "Password could not be changed. Try again.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <p className="text-sm text-zinc-400">
          Update your password. You’ll need to sign in again after changing it.
        </p>
      </div>

      {mustChangePassword && (
        <p
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
          role="status"
        >
          An administrator assigned a temporary password to your account. Change
          it here before using Atlas.
        </p>
      )}

      <section
        aria-label="Account information"
        className="rounded-2xl border border-zinc-800 bg-zinc-950 p-6"
      >
        <h2 className="text-lg font-semibold text-white">Account information</h2>
        {accountUser ? (
          <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-zinc-500">Name</dt>
              <dd className="mt-1 text-zinc-200">{accountUser.name?.trim() || "Not set"}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">Email</dt>
              <dd className="mt-1 break-all text-zinc-200">{accountUser.email}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">Role</dt>
              <dd className="mt-1 text-zinc-200">{accountUser.role.replaceAll("_", " ")}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">Account status</dt>
              <dd className={accountUser.isActive ? "mt-1 text-emerald-300" : "mt-1 text-amber-300"}>
                {accountUser.isActive ? "Active" : "Inactive"}
              </dd>
            </div>
          </dl>
        ) : accountLoadError ? (
          <p className="mt-3 text-sm text-amber-300" role="status">
            Account information could not be loaded. Refresh the page or sign in again.
          </p>
        ) : (
          <p className="mt-3 text-sm text-zinc-500" role="status">
            Loading account information…
          </p>
        )}
      </section>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-6">
        <h2 className="text-lg font-semibold text-white">Change password</h2>
        <p className="mt-1 text-sm text-zinc-500">
          Choose a password with 12–128 characters. Changing it signs out all
          sessions.
        </p>

        <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
          <label className="block space-y-2 text-sm text-zinc-300">
            <span>Current password</span>
            <div className="relative">
              <input
                autoComplete="current-password"
                className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 pr-20 text-white outline-none focus:border-blue-500"
                onChange={(event) => setCurrentPassword(event.target.value)}
                required
                type={showCurrentPassword ? "text" : "password"}
                value={currentPassword}
              />
              <button
                aria-label={showCurrentPassword ? "Hide current password" : "Show current password"}
                className="absolute inset-y-0 right-3 text-xs text-blue-400 hover:text-blue-300"
                onClick={() => setShowCurrentPassword((visible) => !visible)}
                type="button"
              >
                {showCurrentPassword ? "Hide" : "Show"}
              </button>
            </div>
          </label>
          <label className="block space-y-2 text-sm text-zinc-300">
            <span>New password</span>
            <div className="relative">
              <input
                autoComplete="new-password"
                className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 pr-20 text-white outline-none focus:border-blue-500"
                minLength={12}
                maxLength={128}
                onChange={(event) => setNewPassword(event.target.value)}
                required
                type={showNewPassword ? "text" : "password"}
                value={newPassword}
              />
              <button
                aria-label={showNewPassword ? "Hide new password" : "Show new password"}
                className="absolute inset-y-0 right-3 text-xs text-blue-400 hover:text-blue-300"
                onClick={() => setShowNewPassword((visible) => !visible)}
                type="button"
              >
                {showNewPassword ? "Hide" : "Show"}
              </button>
            </div>
          </label>
          <label className="block space-y-2 text-sm text-zinc-300">
            <span>Confirm new password</span>
            <div className="relative">
              <input
                autoComplete="new-password"
                className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 pr-20 text-white outline-none focus:border-blue-500"
                minLength={12}
                maxLength={128}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
                type={showConfirmPassword ? "text" : "password"}
                value={confirmPassword}
              />
              <button
                aria-label={showConfirmPassword ? "Hide password confirmation" : "Show password confirmation"}
                className="absolute inset-y-0 right-3 text-xs text-blue-400 hover:text-blue-300"
                onClick={() => setShowConfirmPassword((visible) => !visible)}
                type="button"
              >
                {showConfirmPassword ? "Hide" : "Show"}
              </button>
            </div>
          </label>

          {error && (
            <p
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300"
              role="alert"
            >
              {error}
            </p>
          )}
          {success && (
            <p
              className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300"
              role="status"
            >
              Password changed. Redirecting you to sign in…
            </p>
          )}

          <button
            className="rounded-xl bg-blue-600 px-5 py-3 font-medium text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={isSaving || success}
            type="submit"
          >
            {isSaving ? "Saving…" : "Change password"}
          </button>
        </form>
      </section>
    </div>
  );
}
