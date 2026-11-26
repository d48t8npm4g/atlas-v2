"use client";

import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { API_BASE_URL, apiFetch, readApiResponse } from "@/lib/api";
import { getRawMaterialsPaginated } from "@/app/raw-materials/services/rawMaterialService";
import { collectAllPages } from "@/lib/pagination";
import { useCurrentUser } from "@/lib/useCurrentUser";
import { ProductionStages } from "../components/ProductionStages";
import { ProductionBatchCostPanel } from "../components/ProductionBatchCostPanel";
import { ProductionSafetyIncidents } from "../components/ProductionSafetyIncidents";
import {
  formatSignedNumber,
  getProductionOutputVariance,
} from "../outputVariance.mjs";
import {
  isIsoDateTime,
  isProductionBatchSummary,
  type ProductionBatchStatus,
  type ProductionBatchSummary,
} from "../productionBatch";

interface ProductionBatchMaterial {
  id: string;
  quantityUsed: number;
  unit: string;
  createdAt: string;
  rawMaterial: {
    id: string;
    lotNo: string;
    name: string;
    supplier: string;
    warehouse: string;
    quantity: number;
    remaining: number;
    unit: string;
    coaStatus: string;
    analysisStatus: string;
    releaseStatus: string;
  };
}

interface ProductionBatch extends ProductionBatchSummary {
  updatedAt: string;
  materials: ProductionBatchMaterial[];
  finishedProductLot?: {
    id: string;
    lotNo: string;
    productName: string;
    quantityProduced: number;
    unit: string;
    qualityStatus: "QUARANTINE" | "AVAILABLE" | "REJECTED";
    sourceReference: string | null;
    createdAt: string;
    qualityEvents: {
      id: string;
      fromStatus: "QUARANTINE";
      toStatus: "AVAILABLE" | "REJECTED";
      note: string;
      createdAt: string;
      actor: { id: string; name: string | null; email: string };
    }[];
    stockMovements: {
      id: string;
      movementType: "QUALITY_RELEASE" | "SALE" | "RETURN";
      quantity: number;
      unit: string;
      balanceBefore: number;
      balanceAfter: number;
      actorId: string;
      note: string;
      createdAt: string;
    }[];
    salesInvoiceLines?: {
      id: string;
      quantity: number;
      unit: string;
      salesInvoice: {
        id: string;
        invoiceNo: string;
        customerName: string;
        invoiceDate: string;
        status: string;
        postedAt: string | null;
      };
      stockMovement: {
        id: string;
        movementType: string;
        quantity: number;
        balanceBefore: number;
        balanceAfter: number;
        createdAt: string;
      } | null;
      returnLines: {
        id: string;
        quantity: number;
        salesReturn: { id: string; note: string; createdAt: string };
        stockMovement: {
          id: string;
          movementType: string;
          quantity: number;
          balanceBefore: number;
          balanceAfter: number;
          createdAt: string;
        } | null;
      }[];
    }[];
  } | null;
}

interface RawMaterial {
  id: string;
  lotNo: string;
  name: string;
  supplier: string;
  warehouse: string;
  quantity: number;
  remaining: number;
  unit: string;
  coaStatus: string;
  analysisStatus: string;
  releaseStatus: string;
}

const API_URL = API_BASE_URL;

const COA_STATUSES = new Set(["PENDING", "APPROVED", "REJECTED"]);
const ANALYSIS_STATUSES = new Set(["WAITING", "IN_PROGRESS", "COMPLETED"]);
const RELEASE_STATUSES = new Set(["QUARANTINE", "AVAILABLE", "REJECTED"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isFinishedProductQualityEvent(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    value.fromStatus === "QUARANTINE" &&
    (value.toStatus === "AVAILABLE" || value.toStatus === "REJECTED") &&
    typeof value.note === "string" &&
    isIsoDateTime(value.createdAt) &&
    isRecord(value.actor) &&
    typeof value.actor.id === "string" &&
    typeof value.actor.email === "string" &&
    (value.actor.name === null || typeof value.actor.name === "string")
  );
}

function isFinishedProductStockMovement(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    ["QUALITY_RELEASE", "SALE", "RETURN"].includes(
      String(value.movementType),
    ) &&
    isNonNegativeFinite(value.quantity) &&
    value.quantity > 0 &&
    typeof value.unit === "string" &&
    isNonNegativeFinite(value.balanceBefore) &&
    isNonNegativeFinite(value.balanceAfter) &&
    typeof value.actorId === "string" &&
    typeof value.note === "string" &&
    isIsoDateTime(value.createdAt)
  );
}

function isTraceabilityStockMovement(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.movementType === "string" &&
    isNonNegativeFinite(value.quantity) &&
    isNonNegativeFinite(value.balanceBefore) &&
    isNonNegativeFinite(value.balanceAfter) &&
    isIsoDateTime(value.createdAt)
  );
}

function isFinishedProductSaleLine(value: unknown): boolean {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    !isNonNegativeFinite(value.quantity) ||
    typeof value.unit !== "string" ||
    !isRecord(value.salesInvoice) ||
    typeof value.salesInvoice.id !== "string" ||
    typeof value.salesInvoice.invoiceNo !== "string" ||
    typeof value.salesInvoice.customerName !== "string" ||
    !isIsoDateTime(value.salesInvoice.invoiceDate) ||
    typeof value.salesInvoice.status !== "string" ||
    !(
      value.salesInvoice.postedAt === null ||
      isIsoDateTime(value.salesInvoice.postedAt)
    ) ||
    !(
      value.stockMovement === null ||
      isTraceabilityStockMovement(value.stockMovement)
    ) ||
    !Array.isArray(value.returnLines)
  ) {
    return false;
  }
  return value.returnLines.every(
    (line) =>
      isRecord(line) &&
      typeof line.id === "string" &&
      isNonNegativeFinite(line.quantity) &&
      isRecord(line.salesReturn) &&
      typeof line.salesReturn.id === "string" &&
      typeof line.salesReturn.note === "string" &&
      isIsoDateTime(line.salesReturn.createdAt) &&
      (line.stockMovement === null ||
        isTraceabilityStockMovement(line.stockMovement)),
  );
}

function isProductionBatchDetail(value: unknown): value is ProductionBatch {
  if (
    !isRecord(value) ||
    !isProductionBatchSummary(value) ||
    !isIsoDateTime(value.updatedAt) ||
    !Array.isArray(value.materials)
  ) {
    return false;
  }

  if (
    value.finishedProductLot !== undefined &&
    value.finishedProductLot !== null &&
    (!isRecord(value.finishedProductLot) ||
      typeof value.finishedProductLot.id !== "string" ||
      typeof value.finishedProductLot.lotNo !== "string" ||
      typeof value.finishedProductLot.productName !== "string" ||
      !isNonNegativeFinite(value.finishedProductLot.quantityProduced) ||
      value.finishedProductLot.quantityProduced <= 0 ||
      typeof value.finishedProductLot.unit !== "string" ||
      !["QUARANTINE", "AVAILABLE", "REJECTED"].includes(
        String(value.finishedProductLot.qualityStatus),
      ) ||
      !(
        value.finishedProductLot.sourceReference === null ||
        typeof value.finishedProductLot.sourceReference === "string"
      ) ||
      !isIsoDateTime(value.finishedProductLot.createdAt) ||
      !Array.isArray(value.finishedProductLot.qualityEvents) ||
      !value.finishedProductLot.qualityEvents.every(
        isFinishedProductQualityEvent,
      ) ||
      !Array.isArray(value.finishedProductLot.stockMovements) ||
      !value.finishedProductLot.stockMovements.every(
        isFinishedProductStockMovement,
      ) ||
      (value.finishedProductLot.salesInvoiceLines !== undefined &&
        (!Array.isArray(value.finishedProductLot.salesInvoiceLines) ||
          !value.finishedProductLot.salesInvoiceLines.every(
            isFinishedProductSaleLine,
          ))))
  ) {
    return false;
  }

  const materialIds = new Set<string>();
  const rawMaterialIds = new Set<string>();
  return value.materials.every((material) => {
    if (
      !isRecord(material) ||
      typeof material.id !== "string" ||
      material.id.trim().length === 0 ||
      !isNonNegativeFinite(material.quantityUsed) ||
      typeof material.unit !== "string" ||
      !isIsoDateTime(material.createdAt) ||
      !isRecord(material.rawMaterial)
    ) {
      return false;
    }

    const rawMaterial = material.rawMaterial;
    if (
      typeof rawMaterial.id !== "string" ||
      rawMaterial.id.trim().length === 0
    ) {
      return false;
    }
    if (materialIds.has(material.id) || rawMaterialIds.has(rawMaterial.id)) {
      return false;
    }
    materialIds.add(material.id);
    rawMaterialIds.add(rawMaterial.id);
    return (
      typeof rawMaterial.lotNo === "string" &&
      rawMaterial.lotNo.trim().length > 0 &&
      typeof rawMaterial.name === "string" &&
      rawMaterial.name.trim().length > 0 &&
      typeof rawMaterial.supplier === "string" &&
      typeof rawMaterial.warehouse === "string" &&
      isNonNegativeFinite(rawMaterial.quantity) &&
      isNonNegativeFinite(rawMaterial.remaining) &&
      typeof rawMaterial.unit === "string" &&
      typeof rawMaterial.coaStatus === "string" &&
      COA_STATUSES.has(rawMaterial.coaStatus) &&
      typeof rawMaterial.analysisStatus === "string" &&
      ANALYSIS_STATUSES.has(rawMaterial.analysisStatus) &&
      typeof rawMaterial.releaseStatus === "string" &&
      RELEASE_STATUSES.has(rawMaterial.releaseStatus)
    );
  });
}

interface MaterialActionStock {
  previousRemaining: number;
  newRemaining: number;
  used?: number;
  restored?: number;
}

type MaterialActionResult =
  | { success: true; message: string; stock: MaterialActionStock }
  | {
      id: string;
      quantityUsed: number;
      unit: string;
      rawMaterial: { id: string };
      productionBatch: { id: string };
      stock: MaterialActionStock;
    };

function isMaterialActionResult(value: unknown): value is MaterialActionResult {
  if (!isRecord(value) || !isRecord(value.stock)) return false;
  const stock = value.stock;
  const hasValidBalances =
    isNonNegativeFinite(stock.previousRemaining) &&
    isNonNegativeFinite(stock.newRemaining);
  const hasValidMovement =
    (isNonNegativeFinite(stock.used) && stock.used > 0) ||
    (isNonNegativeFinite(stock.restored) && stock.restored > 0);

  if (!hasValidBalances || !hasValidMovement) return false;

  if (value.success === true) {
    return typeof value.message === "string" && value.message.trim().length > 0;
  }

  return (
    typeof value.id === "string" &&
    value.id.trim().length > 0 &&
    isNonNegativeFinite(value.quantityUsed) &&
    value.quantityUsed > 0 &&
    typeof value.unit === "string" &&
    value.unit.trim().length > 0 &&
    isRecord(value.rawMaterial) &&
    typeof value.rawMaterial.id === "string" &&
    isRecord(value.productionBatch) &&
    typeof value.productionBatch.id === "string" &&
    isNonNegativeFinite(stock.used) &&
    stock.used > 0
  );
}

function getStatusClass(status: ProductionBatchStatus) {
  switch (status) {
    case "COMPLETED":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-400";

    case "IN_PROGRESS":
      return "border-blue-500/30 bg-blue-500/10 text-blue-400";

    case "CANCELLED":
      return "border-red-500/30 bg-red-500/10 text-red-400";

    default:
      return "border-yellow-500/30 bg-yellow-500/10 text-yellow-400";
  }
}

function formatStatus(status: ProductionBatchStatus) {
  return status.replace("_", " ");
}

function getReleaseStatusClass(status: string) {
  switch (status) {
    case "AVAILABLE":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-400";
    case "QUARANTINE":
      return "border-amber-500/30 bg-amber-500/10 text-amber-300";
    case "REJECTED":
      return "border-red-500/30 bg-red-500/10 text-red-300";
    default:
      return "border-zinc-700 bg-zinc-800 text-zinc-400";
  }
}

export default function ProductionBatchDetailPage() {
  const params = useParams();
  const router = useRouter();
  const { canManageProduction, canApproveQuality, isAdmin, role } =
    useCurrentUser();

  const id = params.id as string;

  const [batch, setBatch] = useState<ProductionBatch | null>(null);
  const [rawMaterials, setRawMaterials] = useState<RawMaterial[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadingMaterials, setLoadingMaterials] = useState(false);
  const [addingMaterial, setAddingMaterial] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [savingQualityDecision, setSavingQualityDecision] = useState(false);
  const [removingMaterialId, setRemovingMaterialId] = useState<string | null>(
    null,
  );

  const [error, setError] = useState<string | null>(null);
  const [materialError, setMaterialError] = useState<string | null>(null);
  const [materialSuccess, setMaterialSuccess] = useState("");
  const [qualityDecisionNote, setQualityDecisionNote] = useState("");

  const [showAddMaterial, setShowAddMaterial] = useState(false);
  const [selectedRawMaterialId, setSelectedRawMaterialId] = useState("");
  const [quantityUsed, setQuantityUsed] = useState("");

  // Complete Batch state
  const [showCompleteBatch, setShowCompleteBatch] = useState(false);
  const [actualQuantity, setActualQuantity] = useState("");
  const [actualQuantityUnit, setActualQuantityUnit] = useState("");
  const [actualQuantitySourceRef, setActualQuantitySourceRef] = useState("");
  const mutationInFlightRef = useRef(false);
  const batchLoadControllerRef = useRef<AbortController | null>(null);
  const rawMaterialsLoadControllerRef = useRef<AbortController | null>(null);

  const loadBatch = useCallback(async () => {
    batchLoadControllerRef.current?.abort();
    const controller = new AbortController();
    batchLoadControllerRef.current = controller;
    try {
      setLoading(true);
      setError(null);

      const response = await apiFetch(
        API_URL + "/production-batches/" + encodeURIComponent(id),
        {
          cache: "no-store",
          signal: controller.signal,
        },
      );

      const data = await readApiResponse(
        response,
        "Load production batch",
        isProductionBatchDetail,
      );
      controller.signal.throwIfAborted();
      setBatch(data);
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(
        err instanceof Error ? err.message : "An unexpected error occurred.",
      );
    } finally {
      if (batchLoadControllerRef.current === controller) {
        batchLoadControllerRef.current = null;
        setLoading(false);
      }
    }
  }, [id]);

  async function loadRawMaterials(excludedMaterialIds?: string[]) {
    rawMaterialsLoadControllerRef.current?.abort();
    const controller = new AbortController();
    rawMaterialsLoadControllerRef.current = controller;
    try {
      setLoadingMaterials(true);
      setMaterialError(null);
      setRawMaterials([]);
      const excludedIds = new Set(
        excludedMaterialIds ??
          batch?.materials.map((material) => material.rawMaterial.id) ??
          [],
      );

      const pageParams = { releaseStatus: "AVAILABLE", limit: 100 };
      const firstPage = await getRawMaterialsPaginated(
        { ...pageParams, page: 1 },
        { signal: controller.signal },
      );
      const materials = await collectAllPages(
        firstPage,
        (requestedPage, signal) =>
          getRawMaterialsPaginated(
            { ...pageParams, page: requestedPage },
            { signal },
          ),
        undefined,
        controller.signal,
      );

      controller.signal.throwIfAborted();
      const availableMaterials: RawMaterial[] = materials
        .filter(
          (material) =>
            !excludedIds.has(material.id) &&
            material.releaseStatus === "AVAILABLE" &&
            material.remaining > 0,
        )
        .map((material) => ({
          id: material.id,
          lotNo: material.lotNo,
          name: material.name,
          supplier: material.supplier,
          warehouse: material.warehouse,
          quantity: material.quantity,
          remaining: material.remaining,
          unit: material.unit,
          coaStatus: material.coaStatus,
          analysisStatus: material.analysisStatus,
          releaseStatus: "AVAILABLE",
        }));
      setRawMaterials(availableMaterials);
    } catch (err) {
      if (controller.signal.aborted) return;
      setMaterialError(
        err instanceof Error
          ? err.message
          : "Raw materials could not be loaded.",
      );
    } finally {
      if (rawMaterialsLoadControllerRef.current === controller) {
        rawMaterialsLoadControllerRef.current = null;
        setLoadingMaterials(false);
      }
    }
  }

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      if (id) void loadBatch();
    }, 0);
    return () => {
      window.clearTimeout(timeout);
      batchLoadControllerRef.current?.abort();
      batchLoadControllerRef.current = null;
      rawMaterialsLoadControllerRef.current?.abort();
      rawMaterialsLoadControllerRef.current = null;
    };
  }, [id, loadBatch]);

  async function updateStatus(status: ProductionBatchStatus) {
    if (
      !batch ||
      mutationInFlightRef.current ||
      updatingStatus ||
      addingMaterial ||
      removingMaterialId !== null
    ) {
      return;
    }

    try {
      mutationInFlightRef.current = true;
      setUpdatingStatus(true);
      setError(null);

      const response = await apiFetch(
        API_URL + "/production-batches/" + batch.id + "/status",
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            status,
          }),
        },
      );

      await readApiResponse(
        response,
        "Update production batch status",
        isProductionBatchSummary,
      );

      await loadBatch();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Status update failed.");
    } finally {
      setUpdatingStatus(false);
      mutationInFlightRef.current = false;
    }
  }

  function requestCancelBatch() {
    if (!batch) return;
    const returnInstruction = isAdmin
      ? "Remove any unused lot from this batch before cancelling if it should be returned to stock."
      : "Ask an administrator to remove any unused lot before cancelling if it should be returned to stock.";
    const materialWarning =
      batch.materials.length > 0
        ? `\n\n${batch.materials.length} recorded material lot${batch.materials.length === 1 ? "" : "s"} will remain deducted from inventory. ${returnInstruction}`
        : "";
    if (
      window.confirm(
        `Cancel production batch ${batch.batchNo}? This only changes the batch status and does not restore stock.${materialWarning}`,
      )
    ) {
      void updateStatus("CANCELLED");
    }
  }

  function openAddMaterial() {
    setMaterialError(null);
    setMaterialSuccess("");
    setSelectedRawMaterialId("");
    setQuantityUsed("");
    setShowAddMaterial(true);

    loadRawMaterials();
  }

  function closeAddMaterial() {
    if (addingMaterial) {
      return;
    }

    setShowAddMaterial(false);
    setMaterialError(null);
    setMaterialSuccess("");
    setSelectedRawMaterialId("");
    setQuantityUsed("");
  }

  async function addMaterial(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      mutationInFlightRef.current ||
      addingMaterial ||
      updatingStatus ||
      removingMaterialId !== null
    )
      return;
    if (!batch) {
      return;
    }

    setMaterialError(null);
    setMaterialSuccess("");

    if (!selectedRawMaterialId) {
      setMaterialError("Please select a raw material.");
      return;
    }

    const quantity = Number(quantityUsed);

    if (!Number.isFinite(quantity) || quantity <= 0) {
      setMaterialError("Quantity used must be greater than zero.");
      return;
    }

    const selectedMaterial = rawMaterials.find(
      (material) => material.id === selectedRawMaterialId,
    );

    if (!selectedMaterial) {
      setMaterialError("Selected raw material could not be found.");
      return;
    }

    if (quantity > Number(selectedMaterial.remaining)) {
      setMaterialError(
        "Quantity exceeds the available stock of the selected material.",
      );
      return;
    }

    try {
      mutationInFlightRef.current = true;
      setAddingMaterial(true);

      const response = await apiFetch(
        API_URL + "/production-batches/" + batch.id + "/materials",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            rawMaterialId: selectedRawMaterialId,
            quantityUsed: quantity,
            unit: selectedMaterial.unit,
          }),
        },
      );

      await readApiResponse(
        response,
        "Add raw material to production batch",
        isMaterialActionResult,
      );

      setMaterialSuccess("Raw material added successfully.");
      setSelectedRawMaterialId("");
      setQuantityUsed("");
      const excludedMaterialIds = [
        ...batch.materials.map((material) => material.rawMaterial.id),
        selectedRawMaterialId,
      ];

      await loadBatch();
      await loadRawMaterials(excludedMaterialIds);
    } catch (err) {
      setMaterialError(
        err instanceof Error ? err.message : "Raw material could not be added.",
      );
    } finally {
      setAddingMaterial(false);
      mutationInFlightRef.current = false;
    }
  }

  async function removeMaterial(materialId: string) {
    if (!batch) {
      return;
    }

    if (
      mutationInFlightRef.current ||
      removingMaterialId !== null ||
      addingMaterial ||
      updatingStatus
    ) {
      return;
    }

    if (batch.status === "COMPLETED" || batch.status === "CANCELLED") {
      setMaterialError(
        "Materials cannot be removed from a completed or cancelled batch.",
      );
      return;
    }

    const material = batch.materials.find((item) => item.id === materialId);

    if (!material) {
      return;
    }

    const confirmed = window.confirm(
      `Remove lot ${material.rawMaterial.lotNo} from batch ${batch.batchNo}? ${material.quantityUsed} ${material.unit} will be returned to the lot's inventory and recorded as a stock-in movement.`,
    );

    if (!confirmed) {
      return;
    }

    try {
      mutationInFlightRef.current = true;
      setRemovingMaterialId(materialId);
      setMaterialError(null);
      setMaterialSuccess("");

      const response = await apiFetch(
        API_URL +
          "/production-batches/" +
          batch.id +
          "/materials/" +
          material.rawMaterial.id,
        {
          method: "DELETE",
        },
      );

      await readApiResponse(
        response,
        "Remove raw material from production batch",
        isMaterialActionResult,
      );

      setMaterialSuccess("Raw material removed successfully.");
      const excludedMaterialIds = batch.materials
        .filter((item) => item.id !== materialId)
        .map((item) => item.rawMaterial.id);

      await loadBatch();
      await loadRawMaterials(excludedMaterialIds);
    } catch (err) {
      setMaterialError(
        err instanceof Error
          ? err.message
          : "Raw material could not be removed.",
      );
    } finally {
      setRemovingMaterialId(null);
      mutationInFlightRef.current = false;
    }
  }

  // ---------------------------------------------------------
  // COMPLETE BATCH
  // ---------------------------------------------------------

  function openCompleteBatch() {
    setError(null);
    setActualQuantity("");
    setActualQuantityUnit(batch?.unit ?? "");
    setActualQuantitySourceRef("");
    setShowCompleteBatch(true);
  }

  function closeCompleteBatch() {
    if (updatingStatus) {
      return;
    }

    setShowCompleteBatch(false);
    setActualQuantity("");
    setActualQuantityUnit("");
    setActualQuantitySourceRef("");
  }

  async function completeBatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      mutationInFlightRef.current ||
      updatingStatus ||
      addingMaterial ||
      removingMaterialId !== null
    )
      return;
    if (!batch) {
      return;
    }

    const isRecordingMissingOutput =
      batch.status === "COMPLETED" && batch.actualQuantity === null;
    const quantity = Number(actualQuantity);
    const outputUnit = actualQuantityUnit.trim() || batch.unit?.trim() || "";
    const sourceReference = actualQuantitySourceRef.trim();

    if (!Number.isFinite(quantity) || quantity <= 0) {
      setError(
        isRecordingMissingOutput
          ? "Actual quantity must be greater than zero."
          : "Actual quantity must be greater than zero when completing a production batch.",
      );
      return;
    }

    if (!outputUnit) {
      setError("Enter the finished product unit before recording the output.");
      return;
    }
    if (
      batch.unit &&
      batch.unit.trim().toLocaleLowerCase("en-US") !==
        outputUnit.toLocaleLowerCase("en-US")
    ) {
      setError("Finished product unit must match the production batch unit.");
      return;
    }

    if (isRecordingMissingOutput && !sourceReference) {
      setError(
        "Enter the source record reference used to verify this quantity.",
      );
      return;
    }

    if (
      isRecordingMissingOutput &&
      !window.confirm(
        `Record ${quantity} ${outputUnit} as the actual output for batch ${batch.batchNo}, based on "${sourceReference}"? This value can only be recorded once.`,
      )
    ) {
      return;
    }

    try {
      mutationInFlightRef.current = true;
      setUpdatingStatus(true);
      setError(null);

      const response = await apiFetch(
        API_URL + "/production-batches/" + batch.id + "/status",
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            status: "COMPLETED",
            actualQuantity: quantity,
            actualQuantityUnit: outputUnit,
            ...(isRecordingMissingOutput
              ? { actualQuantitySourceRef: sourceReference }
              : {}),
          }),
        },
      );

      await readApiResponse(
        response,
        isRecordingMissingOutput
          ? "Record missing production output"
          : "Complete production batch",
        isProductionBatchSummary,
      );

      setShowCompleteBatch(false);
      setActualQuantity("");
      setActualQuantityUnit("");
      setActualQuantitySourceRef("");

      await loadBatch();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isRecordingMissingOutput
            ? "The missing output could not be recorded."
            : "Production batch could not be completed.",
      );
    } finally {
      setUpdatingStatus(false);
      mutationInFlightRef.current = false;
    }
  }

  async function decideFinishedProductQuality(
    qualityStatus: "AVAILABLE" | "REJECTED",
  ) {
    if (
      !batch?.finishedProductLot ||
      !canApproveQuality ||
      mutationInFlightRef.current
    ) {
      return;
    }
    const note = qualityDecisionNote.trim();
    if (!note) {
      setError("Enter the quality decision reason before saving.");
      return;
    }
    const decisionLabel = qualityStatus === "AVAILABLE" ? "release" : "reject";
    if (
      !window.confirm(
        `Do you want to ${decisionLabel} finished product lot ${batch.finishedProductLot.lotNo}? This quality decision is recorded permanently.`,
      )
    ) {
      return;
    }

    try {
      mutationInFlightRef.current = true;
      setSavingQualityDecision(true);
      setError(null);
      const response = await apiFetch(
        `${API_URL}/production-batches/${encodeURIComponent(batch.id)}/finished-product-lot/quality-decision`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ qualityStatus, note }),
        },
      );
      await readApiResponse(
        response,
        "Save finished product quality decision",
        isRecord,
      );
      setQualityDecisionNote("");
      await loadBatch();
    } catch (decisionError) {
      setError(
        decisionError instanceof Error
          ? decisionError.message
          : "The finished product quality decision could not be saved.",
      );
    } finally {
      setSavingQualityDecision(false);
      mutationInFlightRef.current = false;
    }
  }

  const waitingForCurrentBatch =
    loading || (Boolean(id) && batch !== null && batch.id !== id);

  if (waitingForCurrentBatch) {
    return (
      <div className="text-white">
        <div className="mx-auto max-w-[1400px]">
          <p className="text-sm text-zinc-500">Loading production batch...</p>
        </div>
      </div>
    );
  }

  if (error && !batch) {
    return (
      <div className="text-white">
        <div className="mx-auto max-w-[1400px]">
          <button
            type="button"
            onClick={() => router.push("/production")}
            className="mb-6 text-sm text-zinc-400 hover:text-white"
          >
            ← Back to Production
          </button>

          <div
            role="alert"
            className="rounded-2xl border border-red-500/20 bg-red-500/5 p-6"
          >
            <p className="text-red-400">{error}</p>
            <button
              type="button"
              onClick={() => void loadBatch()}
              className="mt-4 rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-200 transition hover:border-amber-400 hover:text-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!batch) {
    return null;
  }

  const canAddMaterial =
    canManageProduction &&
    (batch.status === "PLANNED" || batch.status === "IN_PROGRESS");
  const batchActionInProgress =
    updatingStatus ||
    savingQualityDecision ||
    addingMaterial ||
    removingMaterialId !== null;
  const isMissingActualOutput =
    batch.status === "COMPLETED" && batch.actualQuantity === null;
  const canShowOutputForm =
    canManageProduction &&
    showCompleteBatch &&
    (batch.status === "IN_PROGRESS" || isMissingActualOutput);
  const canRemoveMaterial =
    isAdmin && batch.status !== "COMPLETED" && batch.status !== "CANCELLED";
  const selectedRawMaterial = rawMaterials.find(
    (material) => material.id === selectedRawMaterialId,
  );
  const requestedQuantity = quantityUsed.trim()
    ? Number(quantityUsed)
    : Number.NaN;
  const quantityExceedsAvailable = Boolean(
    selectedRawMaterial &&
    Number.isFinite(requestedQuantity) &&
    requestedQuantity > Number(selectedRawMaterial.remaining),
  );
  const actualQuantityValue = actualQuantity.trim()
    ? Number(actualQuantity)
    : null;
  const outputVariance = getProductionOutputVariance(
    batch.plannedQuantity,
    actualQuantityValue,
  );
  const recordedOutputVariance = getProductionOutputVariance(
    batch.plannedQuantity,
    batch.actualQuantity,
  );

  return (
    <div className="text-white">
      <div className="mx-auto max-w-[1400px]">
        {/* BACK */}
        <button
          type="button"
          onClick={() => router.push("/production")}
          className="mb-6 text-sm text-zinc-400 transition hover:text-white"
        >
          ← Back to Production
        </button>

        {/* HEADER */}
        <div className="mb-8 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <h1 className="text-3xl font-semibold">{batch.batchNo}</h1>

              <span
                className={
                  "rounded-full border px-3 py-1.5 text-xs font-medium " +
                  getStatusClass(batch.status)
                }
              >
                {formatStatus(batch.status)}
              </span>
            </div>

            <p className="text-lg font-medium text-zinc-200">
              {batch.productName}
            </p>

            <p className="mt-1 text-sm text-zinc-500">
              Production batch details and material consumption.
            </p>
          </div>

          {canManageProduction && (
            <div className="flex flex-wrap gap-2">
              {/* START PRODUCTION */}
              {batch.status === "PLANNED" && (
                <button
                  type="button"
                  disabled={batchActionInProgress}
                  onClick={() => updateStatus("IN_PROGRESS")}
                  className="rounded-xl bg-blue-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {updatingStatus ? "Starting..." : "Start Production"}
                </button>
              )}

              {/* COMPLETE BATCH */}
              {batch.status === "IN_PROGRESS" && (
                <button
                  type="button"
                  disabled={batchActionInProgress}
                  onClick={openCompleteBatch}
                  className="rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Complete Batch
                </button>
              )}

              {isMissingActualOutput && (
                <button
                  type="button"
                  disabled={batchActionInProgress}
                  onClick={openCompleteBatch}
                  className="rounded-xl border border-amber-500/30 px-4 py-2.5 text-sm font-semibold text-amber-300 transition hover:bg-amber-500/10 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Record Actual Output
                </button>
              )}

              {/* CANCEL */}
              {batch.status !== "COMPLETED" && batch.status !== "CANCELLED" && (
                <button
                  type="button"
                  disabled={batchActionInProgress}
                  onClick={requestCancelBatch}
                  className="rounded-xl border border-red-500/30 px-4 py-2.5 text-sm font-medium text-red-400 transition hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Cancel
                </button>
              )}
            </div>
          )}
        </div>

        {/* ERROR */}
        {error && (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-red-500/20 bg-red-500/5 p-4"
          >
            <p className="text-sm text-red-400">{error}</p>
          </div>
        )}

        <ProductionStages batchId={batch.id} batchStatus={batch.status} />

        <ProductionSafetyIncidents
          batchId={batch.id}
          batchStatus={batch.status}
        />

        {(role === "ADMIN" || role === "RESPONSIBLE_MANAGER") && (
          <ProductionBatchCostPanel
            batchId={batch.id}
            batchStatus={batch.status}
            canManageCosts={role === "ADMIN" || role === "RESPONSIBLE_MANAGER"}
          />
        )}

        {batch.finishedProductLot && (
          <section className="mb-6 rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-5 md:p-6">
            <h2 className="text-lg font-semibold text-white">
              Bitmiş ürün lotu ve izlenebilirlik
            </h2>
            <p className="mt-1 text-sm text-zinc-400">
              Bu çıktı lotu üretim partisine ve aşağıdaki tüketilen hammadde
              lotlarına bağlıdır.
            </p>
            <dl className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4">
              <div>
                <dt className="text-xs text-zinc-500">Bitmiş ürün lotu</dt>
                <dd className="mt-1 font-mono text-sm font-semibold text-emerald-200">
                  {batch.finishedProductLot.lotNo}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-zinc-500">Ürün / miktar</dt>
                <dd className="mt-1 text-sm text-zinc-200">
                  {batch.finishedProductLot.productName} ·{" "}
                  {batch.finishedProductLot.quantityProduced}{" "}
                  {batch.finishedProductLot.unit}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-zinc-500">Kalite durumu</dt>
                <dd className="mt-1 text-sm font-medium text-amber-200">
                  {batch.finishedProductLot.qualityStatus === "QUARANTINE"
                    ? "Kalite serbest bırakması bekleniyor"
                    : batch.finishedProductLot.qualityStatus === "AVAILABLE"
                      ? "Serbest bırakıldı"
                      : "Reddedildi"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-zinc-500">Kullanılabilir stok</dt>
                <dd className="mt-1 text-sm font-medium text-emerald-200">
                  {(
                    batch.finishedProductLot.stockMovements[0]?.balanceAfter ??
                    0
                  ).toLocaleString("tr-TR")}{" "}
                  {batch.finishedProductLot.unit}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-zinc-500">Doğrulama kaynağı</dt>
                <dd className="mt-1 text-sm text-zinc-200">
                  {batch.finishedProductLot.sourceReference ??
                    "Üretim tamamlanma kaydı"}
                </dd>
              </div>
            </dl>
            {batch.finishedProductLot.qualityStatus === "QUARANTINE" &&
              canApproveQuality && (
                <div className="mt-5 border-t border-zinc-800 pt-4">
                  <label
                    htmlFor="finished-product-quality-note"
                    className="mb-2 block text-sm font-medium text-zinc-300"
                  >
                    Kalite karar gerekçesi
                  </label>
                  <textarea
                    id="finished-product-quality-note"
                    value={qualityDecisionNote}
                    onChange={(event) =>
                      setQualityDecisionNote(event.target.value)
                    }
                    required
                    maxLength={500}
                    rows={2}
                    disabled={batchActionInProgress}
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white md:max-w-2xl"
                  />
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void decideFinishedProductQuality("AVAILABLE")
                      }
                      disabled={
                        batchActionInProgress || !qualityDecisionNote.trim()
                      }
                      className="min-h-11 rounded-lg bg-emerald-500 px-4 text-sm font-semibold text-black disabled:opacity-50"
                    >
                      Kalite onayı ver
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void decideFinishedProductQuality("REJECTED")
                      }
                      disabled={
                        batchActionInProgress || !qualityDecisionNote.trim()
                      }
                      className="min-h-11 rounded-lg border border-red-500/40 px-4 text-sm font-semibold text-red-200 disabled:opacity-50"
                    >
                      Lotu reddet
                    </button>
                  </div>
                </div>
              )}
            {batch.finishedProductLot.qualityEvents.length > 0 && (
              <details className="mt-4 border-t border-zinc-800 pt-3">
                <summary className="cursor-pointer text-sm text-zinc-300">
                  Kalite karar geçmişi (
                  {batch.finishedProductLot.qualityEvents.length})
                </summary>
                <ol className="mt-3 space-y-2">
                  {batch.finishedProductLot.qualityEvents.map((event) => (
                    <li
                      key={event.id}
                      className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-zinc-400"
                    >
                      <time dateTime={event.createdAt}>
                        {new Date(event.createdAt).toLocaleString("tr-TR")}
                      </time>
                      <span className="text-zinc-200">
                        {event.toStatus === "AVAILABLE"
                          ? "Kalite onayı"
                          : "Lot reddedildi"}
                      </span>
                      <span>{event.actor.name ?? event.actor.email}</span>
                      <span>{event.note}</span>
                    </li>
                  ))}
                </ol>
              </details>
            )}
            {(batch.finishedProductLot.salesInvoiceLines?.length ?? 0) > 0 ? (
              <details className="mt-4 border-t border-zinc-800 pt-3">
                <summary className="cursor-pointer text-sm text-zinc-300">
                  Satış ve iade izleri (
                  {batch.finishedProductLot.salesInvoiceLines?.length ?? 0})
                </summary>
                <ol className="mt-3 space-y-3">
                  {batch.finishedProductLot.salesInvoiceLines?.map(
                    (saleLine) => (
                      <li
                        key={saleLine.id}
                        className="rounded-lg border border-zinc-800 bg-zinc-950/50 p-3 text-xs text-zinc-300"
                      >
                        <p className="font-medium text-white">
                          Fatura {saleLine.salesInvoice.invoiceNo} ·{" "}
                          {saleLine.salesInvoice.status} ·{" "}
                          {saleLine.salesInvoice.customerName}
                        </p>
                        <p className="mt-1">
                          Satış: {saleLine.quantity.toLocaleString("tr-TR")}{" "}
                          {saleLine.unit}
                          {saleLine.stockMovement &&
                            ` · stok ${saleLine.stockMovement.balanceBefore} → ${saleLine.stockMovement.balanceAfter} ${saleLine.unit}`}
                          {saleLine.salesInvoice.postedAt &&
                            ` · kesinleşme ${new Date(saleLine.salesInvoice.postedAt).toLocaleString("tr-TR")}`}
                        </p>
                        {saleLine.returnLines.map((returnLine) => (
                          <p
                            key={returnLine.id}
                            className="mt-2 text-amber-200"
                          >
                            İade: {returnLine.quantity.toLocaleString("tr-TR")}{" "}
                            {saleLine.unit} · {returnLine.salesReturn.note}
                            {returnLine.stockMovement &&
                              ` · stok ${returnLine.stockMovement.balanceBefore} → ${returnLine.stockMovement.balanceAfter} ${saleLine.unit}`}
                          </p>
                        ))}
                      </li>
                    ),
                  )}
                </ol>
              </details>
            ) : (
              <p className="mt-4 border-t border-zinc-800 pt-3 text-xs text-zinc-500">
                Bu bitmiş ürün lotuna bağlı satış veya iade kaydı yok.
              </p>
            )}
          </section>
        )}

        {/* COMPLETE BATCH FORM */}
        {canShowOutputForm && (
          <div className="mb-6 rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-6">
            <div className="mb-5">
              <h2 className="text-lg font-semibold text-white">
                {isMissingActualOutput
                  ? "Record Missing Actual Output"
                  : "Complete Production Batch"}
              </h2>

              <p className="mt-1 text-sm text-zinc-400">
                {isMissingActualOutput
                  ? "Enter the quantity from the original production record. The completed status and completion date will be preserved."
                  : "Enter the actual quantity produced before completing this batch."}
              </p>
            </div>

            <form className="max-w-md" onSubmit={completeBatch}>
              <label
                htmlFor="actual-quantity"
                className="mb-2 block text-sm font-medium text-zinc-300"
              >
                Actual Quantity
              </label>

              <div className="flex gap-3">
                <input
                  id="actual-quantity"
                  type="number"
                  min="0.0000001"
                  step="any"
                  value={actualQuantity}
                  onChange={(e) => setActualQuantity(e.target.value)}
                  required
                  placeholder={
                    batch.plannedQuantity
                      ? String(batch.plannedQuantity)
                      : "e.g. 485"
                  }
                  disabled={batchActionInProgress}
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-white outline-none transition placeholder:text-zinc-600 focus:border-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
                />

                {batch.unit ? (
                  <div className="flex items-center rounded-xl border border-zinc-700 bg-zinc-900 px-4 text-sm text-zinc-400">
                    {batch.unit}
                  </div>
                ) : (
                  <label className="min-w-28 text-xs text-zinc-400">
                    Unit
                    <input
                      id="actual-quantity-unit"
                      value={actualQuantityUnit}
                      onChange={(event) =>
                        setActualQuantityUnit(event.target.value)
                      }
                      required
                      maxLength={24}
                      disabled={batchActionInProgress}
                      className="mt-1 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-sm text-white"
                    />
                  </label>
                )}
              </div>

              <p className="mt-2 text-xs text-zinc-500">
                Planned quantity: {batch.plannedQuantity ?? "-"}{" "}
                {batch.unit ?? ""}
              </p>

              {isMissingActualOutput && (
                <div className="mt-4">
                  <label
                    htmlFor="actual-quantity-source"
                    className="mb-2 block text-sm font-medium text-zinc-300"
                  >
                    Source Record Reference
                  </label>
                  <textarea
                    id="actual-quantity-source"
                    value={actualQuantitySourceRef}
                    onChange={(event) =>
                      setActualQuantitySourceRef(event.target.value)
                    }
                    maxLength={500}
                    required
                    rows={3}
                    placeholder="e.g. production sheet number, log entry, or archive reference"
                    disabled={batchActionInProgress}
                    className="w-full resize-y rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-white outline-none transition placeholder:text-zinc-600 focus:border-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  <p className="mt-1 text-xs text-zinc-500">
                    Required for this one-time historical correction; maximum
                    500 characters.
                  </p>
                </div>
              )}

              {outputVariance && (
                <div className="mt-4 rounded-xl border border-zinc-700 bg-zinc-950/60 px-4 py-3">
                  <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                    Difference from planned output
                  </p>
                  <p className="mt-1 text-sm font-semibold text-zinc-200">
                    {formatSignedNumber(outputVariance.quantity, 3)}{" "}
                    {batch.unit ?? ""}
                    {" ("}
                    {formatSignedNumber(outputVariance.percent, 1)}%{")"}
                  </p>
                  <p className="mt-1 text-xs text-zinc-500">
                    Positive values are above plan; negative values are below
                    plan.
                  </p>
                </div>
              )}

              <div className="mt-5 flex gap-2">
                <button
                  type="submit"
                  disabled={batchActionInProgress}
                  className="rounded-xl bg-emerald-500 px-5 py-3 text-sm font-semibold text-black transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {updatingStatus
                    ? isMissingActualOutput
                      ? "Saving..."
                      : "Completing..."
                    : isMissingActualOutput
                      ? "Save Actual Output"
                      : "Confirm Completion"}
                </button>

                <button
                  type="button"
                  onClick={closeCompleteBatch}
                  disabled={batchActionInProgress}
                  className="rounded-xl border border-zinc-700 px-5 py-3 text-sm font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        )}

        {batch.status === "COMPLETED" && batch.actualQuantity === null && (
          <p
            className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
            role="alert"
          >
            This historical batch is marked completed but has no recorded actual
            output quantity. Verify the source production record before using
            this batch in output reports; Atlas has not changed the historical
            data.
          </p>
        )}

        {/* STATS */}
        <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {/* PLANNED */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              Planned Quantity
            </p>

            <p className="mt-2 text-2xl font-semibold">
              {batch.plannedQuantity ?? "-"} {batch.unit ?? ""}
            </p>
          </div>

          {/* ACTUAL */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              Actual Quantity
            </p>

            <p className="mt-2 text-2xl font-semibold">
              {batch.actualQuantity ?? "-"}{" "}
              {batch.actualQuantity !== null &&
              batch.actualQuantity !== undefined
                ? (batch.unit ?? "")
                : ""}
            </p>
            {recordedOutputVariance && (
              <p className="mt-2 text-xs text-zinc-400">
                Difference vs plan:{" "}
                {formatSignedNumber(recordedOutputVariance.quantity, 3)}{" "}
                {batch.unit ?? ""} (
                {formatSignedNumber(recordedOutputVariance.percent, 1)}%)
              </p>
            )}
            {batch.actualQuantitySourceRef && (
              <div className="mt-3 border-t border-zinc-800 pt-3">
                <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                  Source Record
                </p>
                <p className="mt-1 break-words text-xs text-zinc-300">
                  {batch.actualQuantitySourceRef}
                </p>
              </div>
            )}
          </div>

          {/* MATERIALS */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              Materials
            </p>

            <p className="mt-2 text-2xl font-semibold">
              {batch.materials.length}
            </p>
          </div>

          {/* CREATED */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              Created
            </p>

            <p className="mt-2 text-sm font-medium text-zinc-200">
              {new Date(batch.createdAt).toLocaleString("tr-TR")}
            </p>
          </div>
        </div>

        {/* RAW MATERIALS */}
        <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60">
          <div className="flex flex-col gap-4 border-b border-zinc-800 px-6 py-5 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="text-lg font-semibold">Raw Materials</h2>

              <p className="mt-1 text-sm text-zinc-500">
                Materials consumed by this production batch.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <span className="rounded-full border border-zinc-700 bg-zinc-950 px-3 py-1 text-xs text-zinc-400">
                {batch.materials.length} material
                {batch.materials.length !== 1 ? "s" : ""}
              </span>

              {canAddMaterial && (
                <button
                  type="button"
                  onClick={openAddMaterial}
                  className="rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-amber-400"
                >
                  + Add Material
                </button>
              )}
            </div>
          </div>

          {/* ADD MATERIAL FORM */}
          {showAddMaterial && canAddMaterial && (
            <div className="border-b border-zinc-800 bg-zinc-950/60 px-6 py-6">
              <div className="mb-5">
                <h3 className="text-base font-semibold text-white">
                  Add Raw Material
                </h3>

                <p className="mt-1 text-sm text-zinc-500">
                  Only released and available stock can be consumed.
                </p>
              </div>

              {loadingMaterials && (
                <p className="mb-4 text-sm text-zinc-500">
                  Loading available raw materials...
                </p>
              )}

              {materialError && (
                <div
                  role="alert"
                  className="mb-4 rounded-xl border border-red-500/20 bg-red-500/5 px-4 py-3"
                >
                  <p className="text-sm text-red-400">{materialError}</p>
                  <button
                    type="button"
                    onClick={() => void loadRawMaterials()}
                    disabled={loadingMaterials || batchActionInProgress}
                    className="mt-3 rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-200 transition hover:border-amber-400 hover:text-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Try again
                  </button>
                </div>
              )}

              {materialSuccess && (
                <div
                  role="status"
                  className="mb-4 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-4 py-3"
                >
                  <p className="text-sm text-emerald-400">{materialSuccess}</p>
                </div>
              )}

              <form onSubmit={addMaterial}>
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_220px_auto]">
                  {/* RAW MATERIAL */}
                  <div>
                    <label
                      htmlFor="raw-material-select"
                      className="mb-2 block text-sm font-medium text-zinc-300"
                    >
                      Raw Material
                    </label>

                    <select
                      id="raw-material-select"
                      value={selectedRawMaterialId}
                      onChange={(e) => setSelectedRawMaterialId(e.target.value)}
                      required
                      disabled={batchActionInProgress || loadingMaterials}
                      className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-white outline-none transition focus:border-amber-500 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <option value="">Select available raw material</option>

                      {rawMaterials.map((material) => (
                        <option key={material.id} value={material.id}>
                          {material.lotNo} — {material.name} —{" "}
                          {material.remaining} {material.unit}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* QUANTITY */}
                  <div>
                    <label
                      htmlFor="quantity-used"
                      className="mb-2 block text-sm font-medium text-zinc-300"
                    >
                      Quantity Used
                    </label>

                    <input
                      id="quantity-used"
                      type="number"
                      min="0.0000001"
                      max={
                        selectedRawMaterial
                          ? Number(selectedRawMaterial.remaining)
                          : undefined
                      }
                      step="any"
                      value={quantityUsed}
                      onChange={(e) => setQuantityUsed(e.target.value)}
                      aria-describedby={`quantity-used-help${quantityExceedsAvailable ? " quantity-used-error" : ""}`}
                      aria-invalid={quantityExceedsAvailable || undefined}
                      placeholder="e.g. 20"
                      required
                      disabled={batchActionInProgress}
                      className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-white outline-none transition placeholder:text-zinc-600 focus:border-amber-500 disabled:cursor-not-allowed disabled:opacity-50"
                    />
                    <p
                      id="quantity-used-help"
                      className="mt-2 text-xs text-zinc-500"
                    >
                      {selectedRawMaterial
                        ? `Available in selected lot: ${selectedRawMaterial.remaining} ${selectedRawMaterial.unit}.`
                        : "Select a lot to see its available quantity."}
                    </p>
                    {quantityExceedsAvailable && selectedRawMaterial && (
                      <p
                        id="quantity-used-error"
                        role="alert"
                        className="mt-2 text-xs text-red-300"
                      >
                        Requested quantity exceeds the available{" "}
                        {selectedRawMaterial.remaining}{" "}
                        {selectedRawMaterial.unit}.
                      </p>
                    )}
                  </div>

                  {/* BUTTONS */}
                  <div className="flex items-end gap-2">
                    <button
                      type="submit"
                      disabled={
                        batchActionInProgress ||
                        loadingMaterials ||
                        rawMaterials.length === 0 ||
                        quantityExceedsAvailable
                      }
                      className="rounded-xl bg-amber-500 px-5 py-3 text-sm font-semibold text-black transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {addingMaterial ? "Adding..." : "Add"}
                    </button>

                    <button
                      type="button"
                      onClick={closeAddMaterial}
                      disabled={batchActionInProgress}
                      className="rounded-xl border border-zinc-700 px-5 py-3 text-sm font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Close
                    </button>
                  </div>
                </div>
              </form>

              {!loadingMaterials && rawMaterials.length === 0 && (
                <p className="mt-4 text-sm text-amber-400">
                  No additional AVAILABLE raw material with remaining stock can
                  be added to this batch.
                </p>
              )}
            </div>
          )}

          {/* EMPTY MATERIALS */}
          {batch.materials.length === 0 && !showAddMaterial && (
            <div className="px-6 py-12 text-center">
              <p className="text-sm text-zinc-500">
                No raw materials have been added to this batch yet.
              </p>

              {canAddMaterial && (
                <button
                  type="button"
                  onClick={openAddMaterial}
                  className="mt-4 text-sm font-medium text-amber-400 hover:text-amber-300"
                >
                  Add the first raw material
                </button>
              )}
            </div>
          )}

          {/* MATERIAL TABLE */}
          {batch.materials.length > 0 && (
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-zinc-800 text-left">
                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Lot No
                    </th>

                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Material
                    </th>

                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Used
                    </th>

                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Remaining
                    </th>

                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Release
                    </th>

                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Warehouse
                    </th>

                    <th className="px-6 py-4 text-right text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Action
                    </th>
                  </tr>
                </thead>

                <tbody>
                  {batch.materials.map((material) => (
                    <tr
                      key={material.id}
                      className="border-b border-zinc-800 last:border-0 hover:bg-zinc-800/30"
                    >
                      <td className="px-6 py-5">
                        <Link
                          href={`/raw-materials/${material.rawMaterial.id}`}
                          className="font-medium text-amber-300 hover:text-amber-200"
                        >
                          {material.rawMaterial.lotNo}
                        </Link>
                      </td>

                      <td className="px-6 py-5">
                        <div>
                          <p className="font-medium text-white">
                            {material.rawMaterial.name}
                          </p>

                          <p className="mt-1 text-xs text-zinc-500">
                            {material.rawMaterial.supplier}
                          </p>
                        </div>
                      </td>

                      <td className="px-6 py-5">
                        <span className="font-semibold text-white">
                          {material.quantityUsed} {material.unit}
                        </span>
                      </td>

                      <td className="px-6 py-5">
                        <span className="font-medium text-emerald-400">
                          {material.rawMaterial.remaining}{" "}
                          {material.rawMaterial.unit}
                        </span>
                      </td>

                      <td className="px-6 py-5">
                        <span
                          className={`rounded-full border px-3 py-1.5 text-xs font-medium ${getReleaseStatusClass(material.rawMaterial.releaseStatus)}`}
                        >
                          {material.rawMaterial.releaseStatus}
                        </span>
                      </td>

                      <td className="px-6 py-5">
                        <span className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-300">
                          {material.rawMaterial.warehouse}
                        </span>
                      </td>

                      <td className="px-6 py-5 text-right">
                        {canRemoveMaterial && (
                          <button
                            type="button"
                            onClick={() => removeMaterial(material.id)}
                            aria-label={`Remove lot ${material.rawMaterial.lotNo} from this batch`}
                            disabled={batchActionInProgress}
                            className="rounded-lg border border-red-500/30 px-3 py-1.5 text-xs font-medium text-red-400 transition hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {removingMaterialId === material.id
                              ? "Removing..."
                              : "Remove"}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {batch.materials.length > 0 && (
            <div className="space-y-3 p-4 md:hidden">
              {batch.materials.map((material) => (
                <article
                  key={material.id}
                  className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link
                        href={`/raw-materials/${material.rawMaterial.id}`}
                        className="font-mono text-sm font-medium text-amber-300 hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                      >
                        {material.rawMaterial.lotNo}
                      </Link>
                      <p className="mt-1 truncate text-sm font-medium text-white">
                        {material.rawMaterial.name}
                      </p>
                      <p className="mt-1 truncate text-xs text-zinc-500">
                        {material.rawMaterial.supplier}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium ${getReleaseStatusClass(material.rawMaterial.releaseStatus)}`}
                    >
                      {material.rawMaterial.releaseStatus}
                    </span>
                  </div>
                  <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-zinc-800 pt-3 text-xs">
                    <div>
                      <dt className="text-zinc-500">Used in batch</dt>
                      <dd className="mt-1 font-medium text-white">
                        {material.quantityUsed} {material.unit}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-zinc-500">Lot remaining</dt>
                      <dd className="mt-1 font-medium text-emerald-300">
                        {material.rawMaterial.remaining}{" "}
                        {material.rawMaterial.unit}
                      </dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-zinc-500">Warehouse</dt>
                      <dd className="mt-1 text-zinc-300">
                        {material.rawMaterial.warehouse}
                      </dd>
                    </div>
                  </dl>
                  {canRemoveMaterial && (
                    <button
                      type="button"
                      onClick={() => removeMaterial(material.id)}
                      aria-label={`Remove lot ${material.rawMaterial.lotNo} from this batch`}
                      disabled={batchActionInProgress}
                      className="mt-4 w-full rounded-lg border border-red-500/30 px-3 py-2.5 text-sm font-medium text-red-300 transition hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                    >
                      {removingMaterialId === material.id
                        ? "Removing..."
                        : "Remove from batch"}
                    </button>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>

        {/* DATES */}
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6">
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              Started At
            </p>

            <p className="mt-2 text-sm text-zinc-200">
              {batch.startedAt
                ? new Date(batch.startedAt).toLocaleString("tr-TR")
                : "Not started"}
            </p>
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6">
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              Completed At
            </p>

            <p className="mt-2 text-sm text-zinc-200">
              {batch.completedAt
                ? new Date(batch.completedAt).toLocaleString("tr-TR")
                : "Not completed"}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
