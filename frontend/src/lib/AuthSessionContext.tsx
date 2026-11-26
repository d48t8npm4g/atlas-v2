"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { AuthSession } from "@/lib/authSession";

interface AuthSessionContextValue {
  user: AuthSession | null;
  loading: boolean;
  updateUser: (user: AuthSession) => void;
}

const AuthSessionContext = createContext<AuthSessionContextValue | null>(null);

export function AuthSessionProvider({
  value,
  children,
}: {
  value: AuthSessionContextValue;
  children: ReactNode;
}) {
  return (
    <AuthSessionContext.Provider value={value}>
      {children}
    </AuthSessionContext.Provider>
  );
}

export function useAuthSession(): AuthSessionContextValue {
  const session = useContext(AuthSessionContext);
  if (!session) {
    throw new Error(
      "AuthSessionProvider is missing from the application tree.",
    );
  }
  return session;
}
