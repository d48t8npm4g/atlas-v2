"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { API_BASE_URL, apiFetch } from "@/lib/api";

type UserRole = "ADMIN" | "OPERATOR" | "VIEWER";

const NAV_ITEMS = [
  { href: "/dashboard", label: "📊 Dashboard" },
  { href: "/raw-materials", label: "📦 Raw Materials" },
  { href: "/production", label: "🏭 Production" },
  { href: "/quality", label: "🧪 Quality" },
  { href: "/warehouse", label: "📋 Warehouse" },
  { href: "/ai", label: "🤖 AI Assistant" },
  { href: "/settings/account", label: "👤 My Account" },
] as const;

function isActivePath(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(href + "/");
}

export default function Sidebar() {
  const pathname = usePathname();
  const [role, setRole] = useState<UserRole | null>(null);

  useEffect(() => {
    let isCurrent = true;

    apiFetch(`${API_BASE_URL}/auth/me`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as { role: UserRole };
      })
      .then((user) => {
        if (isCurrent && user) setRole(user.role);
      })
      .catch(() => undefined);

    return () => {
      isCurrent = false;
    };
  }, []);

  const navItems =
    role === "ADMIN"
      ? [
          ...NAV_ITEMS,
          { href: "/settings/users", label: "👥 User Management" },
          { href: "/settings/audit", label: "🧾 Audit Log" },
        ]
      : NAV_ITEMS;

  return (
    <aside className="h-screen w-64 border-r border-zinc-800 bg-zinc-950 p-6">
      <div>
        <h1 className="text-3xl font-black text-white">
          ATLAS
        </h1>

        <p className="mt-2 text-xs uppercase tracking-[0.3em] text-blue-400">
          Factory OS
        </p>
      </div>

      <nav className="mt-12 flex flex-col gap-2">
        {navItems.map((item) => {
          const isActive = isActivePath(pathname, item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              className={
                isActive
                  ? "rounded-xl bg-blue-600 px-4 py-3 text-left text-white"
                  : "rounded-xl px-4 py-3 text-left text-zinc-400 hover:bg-zinc-900"
              }
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
