"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { API_BASE_URL, apiFetch } from "@/lib/api";
import GlobalSearch from "@/components/layout/GlobalSearch";

type CurrentUser = {
  email: string;
  name: string | null;
};

function titleFromPath(pathname: string) {
  if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) {
    return "Dashboard";
  }

  if (
    pathname === "/raw-materials" ||
    pathname.startsWith("/raw-materials/")
  ) {
    return "Raw Materials";
  }

  if (pathname === "/production" || pathname.startsWith("/production/")) {
    return "Production";
  }

  if (pathname === "/warehouse" || pathname.startsWith("/warehouse/")) {
    return "Warehouse";
  }

  if (pathname === "/quality" || pathname.startsWith("/quality/")) {
    return "Quality";
  }

  if (pathname === "/ai" || pathname.startsWith("/ai/")) {
    return "AI Assistant";
  }

  if (pathname === "/settings/users" || pathname.startsWith("/settings/users/")) {
    return "User Management";
  }

  if (pathname === "/settings/account" || pathname.startsWith("/settings/account/")) {
    return "My Account";
  }

  if (pathname === "/settings/audit" || pathname.startsWith("/settings/audit/")) {
    return "Audit Log";
  }

  if (pathname === "/settings" || pathname.startsWith("/settings/")) {
    return "Settings";
  }

  return "Atlas";
}

export default function Topbar() {
  const pathname = usePathname();
  const router = useRouter();
  const title = titleFromPath(pathname);
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  useEffect(() => {
    let isCurrent = true;

    apiFetch(`${API_BASE_URL}/auth/me`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as CurrentUser;
      })
      .then((currentUser) => {
        if (isCurrent && currentUser) setUser(currentUser);
      })
      .catch(() => undefined);

    return () => {
      isCurrent = false;
    };
  }, []);

  async function handleLogout() {
    setIsLoggingOut(true);

    try {
      await apiFetch(`${API_BASE_URL}/auth/logout`, { method: "POST" });
    } catch {
      // Continue to the sign-in screen even if the API is unavailable.
    } finally {
      router.replace("/");
      router.refresh();
    }
  }

  const displayName = user?.name?.trim() || user?.email || "Atlas operator";
  const avatarInitial = displayName.charAt(0).toUpperCase();

  return (
    <header className="flex h-20 items-center justify-between border-b border-zinc-800 bg-zinc-950 px-8">
      <div>
        <h2 className="text-2xl font-bold text-white">{title}</h2>

        <p className="text-sm text-zinc-400">
          Welcome back, {user?.name?.trim() || user?.email || "to Atlas"} 👋
        </p>
      </div>

      <div className="flex items-center gap-4">
        <GlobalSearch />
        {user && (
          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium text-white">{displayName}</p>
              <p className="text-xs text-zinc-500">{user.email}</p>
            </div>
            <div
              aria-hidden="true"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-blue-600 font-bold text-white"
            >
              {avatarInitial}
            </div>
            <button
              className="rounded-xl border border-zinc-700 px-3 py-2 text-sm text-zinc-300 transition hover:border-zinc-500 hover:text-white disabled:opacity-50"
              disabled={isLoggingOut}
              onClick={handleLogout}
              type="button"
            >
              {isLoggingOut ? "Signing out…" : "Sign out"}
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
