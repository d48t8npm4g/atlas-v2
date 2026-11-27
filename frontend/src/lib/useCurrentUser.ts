"use client";

import { useAuthSession } from "@/lib/AuthSessionContext";

export function useCurrentUser() {
  const { user, loading } = useAuthSession();
  const role = user?.role ?? null;
  const isAdmin = role === "ADMIN";
  const isLegacyOperator = role === "OPERATOR";

  return {
    user,
    loading,
    role,
    isAdmin,
    canManageRawMaterials: isAdmin || isLegacyOperator || role === "WAREHOUSE",
    canManageCoa:
      isAdmin || isLegacyOperator || role === "QUALITY" || role === "WAREHOUSE",
    canManageQuality: isAdmin || isLegacyOperator || role === "QUALITY",
    canApproveQuality:
      isAdmin || role === "RESPONSIBLE_MANAGER" || role === "QUALITY",
    canManageProduction: isAdmin || isLegacyOperator || role === "PRODUCTION",
    canManageCosts: isAdmin || role === "RESPONSIBLE_MANAGER",
    canManageStock: isAdmin || isLegacyOperator || role === "WAREHOUSE",
  };
}
