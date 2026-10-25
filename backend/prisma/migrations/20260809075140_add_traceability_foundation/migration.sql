-- CreateEnum
CREATE TYPE "public"."StockMovementType" AS ENUM ('IN', 'OUT', 'ADJUSTMENT', 'RESERVATION', 'RELEASE');

-- CreateEnum
CREATE TYPE "public"."ProductionBatchStatus" AS ENUM ('PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "public"."CoaDocument" (
    "id" TEXT NOT NULL,
    "rawMaterialId" TEXT NOT NULL,
    "documentName" TEXT NOT NULL,
    "documentNo" TEXT,
    "fileUrl" TEXT,
    "issueDate" TIMESTAMP(3),
    "expiryDate" TIMESTAMP(3),
    "status" "public"."CoaStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CoaDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."LabAnalysis" (
    "id" TEXT NOT NULL,
    "rawMaterialId" TEXT NOT NULL,
    "analysisNo" TEXT,
    "laboratory" TEXT,
    "analyst" TEXT,
    "status" "public"."AnalysisStatus" NOT NULL DEFAULT 'WAITING',
    "analysisDate" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "resultSummary" TEXT,
    "results" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LabAnalysis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."StockMovement" (
    "id" TEXT NOT NULL,
    "rawMaterialId" TEXT NOT NULL,
    "type" "public"."StockMovementType" NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL,
    "referenceNo" TEXT,
    "reason" TEXT,
    "notes" TEXT,
    "movementDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."ProductionBatch" (
    "id" TEXT NOT NULL,
    "batchNo" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "status" "public"."ProductionBatchStatus" NOT NULL DEFAULT 'PLANNED',
    "plannedQuantity" DOUBLE PRECISION,
    "actualQuantity" DOUBLE PRECISION,
    "unit" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductionBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."ProductionBatchMaterial" (
    "id" TEXT NOT NULL,
    "productionBatchId" TEXT NOT NULL,
    "rawMaterialId" TEXT NOT NULL,
    "quantityUsed" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductionBatchMaterial_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CoaDocument_rawMaterialId_idx" ON "public"."CoaDocument"("rawMaterialId");

-- CreateIndex
CREATE INDEX "LabAnalysis_rawMaterialId_idx" ON "public"."LabAnalysis"("rawMaterialId");

-- CreateIndex
CREATE INDEX "StockMovement_rawMaterialId_idx" ON "public"."StockMovement"("rawMaterialId");

-- CreateIndex
CREATE INDEX "StockMovement_movementDate_idx" ON "public"."StockMovement"("movementDate");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionBatch_batchNo_key" ON "public"."ProductionBatch"("batchNo");

-- CreateIndex
CREATE INDEX "ProductionBatch_status_idx" ON "public"."ProductionBatch"("status");

-- CreateIndex
CREATE INDEX "ProductionBatchMaterial_productionBatchId_idx" ON "public"."ProductionBatchMaterial"("productionBatchId");

-- CreateIndex
CREATE INDEX "ProductionBatchMaterial_rawMaterialId_idx" ON "public"."ProductionBatchMaterial"("rawMaterialId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionBatchMaterial_productionBatchId_rawMaterialId_key" ON "public"."ProductionBatchMaterial"("productionBatchId", "rawMaterialId");

-- AddForeignKey
ALTER TABLE "public"."CoaDocument" ADD CONSTRAINT "CoaDocument_rawMaterialId_fkey" FOREIGN KEY ("rawMaterialId") REFERENCES "public"."RawMaterial"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."LabAnalysis" ADD CONSTRAINT "LabAnalysis_rawMaterialId_fkey" FOREIGN KEY ("rawMaterialId") REFERENCES "public"."RawMaterial"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."StockMovement" ADD CONSTRAINT "StockMovement_rawMaterialId_fkey" FOREIGN KEY ("rawMaterialId") REFERENCES "public"."RawMaterial"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ProductionBatchMaterial" ADD CONSTRAINT "ProductionBatchMaterial_productionBatchId_fkey" FOREIGN KEY ("productionBatchId") REFERENCES "public"."ProductionBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ProductionBatchMaterial" ADD CONSTRAINT "ProductionBatchMaterial_rawMaterialId_fkey" FOREIGN KEY ("rawMaterialId") REFERENCES "public"."RawMaterial"("id") ON DELETE CASCADE ON UPDATE CASCADE;
