CREATE INDEX "RawMaterial_archivedAt_createdAt_id_idx"
ON "RawMaterial"("archivedAt", "createdAt", "id");

CREATE INDEX "CoaDocument_rawMaterialId_createdAt_id_idx"
ON "CoaDocument"("rawMaterialId", "createdAt", "id");

CREATE INDEX "LabAnalysis_rawMaterialId_createdAt_id_idx"
ON "LabAnalysis"("rawMaterialId", "createdAt", "id");

CREATE INDEX "StockMovement_rawMaterialId_movementDate_id_idx"
ON "StockMovement"("rawMaterialId", "movementDate", "id");

CREATE INDEX "ProductionBatch_createdAt_id_idx"
ON "ProductionBatch"("createdAt", "id");

CREATE INDEX "ProductionBatch_status_createdAt_id_idx"
ON "ProductionBatch"("status", "createdAt", "id");
