"use client";

import {
  Suspense,
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { API_BASE_URL, apiFetch, readApiResponse } from "@/lib/api";
import { useAuthSession } from "@/lib/AuthSessionContext";
import { isUserRole, type UserRole } from "@/lib/authSession";
import { csvCell, downloadCsvFile } from "@/lib/csv";
import { getSingleQueryValue } from "@/lib/urlSearchParams";
import {
  collectAllPages,
  isPaginatedData,
  type PaginatedData,
} from "@/lib/pagination";

type ManagedUser = {
  id: string;
  email: string;
  name: string | null;
  role: UserRole;
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
};

type UserFilters = {
  search: string;
  role: "ALL" | UserRole;
  status: "ALL" | "ACTIVE" | "INACTIVE";
};
type ManagedUsersPage = PaginatedData<ManagedUser> & {
  summary: { activeAdminCount: number };
};

const USER_PAGE_SIZE = 25;
const USER_ROLES: UserRole[] = [
  "ADMIN",
  "RESPONSIBLE_MANAGER",
  "QUALITY",
  "PRODUCTION",
  "WAREHOUSE",
  "OPERATOR",
  "VIEWER",
];
const USER_ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: "Yönetici",
  RESPONSIBLE_MANAGER: "Mesul müdür",
  QUALITY: "Kalite",
  PRODUCTION: "Üretim",
  WAREHOUSE: "Depo",
  OPERATOR: "Operatör (eski birleşik rol)",
  VIEWER: "Salt okunur",
};
const USER_STATUSES = ["ACTIVE", "INACTIVE"] as const;
type UserStatusFilter = "ALL" | (typeof USER_STATUSES)[number];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isManagedUser(value: unknown): value is ManagedUser {
  if (!value || typeof value !== "object") return false;
  const user = value as Partial<ManagedUser>;
  return (
    typeof user.id === "string" &&
    typeof user.email === "string" &&
    (typeof user.name === "string" || user.name === null) &&
    isUserRole(user.role) &&
    typeof user.isActive === "boolean" &&
    typeof user.mustChangePassword === "boolean" &&
    (user.lastLoginAt === null ||
      (typeof user.lastLoginAt === "string" &&
        Number.isFinite(Date.parse(user.lastLoginAt)))) &&
    typeof user.createdAt === "string" &&
    Number.isFinite(Date.parse(user.createdAt))
  );
}

export default function UserManagementPage() {
  return (
    <Suspense
      fallback={
        <div
          aria-busy="true"
          className="flex min-h-[60vh] items-center justify-center text-sm text-zinc-500"
          role="status"
        >
          Loading users…
        </div>
      }
    >
      <UserManagementContent />
    </Suspense>
  );
}

function isManagedUsersPage(value: unknown): value is ManagedUsersPage {
  if (!isRecord(value) || !isPaginatedData(value) || !isRecord(value.summary)) {
    return false;
  }
  const activeAdminCount = value.summary.activeAdminCount;
  if (
    !value.data.every(isManagedUser) ||
    typeof activeAdminCount !== "number" ||
    !Number.isSafeInteger(activeAdminCount) ||
    activeAdminCount < 0
  ) {
    return false;
  }

  return true;
}

async function getUsersPage(
  page: number,
  filters: UserFilters,
  signal: AbortSignal,
): Promise<ManagedUsersPage> {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(USER_PAGE_SIZE),
  });
  const search = filters.search.trim();
  if (search) params.set("search", search);
  if (filters.role !== "ALL") params.set("role", filters.role);
  if (filters.status !== "ALL") params.set("status", filters.status);

  const response = await apiFetch(`${API_BASE_URL}/auth/users?${params}`, {
    cache: "no-store",
    signal,
  });
  return readApiResponse(response, "Load users", isManagedUsersPage);
}

function formatDate(value: string | null): string {
  if (!value) return "Never";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function UserManagementContent() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchParamsKey = searchParams.toString();
  const { user: currentUser } = useAuthSession();
  const currentUserId = currentUser?.id ?? "";
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [usersPage, setUsersPage] = useState(1);
  const [usersHasNextPage, setUsersHasNextPage] = useState(false);
  const [activeAdminCount, setActiveAdminCount] = useState(0);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState("");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [showInitialPassword, setShowInitialPassword] = useState(false);
  const [role, setRole] = useState<UserRole>("OPERATOR");
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const createUserInFlight = useRef(false);
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);
  const userUpdateInFlightRef = useRef(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [resetUserId, setResetUserId] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [confirmResetPassword, setConfirmResetPassword] = useState("");
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [showResetConfirmation, setShowResetConfirmation] = useState(false);
  const [isResettingPassword, setIsResettingPassword] = useState(false);
  const resetPasswordInFlight = useRef(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"ALL" | UserRole>("ALL");
  const [statusFilter, setStatusFilter] = useState<UserStatusFilter>("ALL");
  const [appliedSearchParamsKey, setAppliedSearchParamsKey] = useState<
    string | null
  >(null);
  const filtersReady = appliedSearchParamsKey === searchParamsKey;
  const userRequestVersion = useRef(0);
  const userRequestControllerRef = useRef<AbortController | null>(null);
  const userLoadMoreControllerRef = useRef<AbortController | null>(null);
  const exportControllerRef = useRef<AbortController | null>(null);
  const filteredUsers = users;
  const userFilters: UserFilters = {
    search: userSearch,
    role: roleFilter,
    status: statusFilter,
  };
  const hasUserFilters = Boolean(
    userSearch.trim() || roleFilter !== "ALL" || statusFilter !== "ALL",
  );

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      const query = new URLSearchParams(searchParamsKey);
      const requestedSearch = getSingleQueryValue(query, "search") ?? "";
      const requestedRole = getSingleQueryValue(query, "role");
      const requestedStatus = getSingleQueryValue(query, "status");

      setUserSearch(requestedSearch.length <= 100 ? requestedSearch : "");
      setRoleFilter(
        requestedRole && USER_ROLES.includes(requestedRole as UserRole)
          ? (requestedRole as UserRole)
          : "ALL",
      );
      setStatusFilter(
        requestedStatus &&
          USER_STATUSES.includes(
            requestedStatus as (typeof USER_STATUSES)[number],
          )
          ? (requestedStatus as UserStatusFilter)
          : "ALL",
      );
      setAppliedSearchParamsKey(searchParamsKey);
    }, 0);

    return () => window.clearTimeout(timeout);
  }, [searchParamsKey]);

  useEffect(() => {
    if (!filtersReady) return;
    const query = new URLSearchParams(searchParamsKey);
    const setOptionalParameter = (key: string, value: string) => {
      if (value) query.set(key, value);
      else query.delete(key);
    };

    setOptionalParameter("search", userSearch.trim());
    setOptionalParameter("role", roleFilter === "ALL" ? "" : roleFilter);
    setOptionalParameter("status", statusFilter === "ALL" ? "" : statusFilter);

    const nextSearchParamsKey = query.toString();
    if (nextSearchParamsKey !== searchParamsKey) {
      const nextUrl = `${pathname}${nextSearchParamsKey ? `?${nextSearchParamsKey}` : ""}${window.location.hash}`;
      router.replace(nextUrl, { scroll: false });
    }
  }, [
    filtersReady,
    pathname,
    roleFilter,
    router,
    searchParamsKey,
    statusFilter,
    userSearch,
  ]);

  const loadUsers = useCallback(async () => {
    userRequestControllerRef.current?.abort();
    userLoadMoreControllerRef.current?.abort();
    userLoadMoreControllerRef.current = null;
    exportControllerRef.current?.abort();
    exportControllerRef.current = null;
    const controller = new AbortController();
    userRequestControllerRef.current = controller;
    const requestId = ++userRequestVersion.current;
    setIsLoading(true);
    setError("");
    setLoadMoreError("");
    setIsLoadingMore(false);
    setIsExporting(false);
    try {
      const filters: UserFilters = {
        search: userSearch,
        role: roleFilter,
        status: statusFilter,
      };
      const page = await getUsersPage(1, filters, controller.signal);
      if (requestId !== userRequestVersion.current || controller.signal.aborted)
        return;

      setUsers(page.data);
      setUsersTotal(page.meta.total);
      setUsersPage(page.meta.page);
      setUsersHasNextPage(page.meta.hasNextPage);
      setActiveAdminCount(page.summary.activeAdminCount);
    } catch (loadError) {
      if (requestId !== userRequestVersion.current || controller.signal.aborted)
        return;
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Users could not be loaded.",
      );
    } finally {
      if (requestId === userRequestVersion.current) {
        userRequestControllerRef.current = null;
        setIsLoading(false);
      }
    }
  }, [userSearch, roleFilter, statusFilter]);

  async function loadMoreUsers() {
    if (!usersHasNextPage || isLoadingMore || isLoading) return;
    const controller = new AbortController();
    userLoadMoreControllerRef.current?.abort();
    userLoadMoreControllerRef.current = controller;
    setIsLoadingMore(true);
    setLoadMoreError("");
    try {
      const page = await getUsersPage(
        usersPage + 1,
        userFilters,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const existingIds = new Set(users.map((user) => user.id));
      if (
        page.meta.total !== usersTotal ||
        page.summary.activeAdminCount !== activeAdminCount ||
        page.data.some((user) => existingIds.has(user.id))
      ) {
        void loadUsers();
        return;
      }
      setUsers((current) => [...current, ...page.data]);
      setUsersPage(page.meta.page);
      setUsersHasNextPage(page.meta.hasNextPage);
    } catch (failure) {
      if (controller.signal.aborted) return;
      setLoadMoreError(
        failure instanceof Error
          ? failure.message
          : "More users could not be loaded.",
      );
    } finally {
      if (userLoadMoreControllerRef.current === controller) {
        userLoadMoreControllerRef.current = null;
        setIsLoadingMore(false);
      }
    }
  }

  async function exportFilteredUsers() {
    if (usersTotal === 0 || isExporting || isLoading) return;
    const controller = new AbortController();
    exportControllerRef.current?.abort();
    exportControllerRef.current = controller;
    setIsExporting(true);
    setExportError("");
    try {
      const firstPage = await getUsersPage(1, userFilters, controller.signal);
      const allUsers = await collectAllPages(
        firstPage,
        async (pageNumber, signal) => {
          const page = await getUsersPage(
            pageNumber,
            userFilters,
            signal ?? controller.signal,
          );
          if (
            page.summary.activeAdminCount !== firstPage.summary.activeAdminCount
          ) {
            throw new Error(
              "User totals changed during export. Start the export again.",
            );
          }
          return page;
        },
        undefined,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const rows: unknown[][] = [
        [
          "Name",
          "Email",
          "Role",
          "Status",
          "Must change password",
          "Created at",
          "Last sign in",
        ],
        ...allUsers.map((user) => [
          user.name ?? "",
          user.email,
          user.role,
          user.isActive ? "Active" : "Inactive",
          user.mustChangePassword ? "Yes" : "No",
          new Date(user.createdAt).toISOString(),
          user.lastLoginAt ? new Date(user.lastLoginAt).toISOString() : "",
        ]),
      ];
      const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
      downloadCsvFile(
        `atlas-users-${new Date().toISOString().slice(0, 10)}.csv`,
        csv,
      );
    } catch (failure) {
      if (controller.signal.aborted) return;
      setExportError(
        failure instanceof Error ? failure.message : "User export failed.",
      );
    } finally {
      if (exportControllerRef.current === controller) {
        exportControllerRef.current = null;
        setIsExporting(false);
      }
    }
  }

  useEffect(() => {
    if (!filtersReady) return;
    const timeout = window.setTimeout(
      () => void loadUsers(),
      userSearch.trim() ? 250 : 0,
    );
    return () => {
      window.clearTimeout(timeout);
      userRequestVersion.current += 1;
      userRequestControllerRef.current?.abort();
      userLoadMoreControllerRef.current?.abort();
      exportControllerRef.current?.abort();
    };
  }, [filtersReady, loadUsers, userSearch]);

  async function createUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (createUserInFlight.current) return;
    createUserInFlight.current = true;
    setError("");
    setSuccess("");
    setIsCreating(true);

    try {
      const response = await apiFetch(`${API_BASE_URL}/auth/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          name: name.trim() || undefined,
          password,
          role,
        }),
      });

      const createdUser = await readApiResponse(
        response,
        "Create user",
        isManagedUser,
      );
      setSuccess(`${createdUser.email} was created successfully.`);
      setEmail("");
      setName("");
      setPassword("");
      setShowInitialPassword(false);
      setRole("OPERATOR");
      await loadUsers();
    } catch (createError) {
      setError(
        createError instanceof Error
          ? createError.message
          : "User could not be created.",
      );
    } finally {
      createUserInFlight.current = false;
      setIsCreating(false);
    }
  }

  async function updateUser(
    user: ManagedUser,
    changes: { role?: UserRole; isActive?: boolean },
  ) {
    if (userUpdateInFlightRef.current) return;

    const confirmation =
      changes.role !== undefined
        ? `Change ${user.email}'s role to ${changes.role}?`
        : `Are you sure you want to ${changes.isActive ? "reactivate" : "deactivate"} ${user.email}?${changes.isActive ? "" : " They will be signed out of all sessions."}`;
    if (!window.confirm(confirmation)) return;

    userUpdateInFlightRef.current = true;
    setError("");
    setSuccess("");
    setPendingUserId(user.id);

    try {
      const response = await apiFetch(`${API_BASE_URL}/auth/users/${user.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changes),
      });

      const updatedUser = await readApiResponse(
        response,
        "Update user",
        isManagedUser,
      );
      setSuccess(`${updatedUser.email} was updated.`);
      await loadUsers();
    } catch (updateError) {
      setError(
        updateError instanceof Error
          ? updateError.message
          : "User could not be updated.",
      );
    } finally {
      setPendingUserId(null);
      userUpdateInFlightRef.current = false;
    }
  }

  async function resetUserPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (resetPasswordInFlight.current) return;
    setError("");
    setSuccess("");

    if (resetPassword !== confirmResetPassword) {
      setError("The temporary passwords do not match.");
      return;
    }

    const resetTarget = users.find((user) => user.id === resetUserId);
    if (
      !resetTarget ||
      !window.confirm(
        `Reset the password for ${resetTarget.email}? They will be signed out everywhere and must change the temporary password at their next sign-in.`,
      )
    ) {
      return;
    }

    resetPasswordInFlight.current = true;
    setIsResettingPassword(true);
    try {
      const response = await apiFetch(
        `${API_BASE_URL}/auth/users/${resetUserId}/password`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password: resetPassword }),
        },
      );

      const updatedUser = await readApiResponse(
        response,
        "Reset user password",
        isManagedUser,
      );
      setUsers((current) =>
        current.map((user) =>
          user.id === updatedUser.id ? updatedUser : user,
        ),
      );
      setSuccess(
        `Temporary password set for ${updatedUser.email}. They must change it at sign-in; share it through a private channel.`,
      );
      setResetUserId("");
      setResetPassword("");
      setConfirmResetPassword("");
      setShowResetPassword(false);
      setShowResetConfirmation(false);
    } catch (resetError) {
      setError(
        resetError instanceof Error
          ? resetError.message
          : "Password could not be reset.",
      );
    } finally {
      resetPasswordInFlight.current = false;
      setIsResettingPassword(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm text-zinc-400">
          Create accounts and control which parts of Atlas each person can use.
        </p>
      </div>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-6">
        <h2 className="text-lg font-semibold text-white">Create a user</h2>
        <p className="mt-1 text-sm text-zinc-500">
          Passwords must be 12–128 characters. They are stored as secure hashes.
        </p>

        <form
          className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4"
          onSubmit={createUser}
        >
          <label className="space-y-2 text-sm text-zinc-300">
            <span>Name</span>
            <input
              autoComplete="name"
              className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-white outline-none focus:border-blue-500"
              minLength={2}
              maxLength={100}
              disabled={isCreating}
              onChange={(event) => setName(event.target.value)}
              required
              placeholder="Full name"
              value={name}
            />
          </label>
          <label className="space-y-2 text-sm text-zinc-300">
            <span>Email</span>
            <input
              autoComplete="off"
              className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-white outline-none focus:border-blue-500"
              maxLength={254}
              onChange={(event) => setEmail(event.target.value)}
              disabled={isCreating}
              required
              type="email"
              value={email}
            />
          </label>
          <label className="space-y-2 text-sm text-zinc-300">
            <span>Initial password</span>
            <div className="relative">
              <input
                autoComplete="new-password"
                className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 pr-20 text-white outline-none focus:border-blue-500"
                minLength={12}
                maxLength={128}
                disabled={isCreating}
                onChange={(event) => setPassword(event.target.value)}
                required
                type={showInitialPassword ? "text" : "password"}
                value={password}
              />
              <button
                aria-label={
                  showInitialPassword
                    ? "Hide initial password"
                    : "Show initial password"
                }
                className="absolute inset-y-0 right-3 text-xs text-blue-400 hover:text-blue-300"
                onClick={() => setShowInitialPassword((visible) => !visible)}
                disabled={isCreating}
                type="button"
              >
                {showInitialPassword ? "Hide" : "Show"}
              </button>
            </div>
          </label>
          <label className="space-y-2 text-sm text-zinc-300">
            <span>Role</span>
            <select
              className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-white outline-none focus:border-blue-500"
              disabled={isCreating}
              onChange={(event) => setRole(event.target.value as UserRole)}
              value={role}
            >
              {USER_ROLES.map((userRole) => (
                <option key={userRole} value={userRole}>
                  {USER_ROLE_LABELS[userRole]}
                </option>
              ))}
            </select>
          </label>
          <div className="md:col-span-2 xl:col-span-4">
            <button
              className="rounded-xl bg-blue-600 px-5 py-3 font-medium text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={isCreating}
              type="submit"
            >
              {isCreating ? "Creating…" : "Create user"}
            </button>
          </div>
        </form>
      </section>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-6">
        <h2 className="text-lg font-semibold text-white">
          Reset a user password
        </h2>
        <p className="mt-1 text-sm text-zinc-500">
          Temporary passwords must be 12–128 characters. This signs the user out
          everywhere and requires a new password at their next sign-in. Share
          the temporary password privately.
        </p>
        <form
          className="mt-6 grid gap-4 md:grid-cols-2"
          onSubmit={resetUserPassword}
        >
          <label className="space-y-2 text-sm text-zinc-300">
            <span>User</span>
            <select
              className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-white outline-none focus:border-blue-500"
              disabled={isResettingPassword}
              onChange={(event) => setResetUserId(event.target.value)}
              required
              value={resetUserId}
            >
              <option value="">Select a user</option>
              {users
                .filter((user) => user.id !== currentUserId)
                .map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.name || user.email} ({user.email})
                  </option>
                ))}
            </select>
          </label>
          <span />
          <label className="space-y-2 text-sm text-zinc-300">
            <span>Temporary password</span>
            <div className="relative">
              <input
                autoComplete="new-password"
                className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 pr-20 text-white outline-none focus:border-blue-500"
                minLength={12}
                maxLength={128}
                disabled={isResettingPassword}
                onChange={(event) => setResetPassword(event.target.value)}
                required
                type={showResetPassword ? "text" : "password"}
                value={resetPassword}
              />
              <button
                aria-label={
                  showResetPassword
                    ? "Hide temporary password"
                    : "Show temporary password"
                }
                className="absolute inset-y-0 right-3 text-xs text-blue-400 hover:text-blue-300"
                onClick={() => setShowResetPassword((visible) => !visible)}
                disabled={isResettingPassword}
                type="button"
              >
                {showResetPassword ? "Hide" : "Show"}
              </button>
            </div>
          </label>
          <label className="space-y-2 text-sm text-zinc-300">
            <span>Confirm temporary password</span>
            <div className="relative">
              <input
                autoComplete="new-password"
                className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 pr-20 text-white outline-none focus:border-blue-500"
                minLength={12}
                maxLength={128}
                disabled={isResettingPassword}
                onChange={(event) =>
                  setConfirmResetPassword(event.target.value)
                }
                required
                type={showResetConfirmation ? "text" : "password"}
                value={confirmResetPassword}
              />
              <button
                aria-label={
                  showResetConfirmation
                    ? "Hide password confirmation"
                    : "Show password confirmation"
                }
                className="absolute inset-y-0 right-3 text-xs text-blue-400 hover:text-blue-300"
                onClick={() => setShowResetConfirmation((visible) => !visible)}
                disabled={isResettingPassword}
                type="button"
              >
                {showResetConfirmation ? "Hide" : "Show"}
              </button>
            </div>
          </label>
          <div className="md:col-span-2">
            <button
              className="rounded-xl border border-amber-500/40 px-5 py-3 font-medium text-amber-200 transition hover:bg-amber-500/10 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={isResettingPassword || !resetUserId}
              type="submit"
            >
              {isResettingPassword ? "Resetting…" : "Set temporary password"}
            </button>
          </div>
        </form>
      </section>

      {error && (
        <p
          aria-live="polite"
          className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300"
          role="alert"
        >
          {error}
        </p>
      )}
      {success && (
        <p
          aria-live="polite"
          className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300"
          role="status"
        >
          {success}
        </p>
      )}

      <section className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950">
        <div className="flex flex-col gap-4 border-b border-zinc-800 px-4 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            <h2 className="text-lg font-semibold text-white">Users</h2>
            <p className="mt-1 text-sm text-zinc-500">
              Showing {filteredUsers.length} of {usersTotal} matching accounts
              {isLoading && usersTotal > 0 ? " · Updating…" : ""}
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              {activeAdminCount} active administrator
              {activeAdminCount === 1 ? "" : "s"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 transition hover:border-zinc-500 hover:text-white"
              onClick={() => {
                setIsLoading(true);
                setError("");
                void loadUsers();
              }}
              disabled={isLoading}
              aria-busy={isLoading}
              type="button"
            >
              Refresh
            </button>
            <button
              className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
              disabled={isLoading || isExporting || usersTotal === 0}
              onClick={() => void exportFilteredUsers()}
              type="button"
            >
              {isExporting ? "Exporting…" : `Export ${usersTotal} users`}
            </button>
          </div>
        </div>

        {exportError && (
          <p
            role="alert"
            className="border-b border-zinc-800 px-4 py-2 text-sm text-red-400"
          >
            {exportError}
          </p>
        )}

        <div className="grid gap-3 border-b border-zinc-800 p-4 sm:grid-cols-3">
          <input
            type="search"
            value={userSearch}
            maxLength={100}
            onChange={(event) => setUserSearch(event.target.value)}
            placeholder="Search name or email"
            aria-label="Search users by name or email"
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-sm text-white outline-none placeholder:text-zinc-500 focus:border-blue-500"
          />
          <select
            value={roleFilter}
            onChange={(event) =>
              setRoleFilter(event.target.value as "ALL" | UserRole)
            }
            aria-label="Filter users by role"
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-500"
          >
            <option value="ALL">All roles</option>
            {USER_ROLES.map((userRole) => (
              <option key={userRole} value={userRole}>
                {USER_ROLE_LABELS[userRole]}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(event) =>
              setStatusFilter(
                event.target.value as "ALL" | "ACTIVE" | "INACTIVE",
              )
            }
            aria-label="Filter users by status"
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-500"
          >
            <option value="ALL">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
        </div>

        {isLoading ? (
          <p className="px-6 py-10 text-sm text-zinc-400">Loading users…</p>
        ) : usersTotal === 0 && !hasUserFilters ? (
          <p className="px-6 py-10 text-sm text-zinc-400">
            No additional users yet. The initial admin account is created from
            the backend setup command.
          </p>
        ) : usersTotal === 0 ? (
          <p className="px-6 py-10 text-sm text-zinc-400">
            No users match these filters.
          </p>
        ) : (
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-zinc-900/70 text-xs uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="px-6 py-4 font-medium">User</th>
                  <th className="px-6 py-4 font-medium">Role</th>
                  <th className="px-6 py-4 font-medium">Status</th>
                  <th className="px-6 py-4 font-medium">Last sign in</th>
                  <th className="px-6 py-4 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800">
                {filteredUsers.map((user) => {
                  const isSelf = user.id === currentUserId;
                  const isPending = pendingUserId === user.id;
                  const isLastActiveAdmin =
                    user.role === "ADMIN" &&
                    user.isActive &&
                    activeAdminCount === 1;

                  return (
                    <tr key={user.id} className="text-zinc-300">
                      <td className="px-6 py-4">
                        <p className="font-medium text-white">
                          {user.name || user.email}
                          {isSelf && (
                            <span className="ml-2 text-xs text-blue-400">
                              You
                            </span>
                          )}
                        </p>
                        {user.name && (
                          <p className="mt-1 text-xs text-zinc-500">
                            {user.email}
                          </p>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        <select
                          aria-label={`Role for ${user.email}`}
                          className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-zinc-200 disabled:opacity-50"
                          disabled={
                            pendingUserId !== null ||
                            isSelf ||
                            isLastActiveAdmin
                          }
                          title={
                            isLastActiveAdmin
                              ? "At least one active administrator must remain."
                              : undefined
                          }
                          onChange={(event) =>
                            void updateUser(user, {
                              role: event.target.value as UserRole,
                            })
                          }
                          value={user.role}
                        >
                          {USER_ROLES.map((userRole) => (
                            <option key={userRole} value={userRole}>
                              {USER_ROLE_LABELS[userRole]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-6 py-4">
                        <span
                          className={
                            user.isActive
                              ? "rounded-full bg-emerald-500/10 px-3 py-1 text-xs text-emerald-300"
                              : "rounded-full bg-zinc-800 px-3 py-1 text-xs text-zinc-400"
                          }
                        >
                          {user.isActive ? "Active" : "Inactive"}
                        </span>
                        {isLastActiveAdmin && (
                          <p className="mt-2 max-w-44 text-xs text-amber-300">
                            Keep one active administrator in Atlas.
                          </p>
                        )}
                      </td>
                      <td className="px-6 py-4 text-zinc-400">
                        {formatDate(user.lastLoginAt)}
                      </td>
                      <td className="px-6 py-4 text-right">
                        <button
                          className="rounded-lg border border-zinc-700 px-3 py-2 text-xs text-zinc-300 transition hover:border-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                          disabled={
                            pendingUserId !== null ||
                            isSelf ||
                            isLastActiveAdmin
                          }
                          title={
                            isLastActiveAdmin
                              ? "At least one active administrator must remain."
                              : undefined
                          }
                          onClick={() =>
                            void updateUser(user, {
                              isActive: !user.isActive,
                            })
                          }
                          type="button"
                        >
                          {isPending
                            ? "Updating…"
                            : user.isActive
                              ? "Deactivate"
                              : "Reactivate"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {!isLoading && filteredUsers.length > 0 && (
          <div className="space-y-3 p-4 md:hidden">
            {filteredUsers.map((user) => {
              const isSelf = user.id === currentUserId;
              const isPending = pendingUserId === user.id;
              const isLastActiveAdmin =
                user.role === "ADMIN" &&
                user.isActive &&
                activeAdminCount === 1;

              return (
                <article
                  key={user.id}
                  className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-white">
                        {user.name || user.email}
                        {isSelf && (
                          <span className="ml-2 text-xs text-blue-400">
                            You
                          </span>
                        )}
                      </p>
                      {user.name && (
                        <p className="mt-1 break-all text-xs text-zinc-500">
                          {user.email}
                        </p>
                      )}
                    </div>
                    <span
                      className={
                        user.isActive
                          ? "shrink-0 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-300"
                          : "shrink-0 rounded-full bg-zinc-800 px-2.5 py-1 text-xs text-zinc-400"
                      }
                    >
                      {user.isActive ? "Active" : "Inactive"}
                    </span>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3">
                    <label className="space-y-1.5 text-xs text-zinc-500">
                      <span>Role</span>
                      <select
                        aria-label={`Role for ${user.email}`}
                        className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-sm text-zinc-200 disabled:opacity-50"
                        disabled={
                          pendingUserId !== null || isSelf || isLastActiveAdmin
                        }
                        title={
                          isLastActiveAdmin
                            ? "At least one active administrator must remain."
                            : undefined
                        }
                        onChange={(event) =>
                          void updateUser(user, {
                            role: event.target.value as UserRole,
                          })
                        }
                        value={user.role}
                      >
                        {USER_ROLES.map((userRole) => (
                          <option key={userRole} value={userRole}>
                            {USER_ROLE_LABELS[userRole]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="space-y-1.5 text-xs text-zinc-500">
                      <span className="block">Last sign in</span>
                      <p className="pt-2 text-sm text-zinc-300">
                        {formatDate(user.lastLoginAt)}
                      </p>
                    </div>
                  </div>

                  {isLastActiveAdmin && (
                    <p className="mt-3 text-xs text-amber-300">
                      Keep one active administrator in Atlas.
                    </p>
                  )}

                  <button
                    className="mt-4 w-full rounded-lg border border-zinc-700 px-3 py-2.5 text-sm text-zinc-300 transition hover:border-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                    disabled={
                      pendingUserId !== null || isSelf || isLastActiveAdmin
                    }
                    title={
                      isLastActiveAdmin
                        ? "At least one active administrator must remain."
                        : undefined
                    }
                    onClick={() =>
                      void updateUser(user, { isActive: !user.isActive })
                    }
                    type="button"
                  >
                    {isPending
                      ? "Updating…"
                      : user.isActive
                        ? "Deactivate account"
                        : "Reactivate account"}
                  </button>
                </article>
              );
            })}
          </div>
        )}

        {!isLoading && usersHasNextPage && (
          <div className="flex flex-col items-center gap-3 border-t border-zinc-800 p-5">
            {loadMoreError && (
              <p role="alert" className="text-sm text-red-400">
                {loadMoreError}
              </p>
            )}
            <button
              type="button"
              onClick={() => void loadMoreUsers()}
              disabled={isLoadingMore}
              className="rounded-lg border border-zinc-700 px-4 py-2.5 text-sm text-zinc-200 transition hover:border-blue-400 hover:text-blue-300 disabled:cursor-wait disabled:opacity-60"
            >
              {isLoadingMore
                ? "Loading…"
                : `Load more users (${Math.max(usersTotal - users.length, 0)} remaining)`}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
