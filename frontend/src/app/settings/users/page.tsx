"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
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
  const [role, setRole] = useState<UserRole>("OPERATOR");
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [resetUserId, setResetUserId] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [confirmResetPassword, setConfirmResetPassword] = useState("");
  const [isResettingPassword, setIsResettingPassword] = useState(false);

  const loadUsers = useCallback(async () => {
    setIsLoading(true);
    setError("");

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

  useEffect(() => {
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
          Passwords must be at least 12 characters. They are stored as secure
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
            <input
              autoComplete="new-password"
              className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-white outline-none focus:border-blue-500"
              minLength={12}
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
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
          This signs the user out everywhere and requires a new password at
          their next sign-in. Share the temporary password privately.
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
            <input
              autoComplete="new-password"
              className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-white outline-none focus:border-blue-500"
              minLength={12}
              maxLength={128}
              onChange={(event) => setResetPassword(event.target.value)}
              required
              type="password"
              value={resetPassword}
            />
          </label>
          <label className="space-y-2 text-sm text-zinc-300">
            <span>Confirm temporary password</span>
            <input
              autoComplete="new-password"
              className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-white outline-none focus:border-blue-500"
              minLength={12}
              maxLength={128}
              onChange={(event) => setConfirmResetPassword(event.target.value)}
              required
              type="password"
              value={confirmResetPassword}
            />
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
        <div className="flex items-center justify-between border-b border-zinc-800 px-6 py-5">
          <div>
            <h2 className="text-lg font-semibold text-white">Users</h2>
            <p className="mt-1 text-sm text-zinc-500">
              {users.length} {users.length === 1 ? "account" : "accounts"}
            </p>
          </div>
          <button
            className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 transition hover:border-zinc-500 hover:text-white"
            onClick={() => void loadUsers()}
            type="button"
          >
            Refresh
          </button>
        </div>

        {isLoading ? (
          <p className="px-6 py-10 text-sm text-zinc-400">Loading users…</p>
        ) : users.length === 0 ? (
          <p className="px-6 py-10 text-sm text-zinc-400">
            No additional users yet. The initial admin account is created from
            the backend setup command.
          </p>
        ) : (
          <div className="overflow-x-auto">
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
                {users.map((user) => {
                  const isSelf = user.id === currentUserId;
                  const isPending = pendingUserId === user.id;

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
                          disabled={isPending || isSelf}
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
                      </td>
                      <td className="px-6 py-4 text-zinc-400">
                        {formatDate(user.lastLoginAt)}
                      </td>
                      <td className="px-6 py-4 text-right">
                        <button
                          className="rounded-lg border border-zinc-700 px-3 py-2 text-xs text-zinc-300 transition hover:border-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                          disabled={isPending || isSelf}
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
      </section>
    </div>
  );
}
