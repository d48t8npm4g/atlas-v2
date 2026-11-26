"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { API_BASE_URL, apiFetch, formatApiError, getActiveFactoryId, setActiveFactoryId } from "@/lib/api";
import { useAuthSession } from "@/lib/AuthSessionContext";
import { isUserRole, type UserRole } from "@/lib/authSession";

type FactoryAccess = {
  id: string;
  code: string;
  name: string;
  isDefault: boolean;
  role: UserRole;
};

type FactoryMember = {
  userId: string;
  factoryId: string;
  role: UserRole;
  isActive: boolean;
  updatedAt: string;
  email: string;
  name: string | null;
  userIsActive: boolean;
};

type ManagedFactory = {
  id: string;
  code: string;
  name: string;
  isDefault: boolean;
  isActive: boolean;
  updatedAt: string;
};

const EDITABLE_ROLES: UserRole[] = [
  "ADMIN",
  "RESPONSIBLE_MANAGER",
  "QUALITY",
  "PRODUCTION",
  "WAREHOUSE",
  "OPERATOR",
  "VIEWER",
];

const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: "Yönetici",
  RESPONSIBLE_MANAGER: "Mesul müdür",
  QUALITY: "Kalite",
  PRODUCTION: "Üretim",
  WAREHOUSE: "Depo",
  OPERATOR: "Operatör (eski rol)",
  VIEWER: "Salt okunur",
};

function isFactoryAccessList(value: unknown): value is FactoryAccess[] {
  return (
    Array.isArray(value) &&
    value.every((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return false;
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

function isFactoryMemberList(value: unknown): value is FactoryMember[] {
  return (
    Array.isArray(value) &&
    value.every((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return false;
      const member = item as Record<string, unknown>;
      return (
        typeof member.userId === "string" &&
        typeof member.factoryId === "string" &&
        isUserRole(member.role) &&
        typeof member.isActive === "boolean" &&
        typeof member.updatedAt === "string" &&
        typeof member.email === "string" &&
        (typeof member.name === "string" || member.name === null) &&
        typeof member.userIsActive === "boolean"
      );
    })
  );
}

function isManagedFactoryList(value: unknown): value is ManagedFactory[] {
  return (
    Array.isArray(value) &&
    value.every((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return false;
      const factory = item as Record<string, unknown>;
      return (
        typeof factory.id === "string" &&
        typeof factory.code === "string" &&
        typeof factory.name === "string" &&
        typeof factory.isDefault === "boolean" &&
        typeof factory.isActive === "boolean" &&
        typeof factory.updatedAt === "string"
      );
    })
  );
}

async function readJson(response: Response, operation: string): Promise<unknown> {
  if (!response.ok) throw new Error(await formatApiError(response, operation));
  try {
    return await response.json();
  } catch {
    throw new Error(`${operation}: sunucu yanıtı okunamadı.`);
  }
}

export default function FactorySettingsPage() {
  const { user } = useAuthSession();
  const [factories, setFactories] = useState<FactoryAccess[]>([]);
  const [managedFactories, setManagedFactories] = useState<ManagedFactory[]>([]);
  const [members, setMembers] = useState<FactoryMember[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingUserIds, setPendingUserIds] = useState<Set<string>>(new Set());
  const [pendingFactoryIds, setPendingFactoryIds] = useState<Set<string>>(new Set());
  const [editingFactoryId, setEditingFactoryId] = useState<string | null>(null);
  const [factoryNameDraft, setFactoryNameDraft] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const submitInFlight = useRef(false);
  const isAdmin = user?.role === "ADMIN";

  const load = useCallback(async (signal: AbortSignal) => {
    if (!isAdmin) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError("");
    try {
      const [factoriesResponse, membersResponse, managedResponse] = await Promise.all([
        apiFetch(`${API_BASE_URL}/factories`, { cache: "no-store", signal }),
        apiFetch(`${API_BASE_URL}/factories/current/members`, {
          cache: "no-store",
          signal,
        }),
        apiFetch(`${API_BASE_URL}/factories/managed`, {
          cache: "no-store",
          signal,
        }),
      ]);
      const [factoriesPayload, membersPayload, managedPayload] = await Promise.all([
        readJson(factoriesResponse, "Fabrika listesi"),
        readJson(membersResponse, "Fabrika üyeleri"),
        readJson(managedResponse, "Yönetilen fabrikalar"),
      ]);
      if (!isFactoryAccessList(factoriesPayload)) {
        throw new Error("Fabrika listesi beklenen biçimde değil.");
      }
      if (!isFactoryMemberList(membersPayload)) {
        throw new Error("Fabrika üye listesi beklenen biçimde değil.");
      }
      if (!isManagedFactoryList(managedPayload)) {
        throw new Error("Yönetilen fabrika yanıtı beklenen biçimde değil.");
      }
      setFactories(factoriesPayload);
      setMembers(membersPayload);
      setManagedFactories(managedPayload);
    } catch (cause) {
      if (!signal.aborted) {
        setError(
          cause instanceof Error ? cause.message : "Fabrika bilgileri alınamadı.",
        );
      }
    } finally {
      if (!signal.aborted) setIsLoading(false);
    }
  }, [isAdmin]);

  async function updateFactory(
    factoryId: string,
    changes: { name?: string; isActive?: boolean },
  ) {
    if (pendingFactoryIds.has(factoryId)) return;
    const selectedFactoryId = getActiveFactoryId();
    const fallbackFactory = factories.find(
      (factory) => factory.id !== factoryId,
    );
    if (
      changes.isActive === false &&
      selectedFactoryId === factoryId &&
      !fallbackFactory
    ) {
      setError("Önce geçiş yapabileceğin başka bir aktif fabrika ekle.");
      return;
    }

    setPendingFactoryIds((current) => new Set(current).add(factoryId));
    setError("");
    setNotice("");
    try {
      const response = await apiFetch(
        `${API_BASE_URL}/factories/${encodeURIComponent(factoryId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(changes),
        },
      );
      const payload = await readJson(response, "Fabrika güncelleme");
      if (!isManagedFactoryList([payload])) {
        throw new Error("Güncellenen fabrika yanıtı doğrulanamadı.");
      }

      if (
        changes.isActive === false &&
        selectedFactoryId === factoryId &&
        fallbackFactory
      ) {
        setActiveFactoryId(fallbackFactory.id);
        window.location.reload();
        return;
      }

      setNotice("Fabrika bilgileri güncellendi.");
      setEditingFactoryId(null);
      setReloadKey((key) => key + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Fabrika güncellenemedi.");
    } finally {
      setPendingFactoryIds((current) => {
        const next = new Set(current);
        next.delete(factoryId);
        return next;
      });
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => void load(controller.signal));
    return () => controller.abort();
  }, [load, reloadKey]);

  useEffect(() => {
    const onFactoryChanged = () => setReloadKey((key) => key + 1);
    window.addEventListener("atlas:factory-changed", onFactoryChanged);
    return () => window.removeEventListener("atlas:factory-changed", onFactoryChanged);
  }, []);

  async function createFactory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitInFlight.current) return;
    submitInFlight.current = true;
    setIsSubmitting(true);
    setError("");
    setNotice("");
    const form = event.currentTarget;
    const data = new FormData(form);

    try {
      const response = await apiFetch(`${API_BASE_URL}/factories`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: String(data.get("code") ?? "").trim().toUpperCase(),
          name: String(data.get("name") ?? "").trim(),
        }),
      });
      const payload = await readJson(response, "Fabrika oluşturma");
      if (
        !payload ||
        typeof payload !== "object" ||
        !("id" in payload) ||
        typeof payload.id !== "string"
      ) {
        throw new Error("Oluşturulan fabrika yanıtı doğrulanamadı.");
      }
      setActiveFactoryId(payload.id);
      window.dispatchEvent(new Event("atlas:factory-changed"));
      form.reset();
      setNotice("Fabrika oluşturuldu ve hesabın bu fabrikaya yönetici olarak eklendi.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Fabrika oluşturulamadı.");
    } finally {
      submitInFlight.current = false;
      setIsSubmitting(false);
    }
  }

  async function addMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitInFlight.current) return;
    submitInFlight.current = true;
    setIsSubmitting(true);
    setError("");
    setNotice("");
    const form = event.currentTarget;
    const data = new FormData(form);

    try {
      const response = await apiFetch(`${API_BASE_URL}/factories/current/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: String(data.get("email") ?? "").trim(),
          role: String(data.get("role") ?? "VIEWER"),
        }),
      });
      await readJson(response, "Fabrika üyeliği ekleme");
      form.reset();
      setNotice("Kullanıcı fabrikaya eklendi.");
      setReloadKey((key) => key + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Üyelik eklenemedi.");
    } finally {
      submitInFlight.current = false;
      setIsSubmitting(false);
    }
  }

  async function updateMember(userId: string, changes: { role?: UserRole; isActive?: boolean }) {
    setPendingUserIds((current) => new Set(current).add(userId));
    setError("");
    setNotice("");
    try {
      const response = await apiFetch(
        `${API_BASE_URL}/factories/current/members/${encodeURIComponent(userId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(changes),
        },
      );
      await readJson(response, "Üyelik güncelleme");
      setNotice("Fabrika üyeliği güncellendi.");
      setReloadKey((key) => key + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Üyelik güncellenemedi.");
    } finally {
      setPendingUserIds((current) => {
        const next = new Set(current);
        next.delete(userId);
        return next;
      });
    }
  }

  if (!isAdmin) {
    return (
      <section className="mx-auto max-w-4xl rounded-2xl border border-zinc-800 bg-zinc-900 p-6 text-zinc-100">
        <h1 className="text-2xl font-semibold">Fabrika yönetimi</h1>
        <p className="mt-3 text-zinc-400">Bu ekran için fabrika yöneticisi yetkisi gerekir.</p>
      </section>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 text-zinc-100">
      <header>
        <h1 className="text-3xl font-bold">Fabrika yönetimi</h1>
        <p className="mt-2 text-zinc-400">
          Fabrika oluştur, erişebildiğin fabrikaları gör ve seçili fabrikadaki kullanıcı rollerini yönet.
        </p>
      </header>

      {error && (
        <p role="alert" className="rounded-xl border border-rose-900 bg-rose-950/50 p-4 text-rose-200">
          {error}
        </p>
      )}
      {notice && (
        <p aria-live="polite" className="rounded-xl border border-emerald-900 bg-emerald-950/40 p-4 text-emerald-200">
          {notice}
        </p>
      )}

      <section className="rounded-2xl border border-zinc-800 bg-zinc-900 p-5">
        <h2 className="text-xl font-semibold">Yönettiğin fabrikalar</h2>
        <p className="mt-1 text-sm text-zinc-400">
          Fabrika adını düzenle veya varsayılan fabrika dışındaki bir fabrikayı erişime kapat. Kapatılan fabrika verileri silinmez.
        </p>
        {isLoading ? (
          <p className="mt-4 text-zinc-400">Yükleniyor…</p>
        ) : managedFactories.length === 0 ? (
          <p className="mt-4 text-zinc-400">Yönettiğin fabrika bulunamadı.</p>
        ) : (
          <ul className="mt-4 divide-y divide-zinc-800">
            {managedFactories.map((factory) => {
              const isPending = pendingFactoryIds.has(factory.id);
              const otherActiveFactoryExists = managedFactories.some(
                (candidate) =>
                  candidate.id !== factory.id && candidate.isActive,
              );
              return (
                <li key={factory.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                  <div className="min-w-48">
                    <p className="font-medium">
                      {factory.name}{factory.isDefault ? " · Varsayılan" : ""}
                    </p>
                    <p className="text-sm text-zinc-400">
                      {factory.code} · {factory.isActive ? "Aktif" : "Pasif"}
                    </p>
                  </div>
                  {editingFactoryId === factory.id ? (
                    <form
                      className="flex flex-1 flex-wrap items-center justify-end gap-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void updateFactory(factory.id, { name: factoryNameDraft });
                      }}
                    >
                      <label className="sr-only" htmlFor={`factory-name-${factory.id}`}>
                        {factory.code} fabrika adı
                      </label>
                      <input
                        id={`factory-name-${factory.id}`}
                        className="min-w-48 flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-white"
                        maxLength={160}
                        minLength={2}
                        onChange={(event) => setFactoryNameDraft(event.target.value)}
                        value={factoryNameDraft}
                        disabled={isPending}
                        required
                      />
                      <button className="rounded-lg bg-blue-600 px-3 py-2 text-sm disabled:opacity-50" disabled={isPending} type="submit">
                        Kaydet
                      </button>
                      <button className="rounded-lg border border-zinc-700 px-3 py-2 text-sm" onClick={() => setEditingFactoryId(null)} type="button">
                        Vazgeç
                      </button>
                    </form>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        className="rounded-lg border border-zinc-700 px-3 py-2 text-sm hover:border-zinc-500 disabled:opacity-50"
                        disabled={isPending}
                        onClick={() => {
                          setFactoryNameDraft(factory.name);
                          setEditingFactoryId(factory.id);
                        }}
                        type="button"
                      >
                        Adı düzenle
                      </button>
                      {factory.isDefault ? null : (
                        <button
                          className="rounded-lg border border-zinc-700 px-3 py-2 text-sm hover:border-zinc-500 disabled:opacity-50"
                          disabled={isPending || (!factory.isActive && !otherActiveFactoryExists)}
                          onClick={() => {
                            const nextActive = !factory.isActive;
                            if (
                              !nextActive &&
                              !window.confirm(`${factory.name} fabrikasını erişime kapatmak istiyor musun? Kayıtları silinmez.`)
                            ) return;
                            void updateFactory(factory.id, { isActive: nextActive });
                          }}
                          type="button"
                        >
                          {isPending ? "Kaydediliyor…" : factory.isActive ? "Erişimi kapat" : "Yeniden etkinleştir"}
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-900 p-5">
        <h2 className="text-xl font-semibold">Erişebildiğin fabrikalar</h2>
        {isLoading ? (
          <p className="mt-4 text-zinc-400">Yükleniyor…</p>
        ) : factories.length === 0 ? (
          <p className="mt-4 text-zinc-400">Aktif fabrika üyeliği bulunamadı.</p>
        ) : (
          <ul className="mt-4 divide-y divide-zinc-800">
            {factories.map((factory) => (
              <li key={factory.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-medium">{factory.name}{factory.isDefault ? " · Varsayılan" : ""}</p>
                  <p className="text-sm text-zinc-400">{factory.code} · {ROLE_LABELS[factory.role]}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-900 p-5">
        <h2 className="text-xl font-semibold">Yeni fabrika oluştur</h2>
        <p className="mt-1 text-sm text-zinc-400">Oluşturan hesap yeni fabrikada yönetici olur.</p>
        <form className="mt-4 grid gap-4 sm:grid-cols-[1fr_2fr_auto]" onSubmit={createFactory}>
          <label className="grid gap-2 text-sm">
            Fabrika kodu
            <input
              autoComplete="off"
              className="rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-white"
              maxLength={40}
              minLength={2}
              name="code"
              pattern="[A-Za-z0-9]+(-[A-Za-z0-9]+)*"
              placeholder="FABRIKA-02"
              required
              title="Harf/rakam kullan; parçaları tireyle ayır."
            />
          </label>
          <label className="grid gap-2 text-sm">
            Fabrika adı
            <input
              autoComplete="organization"
              className="rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-white"
              maxLength={160}
              minLength={2}
              name="name"
              required
            />
          </label>
          <button className="self-end rounded-xl bg-blue-600 px-5 py-3 font-medium hover:bg-blue-500 disabled:opacity-50" disabled={isSubmitting} type="submit">
            Fabrika oluştur
          </button>
        </form>
      </section>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-900 p-5">
        <h2 className="text-xl font-semibold">Seçili fabrikaya kullanıcı ekle</h2>
        <p className="mt-1 text-sm text-zinc-400">
          Kullanıcı önce kullanıcı yönetiminden oluşturulmuş olmalı. Üyelik rolü yalnızca seçili fabrikada geçerlidir.
        </p>
        <form className="mt-4 grid gap-4 sm:grid-cols-[2fr_1fr_auto]" onSubmit={addMember}>
          <label className="grid gap-2 text-sm">
            Kullanıcı e-postası
            <input
              autoComplete="email"
              className="rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-white"
              name="email"
              required
              type="email"
            />
          </label>
          <label className="grid gap-2 text-sm">
            Fabrika rolü
            <select className="rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-white" defaultValue="VIEWER" name="role">
              {EDITABLE_ROLES.map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
            </select>
          </label>
          <button className="self-end rounded-xl bg-blue-600 px-5 py-3 font-medium hover:bg-blue-500 disabled:opacity-50" disabled={isSubmitting} type="submit">
            Üyelik ekle
          </button>
        </form>

        <div className="mt-6 overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-700 text-zinc-400">
                <th className="px-3 py-3 font-medium">Kullanıcı</th>
                <th className="px-3 py-3 font-medium">Fabrika rolü</th>
                <th className="px-3 py-3 font-medium">Erişim</th>
                <th className="px-3 py-3 font-medium">Kullanıcı hesabı</th>
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.userId} className="border-b border-zinc-800">
                  <td className="px-3 py-3">
                    <span className="block font-medium">{member.name || "İsimsiz kullanıcı"}</span>
                    <span className="text-zinc-400">{member.email}</span>
                  </td>
                  <td className="px-3 py-3">
                    <label className="sr-only" htmlFor={`role-${member.userId}`}>{member.email} rolü</label>
                    <select
                      id={`role-${member.userId}`}
                      className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2"
                      disabled={pendingUserIds.has(member.userId) || !member.userIsActive}
                      onChange={(event) => {
                        const role = event.target.value;
                        if (isUserRole(role)) void updateMember(member.userId, { role });
                      }}
                      value={member.role}
                    >
                      {EDITABLE_ROLES.map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
                    </select>
                  </td>
                  <td className="px-3 py-3">
                    <label className="inline-flex items-center gap-2">
                      <input
                        checked={member.isActive}
                        disabled={pendingUserIds.has(member.userId) || !member.userIsActive}
                        onChange={(event) => void updateMember(member.userId, { isActive: event.target.checked })}
                        type="checkbox"
                      />
                      {member.isActive ? "Açık" : "Kapalı"}
                    </label>
                  </td>
                  <td className="px-3 py-3 text-zinc-400">
                    {member.userIsActive ? "Aktif" : "Hesap pasif"}
                  </td>
                </tr>
              ))}
              {!isLoading && members.length === 0 && (
                <tr><td className="px-3 py-5 text-zinc-400" colSpan={4}>Bu fabrikada henüz üyelik yok.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
