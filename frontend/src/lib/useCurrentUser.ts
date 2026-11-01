"use client";

import { useEffect, useState } from "react";
import { API_BASE_URL, apiFetch } from "@/lib/api";

export type UserRole = "ADMIN" | "OPERATOR" | "VIEWER";

interface CurrentUser {
  id: string;
  email: string;
  role: UserRole;
}

export function useCurrentUser() {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let current = true;

    apiFetch(`${API_BASE_URL}/auth/me`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as CurrentUser;
      })
      .then((value) => {
        if (current) setUser(value);
      })
      .catch(() => {
        if (current) setUser(null);
      })
      .finally(() => {
        if (current) setLoading(false);
      });

    return () => {
      current = false;
    };
  }, []);

  return {
    user,
    loading,
    role: user?.role ?? null,
    canWrite: user?.role === "ADMIN" || user?.role === "OPERATOR",
    isAdmin: user?.role === "ADMIN",
  };
}
