"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  API_BASE_URL,
  apiFetch,
  getActiveFactoryId,
  setActiveFactoryId,
} from "@/lib/api";
import { isAuthSession, type AuthSession } from "@/lib/authSession";
import { AuthSessionProvider } from "@/lib/AuthSessionContext";
import LoadingState from "@/components/layout/LoadingState";

type AuthState =
  "checking" | "authenticated" | "redirecting" | "forbidden" | "unavailable";
const SESSION_CHECK_TIMEOUT_MS = 10_000;

export default function ProtectedRoutes({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const router = useRouter();
  const [authState, setAuthState] = useState<AuthState>("checking");
  const [user, setUser] = useState<AuthSession | null>(null);
  const [checkedPath, setCheckedPath] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const isPublicAuthRoute = [
    "/",
    "/forgot-password",
    "/reset-password",
  ].includes(pathname);
  const isAdminOnlyRoute =
    pathname === "/settings/users" ||
    pathname.startsWith("/settings/users/") ||
    pathname === "/settings/audit" ||
    pathname.startsWith("/settings/audit/") ||
    pathname === "/settings/factories" ||
    pathname.startsWith("/settings/factories/");

  useEffect(() => {
    if (isPublicAuthRoute) {
      return;
    }

    let isCurrent = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(
      () => controller.abort(),
      SESSION_CHECK_TIMEOUT_MS,
    );

    apiFetch(`${API_BASE_URL}/auth/me`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!isCurrent) return;

        if (response.status === 403 && getActiveFactoryId()) {
          setActiveFactoryId(null);
          response = await apiFetch(`${API_BASE_URL}/auth/me`, {
            cache: "no-store",
            signal: controller.signal,
          });
          if (!isCurrent) return;
        }

        if (response.ok) {
          const payload: unknown = await response.json();
          if (!isCurrent || controller.signal.aborted) return;
          if (!isAuthSession(payload)) {
            setUser(null);
            setCheckedPath(pathname);
            setAuthState("unavailable");
            return;
          }

          setUser(payload);

          if (payload.mustChangePassword && pathname !== "/settings/account") {
            setAuthState("redirecting");
            router.replace("/settings/account");
            return;
          }

          if (!payload.name?.trim() && pathname !== "/settings/account") {
            setAuthState("redirecting");
            router.replace("/settings/account");
            return;
          }

          if (isAdminOnlyRoute && payload.role !== "ADMIN") {
            setCheckedPath(pathname);
            setAuthState("forbidden");
            return;
          }

          setCheckedPath(pathname);
          setAuthState("authenticated");
          return;
        }

        if (response.status === 401) {
          setUser(null);
          setCheckedPath(pathname);
          setAuthState("redirecting");
          const returnTo = `${window.location.pathname}${window.location.search}`;
          router.replace(`/?returnTo=${encodeURIComponent(returnTo)}`);
          return;
        }

        setUser(null);
        setCheckedPath(pathname);
        setAuthState("unavailable");
      })
      .catch(() => {
        if (isCurrent) {
          setUser(null);
          setCheckedPath(pathname);
          setAuthState("unavailable");
        }
      })
      .finally(() => window.clearTimeout(timeout));

    return () => {
      isCurrent = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [isAdminOnlyRoute, isPublicAuthRoute, pathname, retryKey, router]);

  useEffect(() => {
    const refreshForFactoryChange = () => {
      setRetryKey((key) => key + 1);
    };
    window.addEventListener("atlas:factory-changed", refreshForFactoryChange);
    return () =>
      window.removeEventListener(
        "atlas:factory-changed",
        refreshForFactoryChange,
      );
  }, []);

  const visibleAuthState = isPublicAuthRoute
    ? "authenticated"
    : checkedPath === pathname
      ? authState
      : "checking";

  return (
    <AuthSessionProvider
      value={{
        user: visibleAuthState === "authenticated" ? user : null,
        loading: visibleAuthState === "checking",
        updateUser: setUser,
      }}
    >
      {visibleAuthState === "authenticated" ? (
        children
      ) : visibleAuthState === "forbidden" ? (
        <main className="flex min-h-screen items-center justify-center bg-[#09090B] px-6 text-center text-white">
          <div className="max-w-md">
            <h1 className="text-xl font-semibold">Admin access required</h1>
            <p className="mt-2 text-sm text-zinc-400">
              Your account does not have permission to open this page.
            </p>
            <button
              className="mt-6 rounded-xl bg-blue-600 px-5 py-3 font-medium transition hover:bg-blue-500"
              onClick={() => router.replace("/dashboard")}
              type="button"
            >
              Return to dashboard
            </button>
          </div>
        </main>
      ) : visibleAuthState === "unavailable" ? (
        <main className="flex min-h-screen items-center justify-center bg-[#09090B] px-6 text-center text-white">
          <div className="max-w-md">
            <h1 className="text-xl font-semibold">Session check unavailable</h1>
            <p className="mt-2 text-sm text-zinc-400">
              Atlas could not verify your session. Check that the backend is
              running, then try again.
            </p>
            <button
              className="mt-6 rounded-xl bg-blue-600 px-5 py-3 font-medium transition hover:bg-blue-500"
              onClick={() => setRetryKey((key) => key + 1)}
              type="button"
            >
              Try again
            </button>
          </div>
        </main>
      ) : (
        <LoadingState
          label={
            visibleAuthState === "redirecting"
              ? "Redirecting to sign in…"
              : "Checking session…"
          }
        />
      )}
    </AuthSessionProvider>
  );
}
