ALTER TABLE "RawMaterial"
ADD COLUMN "archivedAt" TIMESTAMP(3);

CREATE INDEX "RawMaterial_archivedAt_idx" ON "RawMaterial"("archivedAt");

ALTER TABLE "CoaDocument" DROP CONSTRAINT "CoaDocument_rawMaterialId_fkey";
ALTER TABLE "CoaDocument"
ADD CONSTRAINT "CoaDocument_rawMaterialId_fkey"
FOREIGN KEY ("rawMaterialId") REFERENCES "RawMaterial"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LabAnalysis" DROP CONSTRAINT "LabAnalysis_rawMaterialId_fkey";
ALTER TABLE "LabAnalysis"
ADD CONSTRAINT "LabAnalysis_rawMaterialId_fkey"
FOREIGN KEY ("rawMaterialId") REFERENCES "RawMaterial"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "StockMovement" DROP CONSTRAINT "StockMovement_rawMaterialId_fkey";
ALTER TABLE "StockMovement"
ADD CONSTRAINT "StockMovement_rawMaterialId_fkey"
FOREIGN KEY ("rawMaterialId") REFERENCES "RawMaterial"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ProductionBatchMaterial" DROP CONSTRAINT "ProductionBatchMaterial_rawMaterialId_fkey";
ALTER TABLE "ProductionBatchMaterial"
ADD CONSTRAINT "ProductionBatchMaterial_rawMaterialId_fkey"
FOREIGN KEY ("rawMaterialId") REFERENCES "RawMaterial"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
