CREATE TYPE "ProductionMaterialCostStatus" AS ENUM (
  'COSTED',
  'NO_PURCHASE_SOURCE',
  'MIXED_CURRENCY'
);

CREATE TYPE "ProductionCostCategory" AS ENUM (
  'LABOR',
  'ENERGY',
  'MACHINE',
  'QUALITY',
  'OVERHEAD',
  'OTHER'
);

ALTER TABLE "ProductionBatchMaterial"
  ADD COLUMN "materialCostStatus" "ProductionMaterialCostStatus" NOT NULL DEFAULT 'NO_PURCHASE_SOURCE',
  ADD COLUMN "costUnitPrice" DECIMAL(18,8),
  ADD COLUMN "materialCostTotal" DECIMAL(18,2),
  ADD COLUMN "costCurrency" CHAR(3),
  ADD COLUMN "costSourceCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "costSources" JSONB;

ALTER TABLE "ProductionBatchMaterial"
  ADD CONSTRAINT "ProductionBatchMaterial_cost_check" CHECK (
    "costSourceCount" >= 0
    AND ("costUnitPrice" IS NULL OR "costUnitPrice" >= 0)
    AND ("materialCostTotal" IS NULL OR "materialCostTotal" >= 0)
    AND ("costCurrency" IS NULL OR "costCurrency" ~ '^[A-Z]{3}$')
    AND (
      ("materialCostStatus" = 'COSTED'
        AND "costUnitPrice" IS NOT NULL
        AND "materialCostTotal" IS NOT NULL
        AND "costCurrency" IS NOT NULL
        AND "costSourceCount" > 0
        AND jsonb_typeof("costSources") = 'array')
      OR
      ("materialCostStatus" <> 'COSTED'
        AND "costUnitPrice" IS NULL
        AND "materialCostTotal" IS NULL
        AND "costCurrency" IS NULL)
    )
  );

CREATE TABLE "ProductionBatchExpense" (
  "id" TEXT NOT NULL,
  "factoryId" TEXT NOT NULL,
  "productionBatchId" TEXT NOT NULL,
  "category" "ProductionCostCategory" NOT NULL,
  "sourceReference" VARCHAR(120) NOT NULL,
  "sourceKey" VARCHAR(120) NOT NULL,
  "idempotencyKey" VARCHAR(36) NOT NULL,
  "requestHash" VARCHAR(64) NOT NULL,
  "amount" DECIMAL(18,2) NOT NULL,
  "currency" CHAR(3) NOT NULL,
  "note" VARCHAR(500) NOT NULL,
  "actorId" TEXT NOT NULL,
  "reversesExpenseId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductionBatchExpense_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProductionBatchExpense_amount_check" CHECK (
    "amount" > 0 AND "currency" ~ '^[A-Z]{3}$'
  ),
  CONSTRAINT "ProductionBatchExpense_text_check" CHECK (
    length(btrim("sourceReference")) > 0
    AND length(btrim("sourceKey")) > 0
    AND length(btrim("idempotencyKey")) > 0
    AND length(btrim("requestHash")) = 64
    AND length(btrim("note")) > 0
  )
);

CREATE UNIQUE INDEX "ProductionBatchExpense_idempotencyKey_key"
  ON "ProductionBatchExpense"("idempotencyKey");
CREATE UNIQUE INDEX "ProductionBatchExpense_reversesExpenseId_key"
  ON "ProductionBatchExpense"("reversesExpenseId");
CREATE UNIQUE INDEX "ProductionBatchExpense_productionBatchId_sourceKey_key"
  ON "ProductionBatchExpense"("productionBatchId", "sourceKey");
CREATE INDEX "ProductionBatchExpense_factoryId_productionBatchId_createdAt_id_idx"
  ON "ProductionBatchExpense"("factoryId", "productionBatchId", "createdAt", "id");

ALTER TABLE "ProductionBatchExpense"
  ADD CONSTRAINT "ProductionBatchExpense_factoryId_fkey"
    FOREIGN KEY ("factoryId") REFERENCES "Factory"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ProductionBatchExpense_productionBatchId_fkey"
    FOREIGN KEY ("productionBatchId") REFERENCES "ProductionBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ProductionBatchExpense_actorId_fkey"
    FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ProductionBatchExpense_reversesExpenseId_fkey"
    FOREIGN KEY ("reversesExpenseId") REFERENCES "ProductionBatchExpense"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION guard_production_batch_expense() RETURNS trigger AS $$
DECLARE
  batch_factory TEXT;
  batch_status "ProductionBatchStatus";
  source_expense "ProductionBatchExpense"%ROWTYPE;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Production batch cost entries are append-only.' USING ERRCODE = '55000';
  END IF;

  SELECT batch."factoryId", batch."status"
    INTO batch_factory, batch_status
    FROM "ProductionBatch" batch
    WHERE batch."id" = NEW."productionBatchId";
  IF batch_factory IS NULL OR batch_factory <> NEW."factoryId" THEN
    RAISE EXCEPTION 'Cost entry batch and factory do not match.';
  END IF;
  IF batch_status <> 'COMPLETED' THEN
    RAISE EXCEPTION 'Cost entries can only be added to a completed production batch.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "FactoryMembership" membership
    WHERE membership."factoryId" = NEW."factoryId"
      AND membership."userId" = NEW."actorId"
      AND membership."isActive"
  ) THEN
    RAISE EXCEPTION 'Cost entry actor must be an active member of the factory.';
  END IF;

  IF NEW."reversesExpenseId" IS NOT NULL THEN
    SELECT * INTO source_expense
      FROM "ProductionBatchExpense" expense
      WHERE expense."id" = NEW."reversesExpenseId"
      FOR UPDATE;
    IF NOT FOUND
      OR source_expense."productionBatchId" <> NEW."productionBatchId"
      OR source_expense."factoryId" <> NEW."factoryId"
      OR source_expense."category" <> NEW."category"
      OR source_expense."amount" <> NEW."amount"
      OR source_expense."currency" <> NEW."currency"
      OR source_expense."reversesExpenseId" IS NOT NULL THEN
      RAISE EXCEPTION 'Cost reversal must exactly match an original cost entry.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ProductionBatchExpense_append_only"
BEFORE INSERT OR UPDATE OR DELETE ON "ProductionBatchExpense"
FOR EACH ROW EXECUTE FUNCTION guard_production_batch_expense();
