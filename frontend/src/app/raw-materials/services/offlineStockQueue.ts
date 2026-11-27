import {
  createStockMovement,
  reverseStockMovement,
  type CreateStockMovementData,
  type ReverseStockMovementData,
  type StockMovementType,
} from "./stockMovementService";
import { API_BASE_URL, apiFetch } from "@/lib/api";
import { isAuthSession } from "@/lib/authSession";

const DATABASE_NAME = "atlas-offline-operations";
const DATABASE_VERSION = 1;
const OPERATIONS_STORE = "stockOperations";
const KEYS_STORE = "encryptionKeys";
export const DEFAULT_OFFLINE_FACTORY_SCOPE = "default-factory";

type StockOperation =
  | {
      kind: "CREATE_MOVEMENT";
      rawMaterialId: string;
      payload: CreateStockMovementData;
    }
  | {
      kind: "REVERSE_MOVEMENT";
      rawMaterialId: string;
      movementId: string;
      payload: ReverseStockMovementData;
    };

type QueueStatus = "PENDING" | "CONFLICT";

type EncryptedRecord = {
  id: string;
  actorId: string;
  factoryId: string;
  createdAt: string;
  status: QueueStatus;
  errorMessage: string | null;
  iv: ArrayBuffer;
  ciphertext: ArrayBuffer;
};

export type OfflineStockQueueItem = {
  id: string;
  rawMaterialId: string;
  createdAt: string;
  status: QueueStatus;
  summary: string;
  errorMessage: string | null;
};

export type OfflineSyncResult = {
  synced: number;
  pending: number;
  conflicts: number;
};

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(
      new Error("This browser does not support the offline transaction queue."),
    );
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      const operations = database.createObjectStore(OPERATIONS_STORE, {
        keyPath: "id",
      });
      operations.createIndex("actorFactory", ["actorId", "factoryId"]);
      database.createObjectStore(KEYS_STORE, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Could not open offline storage."));
    request.onblocked = () =>
      reject(
        new Error("Close other Atlas tabs to initialize offline storage."),
      );
  });
}

function transactionComplete(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () =>
      reject(
        transaction.error ?? new Error("Offline storage transaction aborted."),
      );
    transaction.onerror = () =>
      reject(
        transaction.error ?? new Error("Offline storage transaction failed."),
      );
  });
}

function requestResult<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Offline storage request failed."));
  });
}

function keyId(actorId: string, factoryId: string) {
  return `${actorId}:${factoryId}`;
}

async function findEncryptionKey(id: string) {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(KEYS_STORE, "readonly");
    const done = transactionComplete(transaction);
    const record = await requestResult<
      { id: string; key: CryptoKey } | undefined
    >(transaction.objectStore(KEYS_STORE).get(id));
    await done;
    return record?.key;
  } finally {
    database.close();
  }
}

async function getOrCreateEncryptionKey(actorId: string, factoryId: string) {
  const id = keyId(actorId, factoryId);
  const existing = await findEncryptionKey(id);
  if (existing) return existing;
  if (!globalThis.crypto?.subtle) {
    throw new Error(
      "Secure offline encryption is not available in this browser.",
    );
  }

  const candidate = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const database = await openDatabase();
  try {
    const transaction = database.transaction(KEYS_STORE, "readwrite");
    const done = transactionComplete(transaction);
    try {
      await requestResult(
        transaction.objectStore(KEYS_STORE).add({ id, key: candidate }),
      );
      await done;
      return candidate;
    } catch (error) {
      await done.catch(() => undefined);
      const winner = await findEncryptionKey(id);
      if (winner) return winner;
      throw error;
    }
  } finally {
    database.close();
  }
}

async function readRecords(actorId: string, factoryId: string) {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(OPERATIONS_STORE, "readonly");
    const done = transactionComplete(transaction);
    const records = await requestResult<EncryptedRecord[]>(
      transaction
        .objectStore(OPERATIONS_STORE)
        .index("actorFactory")
        .getAll(IDBKeyRange.only([actorId, factoryId])),
    );
    await done;
    return records.sort((left, right) =>
      left.createdAt.localeCompare(right.createdAt),
    );
  } finally {
    database.close();
  }
}

async function decryptOperation(
  record: EncryptedRecord,
  key: CryptoKey,
): Promise<StockOperation> {
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: new Uint8Array(record.iv) },
    key,
    record.ciphertext,
  );
  return JSON.parse(new TextDecoder().decode(plaintext)) as StockOperation;
}

function summarizeOperation(operation: StockOperation) {
  if (operation.kind === "REVERSE_MOVEMENT") {
    return `Ters kayıt · ${operation.movementId.slice(0, 8)}`;
  }
  const type: Record<Exclude<StockMovementType, "REVERSAL">, string> = {
    IN: "Stok girişi",
    OUT: "Stok çıkışı",
    ADJUSTMENT: "Stok düzeltme",
    RESERVATION: "Rezervasyon",
    RELEASE: "Serbest bırakma",
  };
  return `${type[operation.payload.type]} · ${operation.payload.quantity} ${operation.payload.unit}`;
}

export async function enqueueOfflineStockOperation(
  actorId: string,
  factoryId: string,
  operation: StockOperation,
) {
  const key = await getOrCreateEncryptionKey(actorId, factoryId);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(JSON.stringify(operation)),
  );
  const record: EncryptedRecord = {
    id: crypto.randomUUID(),
    actorId,
    factoryId,
    createdAt: new Date().toISOString(),
    status: "PENDING",
    errorMessage: null,
    iv: iv.buffer,
    ciphertext,
  };

  const database = await openDatabase();
  try {
    const transaction = database.transaction(OPERATIONS_STORE, "readwrite");
    const done = transactionComplete(transaction);
    await requestResult(transaction.objectStore(OPERATIONS_STORE).add(record));
    await done;
  } finally {
    database.close();
  }
  return {
    id: record.id,
    rawMaterialId: operation.rawMaterialId,
    createdAt: record.createdAt,
    status: record.status,
    summary: summarizeOperation(operation),
    errorMessage: null,
  } satisfies OfflineStockQueueItem;
}

export async function listOfflineStockOperations(
  actorId: string,
  factoryId: string,
): Promise<OfflineStockQueueItem[]> {
  const records = await readRecords(actorId, factoryId);
  if (records.length === 0) return [];
  const key = await findEncryptionKey(keyId(actorId, factoryId));
  if (!key) {
    throw new Error(
      "Offline encryption key is missing. Keep this browser profile to recover the queued operations.",
    );
  }
  return Promise.all(
    records.map(async (record) => {
      const operation = await decryptOperation(record, key);
      return {
        id: record.id,
        rawMaterialId: operation.rawMaterialId,
        createdAt: record.createdAt,
        status: record.status,
        summary: summarizeOperation(operation),
        errorMessage: record.errorMessage,
      };
    }),
  );
}

async function updateRecord(
  id: string,
  values: Pick<EncryptedRecord, "status" | "errorMessage">,
) {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(OPERATIONS_STORE, "readwrite");
    const done = transactionComplete(transaction);
    const store = transaction.objectStore(OPERATIONS_STORE);
    const record = await requestResult<EncryptedRecord | undefined>(
      store.get(id),
    );
    if (record) store.put({ ...record, ...values });
    await done;
  } finally {
    database.close();
  }
}

async function deleteRecord(id: string) {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(OPERATIONS_STORE, "readwrite");
    const done = transactionComplete(transaction);
    transaction.objectStore(OPERATIONS_STORE).delete(id);
    await done;
  } finally {
    database.close();
  }
}

function isNetworkFailure(error: unknown) {
  return (
    error instanceof TypeError ||
    (error instanceof DOMException &&
      ["AbortError", "TimeoutError", "NetworkError"].includes(error.name))
  );
}

export async function syncOfflineStockOperations(
  actorId: string,
  factoryId: string,
): Promise<OfflineSyncResult> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    throw new Error("İnternet bağlantısı yok; kuyruk yerel olarak korundu.");
  }
  const records = await readRecords(actorId, factoryId);
  if (records.length === 0) return { synced: 0, pending: 0, conflicts: 0 };
  const key = await findEncryptionKey(keyId(actorId, factoryId));
  if (!key) {
    throw new Error(
      "Offline encryption key is missing. Keep this browser profile to recover the queued operations.",
    );
  }

  let synced = 0;
  const blockedMaterials = new Set<string>();
  const factoryHeader =
    factoryId === DEFAULT_OFFLINE_FACTORY_SCOPE ? "" : factoryId;
  for (const record of records) {
    const operation = await decryptOperation(record, key);
    if (blockedMaterials.has(operation.rawMaterialId)) continue;

    const sessionResponse = await apiFetch(`${API_BASE_URL}/auth/me`, {
      method: "GET",
      cache: "no-store",
      headers: { "X-Atlas-Factory-Id": factoryHeader },
    });
    if (!sessionResponse.ok) {
      throw new Error(
        "Oturum veya fabrika erişimi doğrulanamadı. Kuyruk korundu; yeniden giriş yaptıktan sonra eşitlemeyi dene.",
      );
    }
    const session: unknown = await sessionResponse.json();
    if (!isAuthSession(session) || session.id !== actorId) {
      throw new Error(
        "Bu kuyruk farklı bir kullanıcıya ait. Aynı kullanıcıyla oturum açıp yeniden eşitle.",
      );
    }

    try {
      if (operation.kind === "CREATE_MOVEMENT") {
        await createStockMovement(
          operation.rawMaterialId,
          operation.payload,
          factoryHeader,
        );
      } else {
        await reverseStockMovement(
          operation.rawMaterialId,
          operation.movementId,
          operation.payload,
          factoryHeader,
        );
      }
      await deleteRecord(record.id);
      synced += 1;
    } catch (error) {
      if (
        (typeof navigator !== "undefined" && !navigator.onLine) ||
        isNetworkFailure(error)
      ) {
        throw new Error(
          "Ağ kesildi. Senkronize edilenler korundu; kalanlar çevrimiçi olunca tekrar gönderilebilir.",
        );
      }
      await updateRecord(record.id, {
        status: "CONFLICT",
        errorMessage:
          "Sunucu işlemi doğrulamadı. Stok bakiyesini ve fabrika yetkisini kontrol edip tekrar eşitle.",
      });
      blockedMaterials.add(operation.rawMaterialId);
    }
  }

  const remaining = await readRecords(actorId, factoryId);
  return {
    synced,
    pending: remaining.filter((record) => record.status === "PENDING").length,
    conflicts: remaining.filter((record) => record.status === "CONFLICT")
      .length,
  };
}

export async function removeOfflineStockOperation(id: string) {
  await deleteRecord(id);
}

export function isOfflineNetworkFailure(error: unknown) {
  return isNetworkFailure(error);
}
