"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import {
  useParams,
  usePathname,
  useRouter,
  useSearchParams,
} from "next/navigation";

import { getRawMaterial } from "../../services/rawMaterialService";
import {
  createStockMovement,
  CreateStockMovementData,
  StockMovement,
  StockMovementType,
  StockMovementsMeta,
  getStockMovements,
  reverseStockMovement,
} from "../../services/stockMovementService";
import { RawMaterial } from "../../types";
import { useCurrentUser } from "@/lib/useCurrentUser";
import { getActiveFactoryId } from "@/lib/api";
import { collectAllPages } from "@/lib/pagination";
import { csvCell, downloadCsvFile } from "@/lib/csv";
import { getSingleQueryValue } from "@/lib/urlSearchParams";
import { calculateStockMovementPreview } from "@/lib/stock-movement-preview.mjs";
import {
  DEFAULT_OFFLINE_FACTORY_SCOPE,
  enqueueOfflineStockOperation,
  isOfflineNetworkFailure,
  listOfflineStockOperations,
  removeOfflineStockOperation,
  syncOfflineStockOperations,
  type OfflineStockQueueItem,
} from "../../services/offlineStockQueue";

const DEFAULT_FACTORY_ID = DEFAULT_OFFLINE_FACTORY_SCOPE;

function subscribeToNetworkStatus(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

function getNetworkStatus() {
  return typeof navigator === "undefined" ? true : navigator.onLine;
}

function subscribeToFactorySelection(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener("atlas:factory-change", onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener("atlas:factory-change", onChange);
  };
}

function getFactorySelection() {
  return getActiveFactoryId() ?? DEFAULT_FACTORY_ID;
}

const MOVEMENT_TYPE_LABELS: Record<StockMovementType, string> = {
  IN: "Stok Girişi",
  OUT: "Stok Çıkışı",
  ADJUSTMENT: "Stok Düzeltme",
  RESERVATION: "Rezervasyon",
  RELEASE: "Rezervasyon İptali / Serbest Bırakma",
  REVERSAL: "Ters Kayıt",
};

const MOVEMENT_TYPE_STYLES: Record<StockMovementType, string> = {
  IN: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  OUT: "border-red-500/30 bg-red-500/10 text-red-400",
  ADJUSTMENT: "border-amber-500/30 bg-amber-500/10 text-amber-400",
  RESERVATION: "border-blue-500/30 bg-blue-500/10 text-blue-400",
  RELEASE: "border-violet-500/30 bg-violet-500/10 text-violet-400",
  REVERSAL: "border-zinc-500/30 bg-zinc-500/10 text-zinc-300",
};

const MANUAL_MOVEMENT_TYPES: Array<Exclude<StockMovementType, "REVERSAL">> = [
  "IN",
  "OUT",
  "ADJUSTMENT",
  "RESERVATION",
  "RELEASE",
];

const FILTER_OPTIONS: Array<{
  value: "ALL" | StockMovementType;
  label: string;
}> = [
  { value: "ALL", label: "Tümü" },
  { value: "IN", label: MOVEMENT_TYPE_LABELS.IN },
  { value: "OUT", label: MOVEMENT_TYPE_LABELS.OUT },
  { value: "ADJUSTMENT", label: MOVEMENT_TYPE_LABELS.ADJUSTMENT },
  { value: "RESERVATION", label: MOVEMENT_TYPE_LABELS.RESERVATION },
  { value: "RELEASE", label: MOVEMENT_TYPE_LABELS.RELEASE },
  { value: "REVERSAL", label: MOVEMENT_TYPE_LABELS.REVERSAL },
];

const EMPTY_TYPE_COUNTS: Record<StockMovementType, number> = {
  IN: 0,
  OUT: 0,
  ADJUSTMENT: 0,
  RESERVATION: 0,
  RELEASE: 0,
  REVERSAL: 0,
};

function formatDateTime(date: string) {
  return new Date(date).toLocaleString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function displayValue(value: string | null | undefined) {
  if (!value || value.trim().length === 0) {
    return "—";
  }

  return value;
}

function parsePage(value: string | null): number {
  if (!value || !/^\d+$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) && page >= 1 && page <= 1_000_000
    ? page
    : 1;
}

function parseDateFilter(value: string | null): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
    ? value
    : "";
}

function StockMovementsContent() {
  const params = useParams();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchParamsKey = searchParams.toString();
  const { user, canManageStock } = useCurrentUser();

  const rawMaterialId = params.id as string;

  const [material, setMaterial] = useState<RawMaterial | null>(null);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [movementMeta, setMovementMeta] = useState<StockMovementsMeta | null>(
    null,
  );
  const [typeCounts, setTypeCounts] = useState(EMPTY_TYPE_COUNTS);
  const [page, setPage] = useState(1);
  const [materialLoading, setMaterialLoading] = useState(true);
  const [movementsLoading, setMovementsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"ALL" | StockMovementType>(
    "ALL",
  );
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [appliedSearchParamsKey, setAppliedSearchParamsKey] = useState<
    string | null
  >(null);
  const skipSearchResetValueRef = useRef<string | null>(null);
  const filtersReady = appliedSearchParamsKey === searchParamsKey;
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<{
    completed: number;
    total: number;
  } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const exportControllerRef = useRef<AbortController | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [showMovementForm, setShowMovementForm] = useState(false);
  const [movementSubmitting, setMovementSubmitting] = useState(false);
  const movementSubmitInFlight = useRef(false);
  const movementIdempotencyRef = useRef<{
    fingerprint: string;
    key: string;
  } | null>(null);
  const [movementFormError, setMovementFormError] = useState("");
  const [movementNotice, setMovementNotice] = useState("");
  const [reversingMovement, setReversingMovement] =
    useState<StockMovement | null>(null);
  const [reversalReason, setReversalReason] = useState("");
  const [reversalError, setReversalError] = useState("");
  const [reversalSubmitting, setReversalSubmitting] = useState(false);
  const isOnline = useSyncExternalStore(
    subscribeToNetworkStatus,
    getNetworkStatus,
    () => true,
  );
  const activeFactoryId = useSyncExternalStore(
    subscribeToFactorySelection,
    getFactorySelection,
    () => DEFAULT_FACTORY_ID,
  );
  const [offlineQueue, setOfflineQueue] = useState<OfflineStockQueueItem[]>([]);
  const [offlineQueueError, setOfflineQueueError] = useState("");
  const [offlineSyncing, setOfflineSyncing] = useState(false);
  const reversalSubmitInFlight = useRef(false);
  const [movementForm, setMovementForm] = useState({
    type: "IN" as Exclude<StockMovementType, "REVERSAL">,
    quantity: "",
    referenceNo: "",
    reason: "",
    notes: "",
  });

  const refreshOfflineQueue = useCallback(async () => {
    if (!user?.id) {
      setOfflineQueue([]);
      return;
    }
    try {
      const operations = await listOfflineStockOperations(
        user.id,
        activeFactoryId,
      );
      setOfflineQueue(operations);
      setOfflineQueueError("");
    } catch (cause) {
      setOfflineQueueError(
        cause instanceof Error
          ? cause.message
          : "Çevrimdışı işlemler okunamadı.",
      );
    }
  }, [activeFactoryId, user]);

  const syncOfflineQueue = useCallback(async () => {
    if (!user?.id || !navigator.onLine || offlineSyncing) return;
    setOfflineSyncing(true);
    setOfflineQueueError("");
    try {
      const result = await syncOfflineStockOperations(user.id, activeFactoryId);
      await refreshOfflineQueue();
      if (result.synced > 0) {
        setMovementNotice(
          `${result.synced} çevrimdışı stok işlemi sunucuyla eşitlendi.`,
        );
        setPage(1);
        setReloadKey((value) => value + 1);
      }
    } catch (cause) {
      setOfflineQueueError(
        cause instanceof Error
          ? cause.message
          : "Çevrimdışı işlemler eşitlenemedi.",
      );
      await refreshOfflineQueue();
    } finally {
      setOfflineSyncing(false);
    }
  }, [activeFactoryId, offlineSyncing, refreshOfflineQueue, user]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      void refreshOfflineQueue();
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [refreshOfflineQueue]);

  useEffect(() => {
    window.addEventListener("online", syncOfflineQueue);
    return () => window.removeEventListener("online", syncOfflineQueue);
  }, [syncOfflineQueue]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      const query = new URLSearchParams(searchParamsKey);
      const requestedSearch = getSingleQueryValue(query, "search") ?? "";
      const requestedType = getSingleQueryValue(query, "type");
      const requestedFromDate = parseDateFilter(
        getSingleQueryValue(query, "fromDate"),
      );
      const requestedToDate = parseDateFilter(
        getSingleQueryValue(query, "toDate"),
      );
      const hasValidDateRange =
        !requestedFromDate ||
        !requestedToDate ||
        requestedFromDate <= requestedToDate;
      const restoredSearch =
        requestedSearch.length <= 100 ? requestedSearch : "";

      skipSearchResetValueRef.current = restoredSearch;
      setSearch(restoredSearch);
      setDebouncedSearch(restoredSearch.trim());
      setTypeFilter(
        requestedType &&
          FILTER_OPTIONS.some((option) => option.value === requestedType)
          ? (requestedType as "ALL" | StockMovementType)
          : "ALL",
      );
      setFromDate(hasValidDateRange ? requestedFromDate : "");
      setToDate(hasValidDateRange ? requestedToDate : "");
      setPage(parsePage(getSingleQueryValue(query, "page")));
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

    setOptionalParameter("search", debouncedSearch);
    setOptionalParameter("type", typeFilter === "ALL" ? "" : typeFilter);
    setOptionalParameter("fromDate", fromDate);
    setOptionalParameter("toDate", toDate);
    setOptionalParameter("page", page > 1 ? String(page) : "");

    const nextSearchParamsKey = query.toString();
    if (nextSearchParamsKey !== searchParamsKey) {
      const nextUrl = `${pathname}${nextSearchParamsKey ? `?${nextSearchParamsKey}` : ""}${window.location.hash}`;
      router.replace(nextUrl, { scroll: false });
    }
  }, [
    debouncedSearch,
    filtersReady,
    fromDate,
    page,
    pathname,
    router,
    searchParamsKey,
    toDate,
    typeFilter,
  ]);

  useEffect(() => {
    if (!filtersReady) return;
    if (skipSearchResetValueRef.current === search) {
      skipSearchResetValueRef.current = null;
      return;
    }
    const timeoutId = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 300);

    return () => window.clearTimeout(timeoutId);
  }, [filtersReady, search]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function loadMaterial() {
      setMaterialLoading(true);
      try {
        const materialData = await getRawMaterial(
          rawMaterialId,
          controller.signal,
        );
        if (cancelled) return;
        setMaterial(materialData);
      } catch (err) {
        if (cancelled) return;
        setMaterial(null);
        setError(
          err instanceof Error
            ? err.message
            : "Raw material could not be loaded.",
        );
      } finally {
        if (!cancelled) setMaterialLoading(false);
      }
    }

    if (rawMaterialId) {
      loadMaterial();
    }

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [rawMaterialId, reloadKey]);

  useEffect(() => {
    if (!filtersReady) return;
    let cancelled = false;
    const controller = new AbortController();

    async function loadMovements() {
      setMovementsLoading(true);
      try {
        setError(null);
        const movementData = await getStockMovements(
          rawMaterialId,
          page,
          25,
          debouncedSearch,
          typeFilter,
          fromDate,
          toDate,
          controller.signal,
        );
        if (cancelled) return;
        setMovements(movementData.data);
        setMovementMeta(movementData.meta);
        setTypeCounts(movementData.countsByType);
        if (movementData.meta.page !== page) setPage(movementData.meta.page);
      } catch (err) {
        if (cancelled) return;
        setMovements([]);
        setMovementMeta(null);
        setTypeCounts(EMPTY_TYPE_COUNTS);
        setError(
          err instanceof Error
            ? err.message
            : "Stock movements could not be loaded.",
        );
      } finally {
        if (!cancelled) setMovementsLoading(false);
      }
    }

    if (rawMaterialId) {
      loadMovements();
    }

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    rawMaterialId,
    page,
    reloadKey,
    debouncedSearch,
    typeFilter,
    fromDate,
    toDate,
    filtersReady,
  ]);

  useEffect(
    () => () => {
      exportControllerRef.current?.abort();
      exportControllerRef.current = null;
    },
    [],
  );

  useEffect(
    () => () => {
      exportControllerRef.current?.abort();
    },
    [rawMaterialId, debouncedSearch, fromDate, search, toDate, typeFilter],
  );

  async function exportMovements() {
    const controller = new AbortController();
    exportControllerRef.current?.abort();
    exportControllerRef.current = controller;
    setExporting(true);
    setExportProgress({ completed: 0, total: 0 });
    setExportError(null);
    try {
      const fetchPage = (
        requestedPage: number,
        signal: AbortSignal = controller.signal,
      ) =>
        getStockMovements(
          rawMaterialId,
          requestedPage,
          100,
          debouncedSearch,
          typeFilter,
          fromDate,
          toDate,
          signal,
        );
      const firstPage = await fetchPage(1);
      const allMovements = await collectAllPages(
        firstPage,
        fetchPage,
        (progress) => setExportProgress(progress),
        controller.signal,
      );
      controller.signal.throwIfAborted();

      const rows = [
        ["Date", "Type", "Quantity", "Unit", "Reference", "Reason", "Notes"],
        ...allMovements.map((movement) => [
          new Date(movement.movementDate).toISOString(),
          MOVEMENT_TYPE_LABELS[movement.type],
          movement.quantity,
          movement.unit,
          movement.referenceNo,
          movement.reason,
          movement.notes,
        ]),
      ];
      const safeLotNo =
        (material?.lotNo ?? rawMaterialId)
          .normalize("NFC")
          .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "_")
          .replace(/[. ]+$/g, "")
          .trim()
          .slice(0, 100) || rawMaterialId;
      const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
      downloadCsvFile(`stock-movements-${safeLotNo}.csv`, csv);
    } catch (err) {
      if (controller.signal.aborted) return;
      setExportError(err instanceof Error ? err.message : "CSV export failed.");
    } finally {
      if (exportControllerRef.current === controller) {
        exportControllerRef.current = null;
        setExporting(false);
        setExportProgress(null);
      }
    }
  }

  async function handleCreateMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (movementSubmitInFlight.current || movementSubmitting) return;
    setMovementFormError("");
    setMovementNotice("");

    const quantity = Number(movementForm.quantity);
    const isAdjustment = movementForm.type === "ADJUSTMENT";
    if (
      movementForm.quantity.trim() === "" ||
      !Number.isFinite(quantity) ||
      quantity < 0 ||
      (!isAdjustment && quantity === 0)
    ) {
      setMovementFormError(
        isAdjustment
          ? "Enter an available stock amount of zero or more."
          : "Enter a movement quantity greater than zero.",
      );
      return;
    }

    if (!movementForm.reason.trim()) {
      setMovementFormError("Add a reason so this movement is traceable.");
      return;
    }

    movementSubmitInFlight.current = true;
    setMovementSubmitting(true);
    try {
      const movementData = {
        type: movementForm.type,
        quantity,
        unit: material?.unit ?? "",
        referenceNo: movementForm.referenceNo.trim() || undefined,
        reason: movementForm.reason.trim(),
        notes: movementForm.notes.trim() || undefined,
      };
      const fingerprint = JSON.stringify(movementData);
      const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(fingerprint),
      );
      const fingerprintHash = Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
      const storageKey = `atlas:stock-movement:${rawMaterialId}`;
      if (movementIdempotencyRef.current?.fingerprint !== fingerprintHash) {
        let retryKey: string | null = null;
        try {
          const saved = sessionStorage.getItem(storageKey);
          const parsed: unknown = saved ? JSON.parse(saved) : null;
          if (
            typeof parsed === "object" &&
            parsed !== null &&
            "fingerprintHash" in parsed &&
            parsed.fingerprintHash === fingerprintHash &&
            "key" in parsed &&
            typeof parsed.key === "string" &&
            /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
              parsed.key,
            )
          ) {
            retryKey = parsed.key;
          }
        } catch {
          // A storage error should not prevent recording the stock movement.
        }
        movementIdempotencyRef.current = {
          fingerprint: fingerprintHash,
          key: retryKey ?? crypto.randomUUID(),
        };
        try {
          sessionStorage.setItem(
            storageKey,
            JSON.stringify({
              fingerprintHash,
              key: movementIdempotencyRef.current.key,
            }),
          );
        } catch {
          // The in-memory key still protects retries until the page closes.
        }
      }
      const payload: CreateStockMovementData = {
        ...movementData,
        idempotencyKey: movementIdempotencyRef.current.key,
      };
      let savedForSync = false;
      if (!navigator.onLine) {
        if (!user?.id) {
          throw new Error(
            "Çevrimdışı işlem kuyruğu için önce bu cihazda oturum açılmış olmalı.",
          );
        }
        await enqueueOfflineStockOperation(user.id, activeFactoryId, {
          kind: "CREATE_MOVEMENT",
          rawMaterialId,
          payload,
        });
        savedForSync = true;
      } else {
        try {
          await createStockMovement(rawMaterialId, payload);
        } catch (cause) {
          if (!user?.id || !isOfflineNetworkFailure(cause)) throw cause;
          await enqueueOfflineStockOperation(user.id, activeFactoryId, {
            kind: "CREATE_MOVEMENT",
            rawMaterialId,
            payload,
          });
          savedForSync = true;
        }
      }
      movementIdempotencyRef.current = null;
      try {
        const saved = sessionStorage.getItem(storageKey);
        const parsed: unknown = saved ? JSON.parse(saved) : null;
        if (
          typeof parsed === "object" &&
          parsed !== null &&
          "key" in parsed &&
          parsed.key === payload.idempotencyKey
        ) {
          sessionStorage.removeItem(storageKey);
        }
      } catch {
        // A storage error does not undo the confirmed stock movement.
      }
      setMovementForm({
        type: "IN",
        quantity: "",
        referenceNo: "",
        reason: "",
        notes: "",
      });
      setPage(1);
      setReloadKey((value) => value + 1);
      setShowMovementForm(false);
      if (savedForSync) {
        await refreshOfflineQueue();
        setMovementNotice(
          "İşlem bu cihazda şifreli kuyruğa alındı. Sunucu eşitleyene kadar stok bakiyesine eklenmez.",
        );
      } else {
        setMovementNotice("Stock movement recorded successfully.");
      }
    } catch (err) {
      setMovementFormError(
        err instanceof Error
          ? err.message
          : "Stock movement could not be recorded.",
      );
    } finally {
      movementSubmitInFlight.current = false;
      setMovementSubmitting(false);
    }
  }

  async function handleReverseMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const selected = reversingMovement;
    const reason = reversalReason.trim();
    if (!selected || reversalSubmitInFlight.current || reversalSubmitting)
      return;
    if (reason.length < 3 || reason.length > 500) {
      setReversalError("Ters kayıt nedeni 3–500 karakter olmalı.");
      return;
    }

    reversalSubmitInFlight.current = true;
    setReversalSubmitting(true);
    setReversalError("");
    try {
      const fingerprint = JSON.stringify({ movementId: selected.id, reason });
      const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(fingerprint),
      );
      const fingerprintHash = Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
      const storageKey = `atlas:stock-reversal:${rawMaterialId}:${selected.id}`;
      let idempotencyKey: string | null = null;
      try {
        const saved = sessionStorage.getItem(storageKey);
        const parsed: unknown = saved ? JSON.parse(saved) : null;
        if (
          typeof parsed === "object" &&
          parsed !== null &&
          "fingerprintHash" in parsed &&
          parsed.fingerprintHash === fingerprintHash &&
          "key" in parsed &&
          typeof parsed.key === "string" &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
            parsed.key,
          )
        ) {
          idempotencyKey = parsed.key;
        }
      } catch {
        // Continue with an in-memory key if browser storage is unavailable.
      }
      idempotencyKey ??= crypto.randomUUID();
      try {
        sessionStorage.setItem(
          storageKey,
          JSON.stringify({ fingerprintHash, key: idempotencyKey }),
        );
      } catch {
        // The active request still has a stable key for its immediate retry.
      }

      const payload = {
        idempotencyKey,
        reason,
      };
      let savedForSync = false;
      if (!navigator.onLine) {
        if (!user?.id) {
          throw new Error(
            "Çevrimdışı işlem kuyruğu için önce bu cihazda oturum açılmış olmalı.",
          );
        }
        await enqueueOfflineStockOperation(user.id, activeFactoryId, {
          kind: "REVERSE_MOVEMENT",
          rawMaterialId,
          movementId: selected.id,
          payload,
        });
        savedForSync = true;
      } else {
        try {
          await reverseStockMovement(rawMaterialId, selected.id, payload);
        } catch (cause) {
          if (!user?.id || !isOfflineNetworkFailure(cause)) throw cause;
          await enqueueOfflineStockOperation(user.id, activeFactoryId, {
            kind: "REVERSE_MOVEMENT",
            rawMaterialId,
            movementId: selected.id,
            payload,
          });
          savedForSync = true;
        }
      }
      try {
        sessionStorage.removeItem(storageKey);
      } catch {
        // A storage failure does not undo a confirmed reversal.
      }
      setReversingMovement(null);
      setReversalReason("");
      if (savedForSync) {
        await refreshOfflineQueue();
        setMovementNotice(
          "Ters kayıt şifreli kuyruğa alındı. Sunucu eşitleyene kadar stok değişmez.",
        );
      } else {
        setMovementNotice("Stok hareketi ters kayıtla geri alındı.");
      }
      setPage(1);
      setReloadKey((value) => value + 1);
    } catch (cause) {
      setReversalError(
        cause instanceof Error ? cause.message : "Ters kayıt oluşturulamadı.",
      );
    } finally {
      reversalSubmitInFlight.current = false;
      setReversalSubmitting(false);
    }
  }

  function clearFilters() {
    setPage(1);
    setSearch("");
    setTypeFilter("ALL");
    setFromDate("");
    setToDate("");
  }

  const filteredMovements = movements;
  const loading = materialLoading || movementsLoading;
  const movementPreview = (() => {
    if (!material || movementForm.quantity.trim() === "") return null;
    return calculateStockMovementPreview({
      type: movementForm.type,
      amount: Number(movementForm.quantity),
      quantity: material.quantity,
      remaining: material.remaining,
      reserved: material.reserved ?? 0,
      unit: material.unit,
      releaseStatus: material.releaseStatus,
    });
  })();

  if (loading) {
    return (
      <div className="text-white">
        <div className="mx-auto flex min-h-[70vh] max-w-[1400px] items-center justify-center">
          <p className="text-sm text-zinc-500">Loading stock movements...</p>
        </div>
      </div>
    );
  }

  if (error || !material) {
    return (
      <div className="text-white">
        <div className="mx-auto flex min-h-[70vh] max-w-[1400px] items-center justify-center">
          <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/80 p-8 text-center shadow-xl">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-500/10 text-xl text-red-400">
              !
            </div>

            <h1 className="mt-4 text-lg font-semibold text-zinc-100">
              Stock movements unavailable
            </h1>

            <p className="mt-2 text-sm leading-6 text-zinc-500">
              {error ||
                "The requested raw material or stock movements could not be loaded."}
            </p>

            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={() => setReloadKey((value) => value + 1)}
                className="rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-amber-400"
              >
                Retry
              </button>

              <button
                type="button"
                onClick={() => router.push(`/raw-materials/${rawMaterialId}`)}
                className="rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-sm font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-white"
              >
                Back to Material
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="text-white">
      <div className="mx-auto max-w-[1400px]">
        <div className="mb-6 flex items-center gap-2 text-sm">
          <Link
            href="/raw-materials"
            className="text-zinc-500 transition hover:text-zinc-300"
          >
            Raw Materials
          </Link>

          <span className="text-zinc-700">/</span>

          <Link
            href={`/raw-materials/${material.id}`}
            className="text-zinc-500 transition hover:text-zinc-300"
          >
            {material.name}
          </Link>

          <span className="text-zinc-700">/</span>

          <span className="text-zinc-300">Stock Movements</span>
        </div>

        <section className="mb-6 rounded-2xl border border-zinc-800 bg-zinc-900/80 shadow-xl">
          <div className="flex flex-col gap-6 border-b border-zinc-800 px-6 py-6 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <span className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-2.5 py-1 font-mono text-xs font-medium text-amber-400">
                  {material.lotNo}
                </span>

                <span className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-xs font-medium uppercase text-zinc-400">
                  {movementMeta?.total ?? movements.length} matching movements
                </span>
              </div>

              <h1 className="mt-4 text-2xl font-semibold tracking-tight text-white lg:text-3xl">
                Stock Movements
              </h1>

              <p className="mt-2 text-sm text-zinc-500">
                Incoming, consumption and adjustment history for{" "}
                <span className="text-zinc-300">{material.name}</span>.
              </p>
            </div>

            <Link
              href={`/raw-materials/${material.id}`}
              className="rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-sm font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-white"
            >
              ← Back to Material
            </Link>
          </div>

          <div className="grid gap-4 p-6 sm:grid-cols-2 lg:grid-cols-6">
            {(Object.keys(MOVEMENT_TYPE_LABELS) as StockMovementType[]).map(
              (type) => (
                <div
                  key={type}
                  className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4"
                >
                  <p className="text-xs font-medium uppercase tracking-wider text-zinc-600">
                    {MOVEMENT_TYPE_LABELS[type]}
                  </p>
                  <p className="mt-2 text-xl font-semibold text-zinc-100">
                    {typeCounts[type]}
                  </p>
                </div>
              ),
            )}
          </div>
        </section>

        {canManageStock && (
          <section className="mb-6 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60">
            <div className="flex flex-col gap-3 border-b border-zinc-800 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold">Record stock movement</h2>
                <p className="mt-1 text-sm text-zinc-500">
                  Add a traceable receipt, issue, reservation, release, or stock
                  correction for this lot.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowMovementForm((open) => !open);
                  setMovementFormError("");
                  setMovementNotice("");
                }}
                disabled={movementSubmitting}
                className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm font-semibold text-amber-300 transition hover:bg-amber-500/20"
              >
                {showMovementForm ? "Cancel" : "New movement"}
              </button>
            </div>

            {movementNotice && !showMovementForm && (
              <p role="status" className="px-6 py-4 text-sm text-emerald-300">
                {movementNotice}
              </p>
            )}

            {showMovementForm && (
              <form
                onSubmit={handleCreateMovement}
                aria-busy={movementSubmitting}
                className="space-y-5 p-6"
              >
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  <label className="flex flex-col gap-2 text-sm text-zinc-300">
                    Movement type
                    <select
                      value={movementForm.type}
                      disabled={movementSubmitting}
                      onChange={(event) => {
                        const selectedType = event.target.value;
                        if (
                          MANUAL_MOVEMENT_TYPES.includes(
                            selectedType as Exclude<
                              StockMovementType,
                              "REVERSAL"
                            >,
                          )
                        ) {
                          setMovementForm((current) => ({
                            ...current,
                            type: selectedType as Exclude<
                              StockMovementType,
                              "REVERSAL"
                            >,
                          }));
                        }
                      }}
                      className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-amber-500"
                    >
                      {MANUAL_MOVEMENT_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {MOVEMENT_TYPE_LABELS[type]}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-2 text-sm text-zinc-300">
                    {movementForm.type === "ADJUSTMENT"
                      ? "New available stock"
                      : "Movement quantity"}
                    <input
                      type="number"
                      inputMode="decimal"
                      min={movementForm.type === "ADJUSTMENT" ? 0 : undefined}
                      step="any"
                      required
                      value={movementForm.quantity}
                      disabled={movementSubmitting}
                      onChange={(event) =>
                        setMovementForm((current) => ({
                          ...current,
                          quantity: event.target.value,
                        }))
                      }
                      aria-describedby="movement-quantity-help"
                      className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-amber-500"
                    />
                    <span
                      id="movement-quantity-help"
                      className="text-xs text-zinc-500"
                    >
                      {movementForm.type === "ADJUSTMENT"
                        ? `Enter the target available stock in ${material.unit}; zero is allowed.`
                        : `Unit: ${material.unit}`}
                    </span>
                  </label>

                  <label className="flex flex-col gap-2 text-sm text-zinc-300">
                    Reference (optional)
                    <input
                      value={movementForm.referenceNo}
                      disabled={movementSubmitting}
                      maxLength={120}
                      onChange={(event) =>
                        setMovementForm((current) => ({
                          ...current,
                          referenceNo: event.target.value,
                        }))
                      }
                      className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-amber-500"
                    />
                  </label>

                  <label className="flex flex-col gap-2 text-sm text-zinc-300 md:col-span-2 xl:col-span-3">
                    Reason <span className="text-amber-400">Required</span>
                    <input
                      required
                      disabled={movementSubmitting}
                      maxLength={500}
                      value={movementForm.reason}
                      onChange={(event) =>
                        setMovementForm((current) => ({
                          ...current,
                          reason: event.target.value,
                        }))
                      }
                      className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-amber-500"
                    />
                  </label>

                  <label className="flex flex-col gap-2 text-sm text-zinc-300 md:col-span-2 xl:col-span-3">
                    Notes (optional)
                    <textarea
                      rows={3}
                      disabled={movementSubmitting}
                      maxLength={2000}
                      value={movementForm.notes}
                      onChange={(event) =>
                        setMovementForm((current) => ({
                          ...current,
                          notes: event.target.value,
                        }))
                      }
                      className="resize-y rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-amber-500"
                    />
                  </label>
                </div>

                {movementPreview && (
                  <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 px-4 py-3 text-sm">
                    <p className="text-zinc-400">
                      Current: {material.quantity} {material.unit} total ·{" "}
                      {material.remaining} {material.unit} available ·{" "}
                      {material.reserved ?? 0} {material.unit} reserved
                    </p>
                    <p className="mt-1 font-medium text-zinc-200">
                      {movementPreview.total === null ||
                      movementPreview.available === null ||
                      movementPreview.reserved === null
                        ? "After movement: unavailable for this quantity"
                        : `After movement: ${movementPreview.total} ${material.unit} total · ${movementPreview.available} ${material.unit} available · ${movementPreview.reserved} ${material.unit} reserved`}
                    </p>
                    {movementPreview.error && (
                      <p role="alert" className="mt-2 text-sm text-red-300">
                        {movementPreview.error}
                      </p>
                    )}
                  </div>
                )}

                {movementForm.type === "ADJUSTMENT" && (
                  <p className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-3 text-sm text-amber-200">
                    Stock correction sets the available balance to the amount
                    entered; it is not a plus/minus change. The target cannot
                    exceed total quantity minus {material.reserved}{" "}
                    {material.unit} reserved.
                  </p>
                )}

                {(movementForm.type === "OUT" ||
                  movementForm.type === "RESERVATION") && (
                  <p className="rounded-xl border border-zinc-700 bg-zinc-950/60 px-4 py-3 text-sm text-zinc-400">
                    Consumption and reservation require a released lot and a
                    current COA. Current release status:{" "}
                    {material.releaseStatus?.replace(/_/g, " ") ??
                      "Unavailable"}
                    . Available now: {material.remaining} {material.unit}.
                  </p>
                )}

                {movementForm.type === "RELEASE" && (
                  <p className="rounded-xl border border-zinc-700 bg-zinc-950/60 px-4 py-3 text-sm text-zinc-400">
                    Reserved now: {material.reserved} {material.unit}. A release
                    cannot exceed this amount.
                  </p>
                )}

                {movementFormError && (
                  <p
                    role="alert"
                    className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300"
                  >
                    {movementFormError}
                  </p>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={
                      movementSubmitting || Boolean(movementPreview?.error)
                    }
                    aria-busy={movementSubmitting}
                    className="rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-black transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {movementSubmitting ? "Recording…" : "Record movement"}
                  </button>
                </div>
              </form>
            )}
          </section>
        )}

        {canManageStock &&
          (offlineQueue.length > 0 || offlineQueueError || !isOnline) && (
            <section
              aria-labelledby="offline-stock-queue-title"
              className="mb-6 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2
                    id="offline-stock-queue-title"
                    className="text-lg font-semibold text-white"
                  >
                    Çevrimdışı stok işlemleri
                  </h2>
                  <p className="mt-1 max-w-3xl text-sm text-zinc-400">
                    Kayıtlar bu cihazın tarayıcı profilinde şifreli saklanır ve
                    aynı kullanıcı/fabrika oturumuyla gönderilir. Sunucu onayı
                    gelene kadar stok bakiyesi değişmez.
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={`rounded-full border px-3 py-1.5 text-xs ${isOnline ? "border-emerald-800 text-emerald-300" : "border-amber-800 text-amber-300"}`}
                    role="status"
                  >
                    {isOnline ? "Bağlantı var" : "Çevrimdışı"}
                  </span>
                  <button
                    type="button"
                    onClick={() => void syncOfflineQueue()}
                    disabled={
                      !isOnline || offlineSyncing || offlineQueue.length === 0
                    }
                    className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-black disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {offlineSyncing ? "Eşitleniyor…" : "Şimdi eşitle"}
                  </button>
                </div>
              </div>

              {offlineQueueError && (
                <p
                  role="alert"
                  className="mt-4 rounded-lg border border-red-800 bg-red-950/50 p-3 text-sm text-red-300"
                >
                  {offlineQueueError}
                </p>
              )}

              {offlineQueue.length > 0 && (
                <ul className="mt-4 divide-y divide-zinc-800 rounded-xl border border-zinc-800 bg-zinc-950/50">
                  {offlineQueue.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-start justify-between gap-3 p-4"
                    >
                      <div>
                        <p className="text-sm font-medium text-zinc-100">
                          {item.summary}
                        </p>
                        <p className="mt-1 text-xs text-zinc-500">
                          {formatDateTime(item.createdAt)} ·{" "}
                          {item.status === "CONFLICT"
                            ? "Çözüm bekliyor"
                            : "Senkronizasyon bekliyor"}
                        </p>
                        {item.errorMessage && (
                          <p className="mt-2 max-w-3xl text-xs text-amber-300">
                            {item.errorMessage}
                          </p>
                        )}
                      </div>
                      {item.status === "CONFLICT" && (
                        <button
                          type="button"
                          onClick={async () => {
                            const confirmed = window.confirm(
                              "Bu işlem yalnızca cihazdaki kuyruktan silinir; sunucuya önceden ulaştıysa otomatik ters kayıt oluşturulmaz. Yalnızca senkronizasyon sonucunu kontrol ettikten sonra devam et.",
                            );
                            if (!confirmed) return;
                            try {
                              await removeOfflineStockOperation(item.id);
                              await refreshOfflineQueue();
                            } catch (cause) {
                              setOfflineQueueError(
                                cause instanceof Error
                                  ? cause.message
                                  : "Yerel işlem kaldırılamadı.",
                              );
                            }
                          }}
                          className="rounded-lg border border-zinc-700 px-3 py-2 text-xs text-zinc-300 hover:border-red-700 hover:text-red-300"
                        >
                          Yerel kaydı kaldır
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

        <section className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60">
          <div className="border-b border-zinc-800 px-6 py-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <h2 className="text-lg font-semibold">Movement History</h2>
                <p className="mt-1 text-sm text-zinc-500">
                  Search, type and date filters cover the full history for this
                  lot. Counts by type show all movements.
                </p>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                <div className="relative min-w-[220px] flex-1">
                  <input
                    type="search"
                    value={search}
                    maxLength={100}
                    onChange={(event) => {
                      setPage(1);
                      setSearch(event.target.value);
                    }}
                    placeholder="Search reference, reason, notes..."
                    aria-label="Search stock movements"
                    autoComplete="off"
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-sm text-white outline-none transition placeholder:text-zinc-500 hover:border-zinc-600 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10"
                  />
                </div>

                <select
                  value={typeFilter}
                  onChange={(event) => {
                    setPage(1);
                    setTypeFilter(
                      event.target.value as "ALL" | StockMovementType,
                    );
                  }}
                  aria-label="Filter by movement type"
                  className="rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-sm text-zinc-200 outline-none transition hover:border-zinc-600 focus:border-amber-500"
                >
                  {FILTER_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <label className="flex flex-col gap-1 text-xs text-zinc-500">
                  From date
                  <input
                    type="date"
                    value={fromDate}
                    max={toDate || undefined}
                    onChange={(event) => {
                      setPage(1);
                      setFromDate(event.target.value);
                    }}
                    className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-200 outline-none focus:border-amber-500"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs text-zinc-500">
                  To date
                  <input
                    type="date"
                    value={toDate}
                    min={fromDate || undefined}
                    onChange={(event) => {
                      setPage(1);
                      setToDate(event.target.value);
                    }}
                    className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-200 outline-none focus:border-amber-500"
                  />
                </label>
                <button
                  type="button"
                  onClick={clearFilters}
                  disabled={
                    !search &&
                    typeFilter === "ALL" &&
                    !fromDate &&
                    !toDate &&
                    page === 1
                  }
                  className="self-end rounded-xl border border-zinc-700 px-3 py-2 text-sm text-zinc-300 hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Clear filters
                </button>
                <button
                  type="button"
                  onClick={exportMovements}
                  disabled={
                    exporting ||
                    !movementMeta?.total ||
                    search.trim() !== debouncedSearch
                  }
                  aria-live="polite"
                  className="self-end rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-black hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {exporting
                    ? exportProgress?.total
                      ? `Exporting ${exportProgress.completed} of ${exportProgress.total} movements…`
                      : "Preparing export…"
                    : `Export ${movementMeta?.total ?? 0} rows`}
                </button>
              </div>
            </div>
            {exportError && (
              <p role="alert" className="mt-3 text-sm text-red-400">
                {exportError}
              </p>
            )}
          </div>

          {movements.length === 0 &&
            movementMeta?.total === 0 &&
            !search.trim() &&
            typeFilter === "ALL" &&
            !fromDate &&
            !toDate && (
              <div className="px-6 py-16 text-center">
                <p className="text-sm font-medium text-zinc-300">
                  No stock movements yet
                </p>
                <p className="mt-2 text-sm text-zinc-600">
                  Movements will appear here when stock is received, used, or
                  adjusted for this lot.
                </p>
              </div>
            )}

          {movements.length === 0 &&
            movementMeta?.total === 0 &&
            (search.trim() || typeFilter !== "ALL" || fromDate || toDate) && (
              <div className="px-6 py-16 text-center">
                <p className="text-sm font-medium text-zinc-300">
                  No matching movements
                </p>
                <p className="mt-2 text-sm text-zinc-600">
                  Try changing the search, movement type or date range.
                </p>
              </div>
            )}

          {filteredMovements.length > 0 && (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[900px]">
                  <thead>
                    <tr className="border-b border-zinc-800 text-left">
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                        Type
                      </th>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                        Quantity
                      </th>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                        Reference
                      </th>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                        Reason
                      </th>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                        Notes
                      </th>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                        Date
                      </th>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                        Action
                      </th>
                    </tr>
                  </thead>

                  <tbody>
                    {filteredMovements.map((movement) => (
                      <tr
                        key={movement.id}
                        className="border-b border-zinc-800 last:border-0 hover:bg-zinc-800/30"
                      >
                        <td className="px-6 py-5">
                          <span
                            className={`inline-flex rounded-lg border px-2.5 py-1 text-xs font-medium ${MOVEMENT_TYPE_STYLES[movement.type]}`}
                          >
                            {MOVEMENT_TYPE_LABELS[movement.type]}
                          </span>
                        </td>

                        <td className="px-6 py-5">
                          <span className="font-medium text-zinc-100">
                            {movement.quantity}
                          </span>{" "}
                          <span className="text-sm text-zinc-500">
                            {movement.unit}
                          </span>
                        </td>

                        <td className="px-6 py-5 font-mono text-sm text-zinc-300">
                          {displayValue(movement.referenceNo)}
                        </td>

                        <td className="max-w-[220px] break-words whitespace-pre-wrap px-6 py-5 text-sm text-zinc-400">
                          {displayValue(movement.reason)}
                        </td>

                        <td className="max-w-[240px] break-words whitespace-pre-wrap px-6 py-5 text-sm text-zinc-500">
                          {displayValue(movement.notes)}
                        </td>

                        <td className="px-6 py-5 text-sm text-zinc-400">
                          {formatDateTime(movement.movementDate)}
                        </td>
                        <td className="px-6 py-5 text-sm">
                          {movement.reversal ? (
                            <span className="text-zinc-400">
                              Ters kayıt oluşturuldu
                            </span>
                          ) : movement.canReverse && canManageStock ? (
                            <button
                              className="rounded-lg border border-amber-500/40 px-3 py-2 text-amber-200 hover:bg-amber-500/10"
                              onClick={() => {
                                setReversingMovement(movement);
                                setReversalReason("");
                                setReversalError("");
                              }}
                              type="button"
                            >
                              Ters kayıt
                            </button>
                          ) : (
                            <span className="text-zinc-600">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-3 p-4 md:hidden">
                {filteredMovements.map((movement) => (
                  <article
                    key={movement.id}
                    className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span
                        className={`inline-flex rounded-lg border px-2.5 py-1 text-xs font-medium ${MOVEMENT_TYPE_STYLES[movement.type]}`}
                      >
                        {MOVEMENT_TYPE_LABELS[movement.type]}
                      </span>

                      <span className="text-xs text-zinc-500">
                        {formatDateTime(movement.movementDate)}
                      </span>
                    </div>

                    <p className="mt-3 text-base font-semibold text-zinc-100">
                      {movement.quantity}{" "}
                      <span className="text-sm font-normal text-zinc-500">
                        {movement.unit}
                      </span>
                    </p>

                    <dl className="mt-4 space-y-2 text-sm">
                      <div className="flex justify-between gap-4">
                        <dt className="text-zinc-600">Reference</dt>
                        <dd className="min-w-0 max-w-[72%] break-words text-right font-mono text-zinc-300">
                          {displayValue(movement.referenceNo)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt className="text-zinc-600">Reason</dt>
                        <dd className="min-w-0 max-w-[72%] break-words text-right text-zinc-400">
                          {displayValue(movement.reason)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt className="text-zinc-600">Notes</dt>
                        <dd className="min-w-0 max-w-[72%] whitespace-pre-wrap break-words text-right text-zinc-500">
                          {displayValue(movement.notes)}
                        </dd>
                      </div>
                    </dl>
                    {movement.reversal ? (
                      <p className="mt-3 text-xs text-zinc-400">
                        Ters kayıt oluşturuldu ·{" "}
                        {formatDateTime(movement.reversal.createdAt)}
                      </p>
                    ) : movement.canReverse && canManageStock ? (
                      <button
                        className="mt-4 min-h-11 w-full rounded-lg border border-amber-500/40 px-3 py-2 text-amber-200 hover:bg-amber-500/10"
                        onClick={() => {
                          setReversingMovement(movement);
                          setReversalReason("");
                          setReversalError("");
                        }}
                        type="button"
                      >
                        Ters kayıt oluştur
                      </button>
                    ) : null}
                  </article>
                ))}
              </div>
            </>
          )}

          {reversingMovement && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
              role="presentation"
            >
              <form
                aria-labelledby="reverse-movement-title"
                aria-modal="true"
                className="w-full max-w-lg space-y-4 rounded-2xl border border-zinc-700 bg-zinc-900 p-6"
                onSubmit={handleReverseMovement}
                role="dialog"
              >
                <div>
                  <h3
                    className="text-lg font-semibold"
                    id="reverse-movement-title"
                  >
                    Stok hareketini ters kayıtla geri al
                  </h3>
                  <p className="mt-2 text-sm text-zinc-400">
                    {MOVEMENT_TYPE_LABELS[reversingMovement.type]} ·{" "}
                    {reversingMovement.quantity} {reversingMovement.unit}
                  </p>
                  <p className="mt-2 text-sm text-amber-200">
                    Yalnızca en son stok hareketi geri alınabilir. Sonraki
                    hareketler varsa önce onları ters kaydet.
                  </p>
                </div>
                <label className="grid gap-2 text-sm text-zinc-300">
                  Ters kayıt nedeni
                  <textarea
                    autoFocus
                    className="min-h-28 rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-white"
                    maxLength={500}
                    minLength={3}
                    onChange={(event) => setReversalReason(event.target.value)}
                    required
                    value={reversalReason}
                  />
                </label>
                {reversalError && (
                  <p
                    className="rounded-xl border border-rose-900 bg-rose-950/50 p-3 text-sm text-rose-200"
                    role="alert"
                  >
                    {reversalError}
                  </p>
                )}
                <div className="flex justify-end gap-3">
                  <button
                    className="min-h-11 rounded-xl border border-zinc-700 px-4 py-2 text-zinc-200 disabled:opacity-50"
                    disabled={reversalSubmitting}
                    onClick={() => setReversingMovement(null)}
                    type="button"
                  >
                    Vazgeç
                  </button>
                  <button
                    className="min-h-11 rounded-xl bg-amber-500 px-4 py-2 font-semibold text-black disabled:opacity-50"
                    disabled={
                      reversalSubmitting || reversalReason.trim().length < 3
                    }
                    type="submit"
                  >
                    {reversalSubmitting ? "Kaydediliyor…" : "Ters kayıt yap"}
                  </button>
                </div>
              </form>
            </div>
          )}

          {movementMeta && movementMeta.totalPages > 1 && (
            <nav
              aria-label="Stock movement pages"
              className="flex flex-col gap-3 border-t border-zinc-800 px-6 py-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <p
                aria-live="polite"
                aria-atomic="true"
                className="text-sm text-zinc-500"
              >
                Page {movementMeta.page}. Showing{" "}
                {(movementMeta.page - 1) * movementMeta.limit + 1}–
                {Math.min(
                  movementMeta.page * movementMeta.limit,
                  movementMeta.total,
                )}{" "}
                of {movementMeta.total}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!movementMeta.hasPreviousPage || loading}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="px-2 py-2 text-sm text-zinc-500">
                  Page {movementMeta.page} of {movementMeta.totalPages}
                </span>
                <button
                  type="button"
                  disabled={!movementMeta.hasNextPage || loading}
                  onClick={() => setPage((current) => current + 1)}
                  className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </nav>
          )}
        </section>
      </div>
    </div>
  );
}

export default function StockMovementsPage() {
  return (
    <Suspense
      fallback={
        <div
          aria-busy="true"
          className="flex min-h-[60vh] items-center justify-center text-sm text-zinc-500"
          role="status"
        >
          Loading stock movements…
        </div>
      }
    >
      <StockMovementsContent />
    </Suspense>
  );
}
