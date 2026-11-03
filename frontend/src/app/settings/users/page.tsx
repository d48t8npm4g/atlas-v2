"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { API_BASE_URL, apiFetch } from "@/lib/api";

type UserRole = "ADMIN" | "OPERATOR" | "VIEWER";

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

type ApiError = { message?: string | string[] };

function getErrorMessage(payload: ApiError, fallback: string): string {
  if (Array.isArray(payload.message)) return payload.message.join(" ");
  return payload.message ?? fallback;
}

async function readError(
  response: Response,
  fallback: string,
): Promise<string> {
  const payload = (await response.json().catch(() => ({}))) as ApiError;
  return getErrorMessage(payload, fallback);
}

function formatDate(value: string | null): string {
  if (!value) return "Never";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export default function UserManagementPage() {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [currentUserId, setCurrentUserId] = useState("");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [showInitialPassword, setShowInitialPassword] = useState(false);
  const [role, setRole] = useState<UserRole>("OPERATOR");
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [resetUserId, setResetUserId] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [confirmResetPassword, setConfirmResetPassword] = useState("");
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [showResetConfirmation, setShowResetConfirmation] = useState(false);
  const [isResettingPassword, setIsResettingPassword] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"ALL" | UserRole>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");

  const filteredUsers = useMemo(() => {
    const query = userSearch.trim().toLowerCase();
    return users.filter((user) => {
      const matchesQuery = !query || [user.name ?? "", user.email]
        .some((value) => value.toLowerCase().includes(query));
      const matchesRole = roleFilter === "ALL" || user.role === roleFilter;
      const matchesStatus = statusFilter === "ALL" ||
        user.isActive === (statusFilter === "ACTIVE");
      return matchesQuery && matchesRole && matchesStatus;
    });
  }, [users, userSearch, roleFilter, statusFilter]);
  const activeAdminCount = useMemo(
    () => users.filter((user) => user.role === "ADMIN" && user.isActive).length,
    [users],
  );

  const loadUsers = useCallback(async () => {
    try {
      const [sessionResponse, usersResponse] = await Promise.all([
        apiFetch(`${API_BASE_URL}/auth/me`, { cache: "no-store" }),
        apiFetch(`${API_BASE_URL}/auth/users`, { cache: "no-store" }),
      ]);

      if (!sessionResponse.ok) {
        throw new Error("Your session could not be verified. Sign in again.");
      }

      const session = (await sessionResponse.json()) as { id: string };
      setCurrentUserId(session.id);

      if (!usersResponse.ok) {
        throw new Error(
          await readError(usersResponse, "Users could not be loaded."),
        );
      }

      setUsers((await usersResponse.json()) as ManagedUser[]);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Users could not be loaded.",
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  function exportFilteredUsers() {
    setIsExporting(true);
    setExportError("");
    try {
      const csvCell = (value: unknown) => {
        let text = value == null ? "" : String(value);
        if (typeof value !== "number" && /^\s*[=+@\-]/.test(text)) text = `'${text}`;
        return `"${text.replace(/"/g, '""')}"`;
      };
      const rows: unknown[][] = [
        ["Name", "Email", "Role", "Status", "Must change password", "Created at", "Last sign in"],
        ...filteredUsers.map((user) => [
          user.name ?? "",
          user.email,
          user.role,
          user.isActive ? "Active" : "Inactive",
          user.mustChangePassword ? "Yes" : "No",
          new Date(user.createdAt).toISOString(),
          user.lastLoginAt ? new Date(user.lastLoginAt).toISOString() : "",
        ]),
      ];
      const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
      const objectUrl = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `atlas-users-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (failure) {
      setExportError(failure instanceof Error ? failure.message : "User export failed.");
    } finally {
      setIsExporting(false);
    }
  }

  useEffect(() => {
    // Results update this page only after the asynchronous API requests resolve.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadUsers();
  }, [loadUsers]);

  async function createUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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

      if (!response.ok) {
        throw new Error(
          await readError(response, "User could not be created."),
        );
      }

      const createdUser = (await response.json()) as ManagedUser;
      setUsers((current) => [...current, createdUser]);
      setSuccess(`${createdUser.email} was created successfully.`);
      setEmail("");
      setName("");
      setPassword("");
      setRole("OPERATOR");
    } catch (createError) {
      setError(
        createError instanceof Error
          ? createError.message
          : "User could not be created.",
      );
    } finally {
      setIsCreating(false);
    }
  }

  async function updateUser(
    user: ManagedUser,
    changes: { role?: UserRole; isActive?: boolean },
  ) {
    const confirmation = changes.role !== undefined
      ? `Change ${user.email}'s role to ${changes.role}?`
      : `Are you sure you want to ${changes.isActive ? "reactivate" : "deactivate"} ${user.email}?${changes.isActive ? "" : " They will be signed out of all sessions."}`;
    if (!window.confirm(confirmation)) return;

    setError("");
    setSuccess("");
    setPendingUserId(user.id);

    try {
      const response = await apiFetch(`${API_BASE_URL}/auth/users/${user.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changes),
      });

      if (!response.ok) {
        throw new Error(
          await readError(response, "User could not be updated."),
        );
      }

      const updatedUser = (await response.json()) as ManagedUser;
      setUsers((current) =>
        current.map((item) =>
          item.id === updatedUser.id ? updatedUser : item,
        ),
      );
      setSuccess(`${updatedUser.email} was updated.`);
    } catch (updateError) {
      setError(
        updateError instanceof Error
          ? updateError.message
          : "User could not be updated.",
      );
    } finally {
      setPendingUserId(null);
    }
  }

  async function resetUserPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");

    if (resetPassword !== confirmResetPassword) {
      setError("The temporary passwords do not match.");
      return;
    }

    const resetTarget = users.find((user) => user.id === resetUserId);
    if (!resetTarget || !window.confirm(
      `Reset the password for ${resetTarget.email}? They will be signed out everywhere and must change the temporary password at their next sign-in.`,
    )) {
      return;
    }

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

      if (!response.ok) {
        throw new Error(
          await readError(response, "Password could not be reset."),
        );
      }

      const updatedUser = (await response.json()) as ManagedUser;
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
    } catch (resetError) {
      setError(
        resetError instanceof Error
          ? resetError.message
          : "Password could not be reset.",
      );
    } finally {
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
          Passwords must be 12–128 characters. They are stored as secure
          hashes.
        </p>

        <form
          className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4"
          onSubmit={createUser}
        >
          <label className="space-y-2 text-sm text-zinc-300">
            <span>Name</span>
            <input
              className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-white outline-none focus:border-blue-500"
              maxLength={100}
              onChange={(event) => setName(event.target.value)}
              placeholder="Optional"
              value={name}
            />
          </label>
          <label className="space-y-2 text-sm text-zinc-300">
            <span>Email</span>
            <input
              autoComplete="off"
              className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-white outline-none focus:border-blue-500"
              onChange={(event) => setEmail(event.target.value)}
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
                onChange={(event) => setPassword(event.target.value)}
                required
                type={showInitialPassword ? "text" : "password"}
                value={password}
              />
              <button
                aria-label={showInitialPassword ? "Hide initial password" : "Show initial password"}
                className="absolute inset-y-0 right-3 text-xs text-blue-400 hover:text-blue-300"
                onClick={() => setShowInitialPassword((visible) => !visible)}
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
              onChange={(event) => setRole(event.target.value as UserRole)}
              value={role}
            >
              <option value="OPERATOR">Operator</option>
              <option value="VIEWER">Viewer</option>
              <option value="ADMIN">Admin</option>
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
          Temporary passwords must be 12–128 characters. This signs the user
          out everywhere and requires a new password at their next sign-in.
          Share the temporary password privately.
        </p>
        <form
          className="mt-6 grid gap-4 md:grid-cols-2"
          onSubmit={resetUserPassword}
        >
          <label className="space-y-2 text-sm text-zinc-300">
            <span>User</span>
            <select
              className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-white outline-none focus:border-blue-500"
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
                onChange={(event) => setResetPassword(event.target.value)}
                required
                type={showResetPassword ? "text" : "password"}
                value={resetPassword}
              />
              <button
                aria-label={showResetPassword ? "Hide temporary password" : "Show temporary password"}
                className="absolute inset-y-0 right-3 text-xs text-blue-400 hover:text-blue-300"
                onClick={() => setShowResetPassword((visible) => !visible)}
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
                onChange={(event) => setConfirmResetPassword(event.target.value)}
                required
                type={showResetConfirmation ? "text" : "password"}
                value={confirmResetPassword}
              />
              <button
                aria-label={showResetConfirmation ? "Hide password confirmation" : "Show password confirmation"}
                className="absolute inset-y-0 right-3 text-xs text-blue-400 hover:text-blue-300"
                onClick={() => setShowResetConfirmation((visible) => !visible)}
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
              Showing {filteredUsers.length} of {users.length} accounts
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              {activeAdminCount} active administrator{activeAdminCount === 1 ? "" : "s"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 transition hover:border-zinc-500 hover:text-white"
              onClick={() => { setIsLoading(true); setError(""); void loadUsers(); }}
              type="button"
            >
              Refresh
            </button>
            <button
              className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
              disabled={isLoading || isExporting || filteredUsers.length === 0}
              onClick={exportFilteredUsers}
              type="button"
            >
              {isExporting ? "Exporting…" : `Export ${filteredUsers.length} users`}
            </button>
          </div>
        </div>

        {exportError && <p role="alert" className="border-b border-zinc-800 px-4 py-2 text-sm text-red-400">{exportError}</p>}

        <div className="grid gap-3 border-b border-zinc-800 p-4 sm:grid-cols-3">
          <input
            type="search"
            value={userSearch}
            onChange={(event) => setUserSearch(event.target.value)}
            placeholder="Search name or email"
            aria-label="Search users by name or email"
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-sm text-white outline-none placeholder:text-zinc-500 focus:border-blue-500"
          />
          <select
            value={roleFilter}
            onChange={(event) => setRoleFilter(event.target.value as "ALL" | UserRole)}
            aria-label="Filter users by role"
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-500"
          >
            <option value="ALL">All roles</option>
            <option value="ADMIN">Admin</option>
            <option value="OPERATOR">Operator</option>
            <option value="VIEWER">Viewer</option>
          </select>
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as "ALL" | "ACTIVE" | "INACTIVE")}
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
        ) : users.length === 0 ? (
          <p className="px-6 py-10 text-sm text-zinc-400">
            No additional users yet. The initial admin account is created from
            the backend setup command.
          </p>
        ) : filteredUsers.length === 0 ? (
          <p className="px-6 py-10 text-sm text-zinc-400">No users match these filters.</p>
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
                    user.role === "ADMIN" && user.isActive && activeAdminCount === 1;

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
                          disabled={isPending || isSelf || isLastActiveAdmin}
                          title={isLastActiveAdmin ? "At least one active administrator must remain." : undefined}
                          onChange={(event) =>
                            void updateUser(user, {
                              role: event.target.value as UserRole,
                            })
                          }
                          value={user.role}
                        >
                          <option value="ADMIN">Admin</option>
                          <option value="OPERATOR">Operator</option>
                          <option value="VIEWER">Viewer</option>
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
                          disabled={isPending || isSelf || isLastActiveAdmin}
                          title={isLastActiveAdmin ? "At least one active administrator must remain." : undefined}
                          onClick={() =>
                            void updateUser(user, {
                              isActive: !user.isActive,
                            })
                          }
                          type="button"
                        >
                          {user.isActive ? "Deactivate" : "Reactivate"}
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
                user.role === "ADMIN" && user.isActive && activeAdminCount === 1;

              return (
                <article
                  key={user.id}
                  className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-white">
                        {user.name || user.email}
                        {isSelf && <span className="ml-2 text-xs text-blue-400">You</span>}
                      </p>
                      {user.name && (
                        <p className="mt-1 break-all text-xs text-zinc-500">{user.email}</p>
                      )}
                    </div>
                    <span className={user.isActive
                      ? "shrink-0 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-300"
                      : "shrink-0 rounded-full bg-zinc-800 px-2.5 py-1 text-xs text-zinc-400"}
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
                        disabled={isPending || isSelf || isLastActiveAdmin}
                        title={isLastActiveAdmin ? "At least one active administrator must remain." : undefined}
                        onChange={(event) =>
                          void updateUser(user, { role: event.target.value as UserRole })
                        }
                        value={user.role}
                      >
                        <option value="ADMIN">Admin</option>
                        <option value="OPERATOR">Operator</option>
                        <option value="VIEWER">Viewer</option>
                      </select>
                    </label>
                    <div className="space-y-1.5 text-xs text-zinc-500">
                      <span className="block">Last sign in</span>
                      <p className="pt-2 text-sm text-zinc-300">{formatDate(user.lastLoginAt)}</p>
                    </div>
                  </div>

                  {isLastActiveAdmin && (
                    <p className="mt-3 text-xs text-amber-300">
                      Keep one active administrator in Atlas.
                    </p>
                  )}

                  <button
                    className="mt-4 w-full rounded-lg border border-zinc-700 px-3 py-2.5 text-sm text-zinc-300 transition hover:border-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                    disabled={isPending || isSelf || isLastActiveAdmin}
                    title={isLastActiveAdmin ? "At least one active administrator must remain." : undefined}
                    onClick={() => void updateUser(user, { isActive: !user.isActive })}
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
      </section>
    </div>
  );
}
