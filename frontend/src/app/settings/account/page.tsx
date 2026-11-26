"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  API_BASE_URL,
  AUTH_REQUEST_TIMEOUT_MS,
  apiFetch,
  createApiRequestTimeout,
  formatApiError,
} from "@/lib/api";
import { useAuthSession } from "@/lib/AuthSessionContext";
import { isAuthSession } from "@/lib/authSession";

export default function MyAccountPage() {
  const router = useRouter();
  const {
    user: accountUser,
    loading: accountLoading,
    updateUser,
  } = useAuthSession();
  const [profileName, setProfileName] = useState(accountUser?.name ?? "");
  const [profileError, setProfileError] = useState("");
  const [profileSuccess, setProfileSuccess] = useState("");
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const profileSaveInFlight = useRef(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const passwordChangeInFlight = useRef(false);
  const navigationTimeoutRef = useRef<number | null>(null);

  async function handleProfileSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (profileSaveInFlight.current || isSavingProfile) return;
    setProfileError("");
    setProfileSuccess("");
    profileSaveInFlight.current = true;
    setIsSavingProfile(true);
    try {
      const response = await apiFetch(`${API_BASE_URL}/auth/me`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: profileName.trim() }),
      });
      if (!response.ok) {
        throw new Error(await formatApiError(response, "Update profile"));
      }
      const payload: unknown = await response.json();
      if (!isAuthSession(payload)) {
        throw new Error("Profil yanıtı doğrulanamadı. Lütfen tekrar deneyin.");
      }
      updateUser(payload);
      setProfileName(payload.name ?? "");
      setProfileSuccess("Ad soyad kaydedildi.");
    } catch (profileSaveError) {
      setProfileError(
        profileSaveError instanceof Error
          ? profileSaveError.message
          : "Ad soyad kaydedilemedi. Tekrar deneyin.",
      );
    } finally {
      profileSaveInFlight.current = false;
      setIsSavingProfile(false);
    }
  }

  useEffect(
    () => () => {
      if (navigationTimeoutRef.current !== null) {
        window.clearTimeout(navigationTimeoutRef.current);
      }
    },
    [],
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (passwordChangeInFlight.current || isSaving || success) return;
    setError("");

    if (newPassword !== confirmPassword) {
      setError("The new passwords do not match.");
      return;
    }

    passwordChangeInFlight.current = true;
    setIsSaving(true);
    const requestTimeout = createApiRequestTimeout(
      AUTH_REQUEST_TIMEOUT_MS,
    );
    try {
      const response = await apiFetch(`${API_BASE_URL}/auth/me/password`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        signal: requestTimeout.signal,
        body: JSON.stringify({ currentPassword, newPassword }),
      });

      if (!response.ok) {
        throw new Error(await formatApiError(response, "Change password"));
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setShowCurrentPassword(false);
      setShowNewPassword(false);
      setShowConfirmPassword(false);
      setSuccess(true);
      navigationTimeoutRef.current = window.setTimeout(() => {
        navigationTimeoutRef.current = null;
        router.replace("/");
        router.refresh();
      }, 900);
    } catch (changeError) {
      setError(
        requestTimeout.didTimeout()
          ? "Password update timed out. Try signing in with the new password; if that fails, retry the change."
          : changeError instanceof Error
          ? changeError.message
          : "Password could not be changed. Try again.",
      );
    } finally {
      requestTimeout.clear();
      passwordChangeInFlight.current = false;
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

      {accountUser?.mustChangePassword && (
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
        <h2 className="text-lg font-semibold text-white">
          Account information
        </h2>
        {accountUser ? (
          <>
            <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-zinc-500">Email</dt>
                <dd className="mt-1 break-all text-zinc-200">
                  {accountUser.email}
                </dd>
              </div>
              <div>
                <dt className="text-zinc-500">Role</dt>
                <dd className="mt-1 text-zinc-200">
                  {accountUser.role.replaceAll("_", " ")}
                </dd>
              </div>
              <div>
                <dt className="text-zinc-500">Account status</dt>
                <dd
                  className={
                    accountUser.isActive
                      ? "mt-1 text-emerald-300"
                      : "mt-1 text-amber-300"
                  }
                >
                  {accountUser.isActive ? "Active" : "Inactive"}
                </dd>
              </div>
            </dl>
            <form
              className="mt-6 space-y-3 border-t border-zinc-800 pt-5"
              onSubmit={handleProfileSubmit}
            >
              <label className="block space-y-2 text-sm text-zinc-300">
                <span>Ad soyad</span>
                <input
                  autoComplete="name"
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-white outline-none focus:border-blue-500"
                  disabled={isSavingProfile || accountUser.mustChangePassword}
                  maxLength={100}
                  minLength={2}
                  onChange={(event) => setProfileName(event.target.value)}
                  required
                  value={profileName}
                />
              </label>
              {accountUser.mustChangePassword && (
                <p className="text-sm text-amber-300" role="status">
                  Önce geçici parolanı değiştir, sonra ad soyadını kaydedebilirsin.
                </p>
              )}
              {profileError && (
                <p className="text-sm text-red-300" role="alert">
                  {profileError}
                </p>
              )}
              {profileSuccess && (
                <p className="text-sm text-emerald-300" role="status">
                  {profileSuccess}
                </p>
              )}
              <button
                className="rounded-xl bg-blue-600 px-5 py-3 font-medium text-white transition hover:bg-blue-500 disabled:opacity-60"
                disabled={isSavingProfile || accountUser.mustChangePassword}
                type="submit"
              >
                {isSavingProfile ? "Kaydediliyor…" : "Ad soyadı kaydet"}
              </button>
            </form>
          </>
        ) : !accountLoading ? (
          <p className="mt-3 text-sm text-amber-300" role="status">
            Account information could not be loaded. Refresh the page or sign in
            again.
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
                disabled={isSaving || success}
                onChange={(event) => setCurrentPassword(event.target.value)}
                required
                type={showCurrentPassword ? "text" : "password"}
                value={currentPassword}
              />
              <button
                aria-label={
                  showCurrentPassword
                    ? "Hide current password"
                    : "Show current password"
                }
                className="absolute inset-y-0 right-3 text-xs text-blue-400 hover:text-blue-300"
                onClick={() => setShowCurrentPassword((visible) => !visible)}
                disabled={isSaving || success}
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
                disabled={isSaving || success}
                onChange={(event) => setNewPassword(event.target.value)}
                required
                type={showNewPassword ? "text" : "password"}
                value={newPassword}
              />
              <button
                aria-label={
                  showNewPassword ? "Hide new password" : "Show new password"
                }
                className="absolute inset-y-0 right-3 text-xs text-blue-400 hover:text-blue-300"
                onClick={() => setShowNewPassword((visible) => !visible)}
                disabled={isSaving || success}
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
                disabled={isSaving || success}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
                type={showConfirmPassword ? "text" : "password"}
                value={confirmPassword}
              />
              <button
                aria-label={
                  showConfirmPassword
                    ? "Hide password confirmation"
                    : "Show password confirmation"
                }
                className="absolute inset-y-0 right-3 text-xs text-blue-400 hover:text-blue-300"
                onClick={() => setShowConfirmPassword((visible) => !visible)}
                disabled={isSaving || success}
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
