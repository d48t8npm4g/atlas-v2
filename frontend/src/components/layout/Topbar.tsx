"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  API_BASE_URL,
  apiFetch,
  getActiveFactoryId,
  setActiveFactoryId,
} from "@/lib/api";
import { useAuthSession } from "@/lib/AuthSessionContext";
import { isAuthSession, isUserRole } from "@/lib/authSession";
import GlobalSearch from "@/components/layout/GlobalSearch";

type FactoryOption = {
  id: string;
  code: string;
  name: string;
  isDefault: boolean;
  role: string;
};

function isFactoryOptions(value: unknown): value is FactoryOption[] {
  return (
    Array.isArray(value) &&
    value.every((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        return false;
      }
      const factory = item as Record<string, unknown>;
      return (
        typeof factory.id === "string" &&
        typeof factory.code === "string" &&
        typeof factory.name === "string" &&
        typeof factory.isDefault === "boolean" &&
        isUserRole(factory.role)
      );
    })
  );
}

function titleFromPath(pathname: string) {
  if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) {
    return "Dashboard";
  }

  if (pathname === "/raw-materials" || pathname.startsWith("/raw-materials/")) {
    return "Raw Materials";
  }

  if (pathname === "/production" || pathname.startsWith("/production/")) {
    return "Production";
  }

  if (pathname === "/warehouse" || pathname.startsWith("/warehouse/")) {
    return "Warehouse";
  }

  if (pathname === "/purchases" || pathname.startsWith("/purchases/")) {
    return "Satın Alma Faturaları";
  }

  if (pathname === "/quality" || pathname.startsWith("/quality/")) {
    return "Quality";
  }

  if (pathname === "/ai" || pathname.startsWith("/ai/")) {
    return "AI Assistant";
  }

  if (
    pathname === "/settings/users" ||
    pathname.startsWith("/settings/users/")
  ) {
    return "User Management";
  }

  if (
    pathname === "/settings/account" ||
    pathname.startsWith("/settings/account/")
  ) {
    return "My Account";
  }

  if (
    pathname === "/settings/audit" ||
    pathname.startsWith("/settings/audit/")
  ) {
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
  const { user, updateUser } = useAuthSession();
  const userId = user?.id;
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [factories, setFactories] = useState<FactoryOption[]>([]);
  const [factoryReloadKey, setFactoryReloadKey] = useState(0);
  const [activeFactoryId, setActiveFactoryIdState] = useState("");
  const [isSwitchingFactory, setIsSwitchingFactory] = useState(false);
  const [factoryError, setFactoryError] = useState("");

  useEffect(() => {
    if (!userId) return;
    let isCurrent = true;
    const controller = new AbortController();

    apiFetch(`${API_BASE_URL}/factories`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Fabrika listesi yüklenemedi.");
        const payload: unknown = await response.json();
        if (!isFactoryOptions(payload)) {
          throw new Error("Fabrika yanıtı doğrulanamadı.");
        }
        if (!isCurrent) return;
        setFactories(payload);
        const storedId = getActiveFactoryId();
        const selected = payload.find((factory) => factory.id === storedId)
          ?? payload.find((factory) => factory.isDefault)
          ?? payload[0];
        if (selected) {
          setActiveFactoryId(selected.id);
          setActiveFactoryIdState(selected.id);
        }
      })
      .catch(() => {
        if (isCurrent) setFactoryError("Fabrika bilgileri alınamadı.");
      });

    return () => {
      isCurrent = false;
      controller.abort();
    };
  }, [userId, factoryReloadKey]);

  useEffect(() => {
    const refreshFactoryOptions = () => {
      setActiveFactoryIdState(getActiveFactoryId() ?? "");
      setFactoryReloadKey((key) => key + 1);
    };
    window.addEventListener("atlas:factory-changed", refreshFactoryOptions);
    return () =>
      window.removeEventListener("atlas:factory-changed", refreshFactoryOptions);
  }, []);

  async function handleFactoryChange(nextFactoryId: string) {
    if (!nextFactoryId || nextFactoryId === activeFactoryId) return;
    const previousFactoryId = activeFactoryId || getActiveFactoryId();
    setFactoryError("");
    setIsSwitchingFactory(true);
    setActiveFactoryId(nextFactoryId);

    try {
      const response = await apiFetch(`${API_BASE_URL}/auth/me`, {
        cache: "no-store",
      });
      if (!response.ok) throw new Error("Bu fabrikaya geçiş doğrulanamadı.");
      const payload: unknown = await response.json();
      if (!isAuthSession(payload)) {
        throw new Error("Oturum yanıtı doğrulanamadı.");
      }

      setActiveFactoryIdState(nextFactoryId);
      updateUser(payload);
      window.dispatchEvent(new Event("atlas:factory-changed"));
      router.refresh();
    } catch {
      setActiveFactoryId(previousFactoryId ?? null);
      setActiveFactoryIdState(previousFactoryId ?? "");
      setFactoryError("Fabrika değiştirilemedi. Mevcut erişimin korunuyor.");
    } finally {
      setIsSwitchingFactory(false);
    }
  }

  async function handleLogout() {
    setIsLoggingOut(true);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 5_000);

    try {
      await apiFetch(`${API_BASE_URL}/auth/logout`, {
        method: "POST",
        signal: controller.signal,
      });
    } catch {
      // Continue to the sign-in screen even if the API is unavailable.
    } finally {
      window.clearTimeout(timeout);
      router.replace("/");
      router.refresh();
    }
  }

  const displayName = user?.name?.trim() || user?.email || "Atlas operator";
  const avatarInitial = displayName.charAt(0).toUpperCase();

  return (
    <header className="flex min-h-20 shrink-0 flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-950 px-4 py-3 sm:h-20 sm:flex-nowrap sm:px-8 sm:py-0">
      <div className="min-w-0">
        <h2 className="truncate text-xl font-bold text-white sm:text-2xl">
          {title}
        </h2>

        <p className="truncate text-xs text-zinc-400 sm:text-sm">
          Hoş geldin, {user?.name?.trim() || user?.email || "Atlas kullanıcısı"}
        </p>
      </div>

      <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:gap-4">
        <GlobalSearch />
        {user && factories.length > 0 && (
          <div className="min-w-0">
            <label className="sr-only" htmlFor="active-factory">
              Aktif fabrika
            </label>
            <select
              id="active-factory"
              aria-label="Aktif fabrika"
              className="max-w-44 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-60"
              disabled={isSwitchingFactory || factories.length < 2}
              onChange={(event) => void handleFactoryChange(event.target.value)}
              value={activeFactoryId}
            >
              {factories.map((factory) => (
                <option key={factory.id} value={factory.id}>
                  {factory.name}
                </option>
              ))}
            </select>
            {factoryError && (
              <p aria-live="polite" className="mt-1 text-xs text-rose-300">
                {factoryError}
              </p>
            )}
          </div>
        )}
        {user && (
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium text-white">{displayName}</p>
              <p className="text-xs text-zinc-500">{user.email}</p>
            </div>
            <div
              aria-hidden="true"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-600 text-sm font-bold text-white sm:h-11 sm:w-11 sm:text-base"
            >
              {avatarInitial}
            </div>
            <button
              className="whitespace-nowrap rounded-xl border border-zinc-700 px-2 py-2 text-xs text-zinc-300 transition hover:border-zinc-500 hover:text-white disabled:opacity-50 sm:px-3 sm:text-sm"
              disabled={isLoggingOut}
              onClick={handleLogout}
              type="button"
            >
              {isLoggingOut ? "Çıkış yapılıyor…" : "Çıkış yap"}
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
