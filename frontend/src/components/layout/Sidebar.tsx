"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuthSession } from "@/lib/AuthSessionContext";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Kontrol paneli" },
  { href: "/raw-materials", label: "Hammaddeler" },
  { href: "/production", label: "Üretim" },
  { href: "/production/lines", label: "Üretim hatları" },
  { href: "/quality", label: "Kalite" },
  { href: "/warehouse", label: "Depo" },
  { href: "/ai", label: "Yardımcı" },
  { href: "/settings/account", label: "Hesabım" },
] as const;

function isActivePath(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(href + "/");
}

export default function Sidebar() {
  const pathname = usePathname();
  const { user } = useAuthSession();

  const canManagePurchases =
    user?.role === "ADMIN" ||
    user?.role === "WAREHOUSE" ||
    user?.role === "RESPONSIBLE_MANAGER";
  const canViewSales =
    user?.role === "ADMIN" ||
    user?.role === "WAREHOUSE" ||
    user?.role === "RESPONSIBLE_MANAGER";
  const navItems = [
    ...NAV_ITEMS.slice(0, 5),
    ...(canManagePurchases
      ? [{ href: "/purchases", label: "Satın alma faturaları" }]
      : []),
    ...(canViewSales ? [{ href: "/sales", label: "Satış ve faturalar" }] : []),
    ...NAV_ITEMS.slice(5),
    ...(user?.role === "ADMIN"
      ? [
          { href: "/settings/factories", label: "Fabrika yönetimi" },
          { href: "/settings/users", label: "Kullanıcı yönetimi" },
          { href: "/settings/audit", label: "Denetim kayıtları" },
        ]
      : []),
  ];

  return (
    <aside className="w-full shrink-0 border-b border-zinc-800 bg-zinc-950 md:h-screen md:w-64 md:border-b-0 md:border-r">
      <div className="px-4 pb-3 pt-4 md:p-6">
        <h1 className="text-3xl font-black text-white">ATLAS</h1>

        <p className="mt-2 text-xs uppercase tracking-[0.3em] text-blue-400">
          Factory OS
        </p>
      </div>

      <nav
        aria-label="Primary navigation"
        className="flex gap-2 overflow-x-auto px-4 pb-3 md:mt-12 md:flex-col md:overflow-visible md:px-6 md:pb-0"
      >
        {navItems.map((item) => {
          const isActive = isActivePath(pathname, item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={
                isActive
                  ? "shrink-0 whitespace-nowrap rounded-xl bg-blue-600 px-4 py-3 text-left text-white md:shrink"
                  : "shrink-0 whitespace-nowrap rounded-xl px-4 py-3 text-left text-zinc-400 hover:bg-zinc-900 md:shrink"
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
