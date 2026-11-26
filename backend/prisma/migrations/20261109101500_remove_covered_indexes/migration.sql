-- Remove single-column indexes whose leftmost key is already indexed by a
-- wider B-tree index or a unique composite index.
DROP INDEX IF EXISTS "public"."RawMaterial_archivedAt_idx";
DROP INDEX IF EXISTS "public"."CoaDocument_rawMaterialId_idx";
DROP INDEX IF EXISTS "public"."LabAnalysis_rawMaterialId_idx";
DROP INDEX IF EXISTS "public"."StockMovement_rawMaterialId_idx";
DROP INDEX IF EXISTS "public"."ProductionBatch_status_idx";
DROP INDEX IF EXISTS "public"."ProductionBatchMaterial_productionBatchId_idx";
