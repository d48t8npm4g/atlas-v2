"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { API_BASE_URL, apiFetch } from "@/lib/api";

type AuthState = "checking" | "authenticated" | "redirecting" | "unavailable";

export default function ProtectedRoutes({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const router = useRouter();
  const [authState, setAuthState] = useState<AuthState>("checking");
  const [checkedPath, setCheckedPath] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const isPublicAuthRoute = ["/", "/forgot-password", "/reset-password"].includes(
    pathname,
  );

  useEffect(() => {
    if (isPublicAuthRoute) {
      return;
    }

    let isCurrent = true;

    apiFetch(`${API_BASE_URL}/auth/me`, { cache: "no-store" })
      .then(async (response) => {
        if (!isCurrent) return;
        setCheckedPath(pathname);

        if (response.ok) {
          const user = (await response.json()) as {
            mustChangePassword?: boolean;
          };

          if (user.mustChangePassword && pathname !== "/settings/account") {
            setAuthState("redirecting");
            router.replace("/settings/account");
            return;
          }

          setAuthState("authenticated");
          return;
        }

        if (response.status === 401) {
          setAuthState("redirecting");
          const returnTo = `${window.location.pathname}${window.location.search}`;
          router.replace(`/?returnTo=${encodeURIComponent(returnTo)}`);
          return;
        }

        setAuthState("unavailable");
      })
      .catch(() => {
        if (isCurrent) {
          setCheckedPath(pathname);
          setAuthState("unavailable");
        }
      });

    return () => {
      isCurrent = false;
    };
  }, [isPublicAuthRoute, pathname, retryKey, router]);

  const visibleAuthState =
    isPublicAuthRoute
      ? "authenticated"
      : checkedPath === pathname
        ? authState
        : "checking";

  if (visibleAuthState === "authenticated") {
    return children;
  }

  if (visibleAuthState === "unavailable") {
    return (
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
    );
  }

  return (
    <main
      aria-live="polite"
      className="flex min-h-screen items-center justify-center bg-[#09090B] text-sm text-zinc-400"
      role="status"
    >
      {visibleAuthState === "redirecting"
        ? "Redirecting to sign in…"
        : "Checking session…"}
    </main>
  );
}
