CREATE TYPE "FinishedProductStatus" AS ENUM ('QUARANTINE', 'AVAILABLE', 'REJECTED');
CREATE TYPE "FinishedProductStockMovementType" AS ENUM ('QUALITY_RELEASE');

CREATE TABLE "FinishedProductLot" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "productionBatchId" TEXT NOT NULL,
    "lotNo" VARCHAR(100) NOT NULL,
    "productName" VARCHAR(200) NOT NULL,
    "quantityProduced" DOUBLE PRECISION NOT NULL,
    "unit" VARCHAR(24) NOT NULL,
    "qualityStatus" "FinishedProductStatus" NOT NULL DEFAULT 'QUARANTINE',
    "sourceReference" VARCHAR(500),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FinishedProductLot_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FinishedProductLot_quantity_check" CHECK (
      "quantityProduced" > 0 AND "quantityProduced" < 'Infinity'::DOUBLE PRECISION
    ),
    CONSTRAINT "FinishedProductLot_text_check" CHECK (
      length(btrim("lotNo")) > 0 AND length(btrim("productName")) > 0
      AND length(btrim("unit")) > 0
    )
);

CREATE TABLE "FinishedProductQualityEvent" (
    "id" TEXT NOT NULL,
    "lotId" TEXT NOT NULL,
    "fromStatus" "FinishedProductStatus" NOT NULL,
    "toStatus" "FinishedProductStatus" NOT NULL,
    "note" VARCHAR(500) NOT NULL,
    "actorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FinishedProductQualityEvent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FinishedProductQualityEvent_note_check" CHECK (length(btrim("note")) > 0),
    CONSTRAINT "FinishedProductQualityEvent_transition_check" CHECK (
      "fromStatus" = 'QUARANTINE' AND "toStatus" IN ('AVAILABLE', 'REJECTED')
    )
);

CREATE TABLE "FinishedProductStockMovement" (
    "id" TEXT NOT NULL,
    "ledgerSequence" BIGSERIAL NOT NULL,
    "factoryId" TEXT NOT NULL,
    "lotId" TEXT NOT NULL,
    "qualityEventId" TEXT,
    "idempotencyKey" VARCHAR(120) NOT NULL,
    "movementType" "FinishedProductStockMovementType" NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "unit" VARCHAR(24) NOT NULL,
    "balanceBefore" DOUBLE PRECISION NOT NULL,
    "balanceAfter" DOUBLE PRECISION NOT NULL,
    "actorId" TEXT NOT NULL,
    "note" VARCHAR(500) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FinishedProductStockMovement_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FinishedProductStockMovement_quantity_check" CHECK (
      "quantity" > 0 AND "quantity" < 'Infinity'::DOUBLE PRECISION
    ),
    CONSTRAINT "FinishedProductStockMovement_balance_check" CHECK (
      "balanceBefore" >= 0 AND "balanceBefore" < 'Infinity'::DOUBLE PRECISION
      AND "balanceAfter" >= 0 AND "balanceAfter" < 'Infinity'::DOUBLE PRECISION
    ),
    CONSTRAINT "FinishedProductStockMovement_text_check" CHECK (
      length(btrim("unit")) > 0 AND length(btrim("note")) > 0
      AND length(btrim("idempotencyKey")) > 0
    )
);

CREATE UNIQUE INDEX "FinishedProductLot_factoryId_lotNo_key"
    ON "FinishedProductLot"("factoryId", "lotNo");
CREATE UNIQUE INDEX "FinishedProductLot_productionBatchId_key"
    ON "FinishedProductLot"("productionBatchId");
CREATE INDEX "FinishedProductLot_factoryId_qualityStatus_createdAt_id_idx"
    ON "FinishedProductLot"("factoryId", "qualityStatus", "createdAt", "id");
CREATE INDEX "FinishedProductQualityEvent_lotId_createdAt_id_idx"
    ON "FinishedProductQualityEvent"("lotId", "createdAt", "id");
CREATE INDEX "FinishedProductQualityEvent_actorId_createdAt_id_idx"
    ON "FinishedProductQualityEvent"("actorId", "createdAt", "id");
CREATE UNIQUE INDEX "FinishedProductStockMovement_ledgerSequence_key"
    ON "FinishedProductStockMovement"("ledgerSequence");
CREATE UNIQUE INDEX "FinishedProductStockMovement_qualityEventId_key"
    ON "FinishedProductStockMovement"("qualityEventId");
CREATE UNIQUE INDEX "FinishedProductStockMovement_idempotencyKey_key"
    ON "FinishedProductStockMovement"("idempotencyKey");
CREATE INDEX "FinishedProductStockMovement_factoryId_lotId_ledgerSequence_idx"
    ON "FinishedProductStockMovement"("factoryId", "lotId", "ledgerSequence" DESC);
CREATE INDEX "FinishedProductStockMovement_actorId_createdAt_id_idx"
    ON "FinishedProductStockMovement"("actorId", "createdAt", "id");

ALTER TABLE "FinishedProductLot"
    ADD CONSTRAINT "FinishedProductLot_factoryId_fkey"
    FOREIGN KEY ("factoryId") REFERENCES "Factory"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinishedProductLot"
    ADD CONSTRAINT "FinishedProductLot_productionBatchId_fkey"
    FOREIGN KEY ("productionBatchId") REFERENCES "ProductionBatch"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinishedProductLot"
    ADD CONSTRAINT "FinishedProductLot_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FinishedProductQualityEvent"
    ADD CONSTRAINT "FinishedProductQualityEvent_lotId_fkey"
    FOREIGN KEY ("lotId") REFERENCES "FinishedProductLot"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinishedProductQualityEvent"
    ADD CONSTRAINT "FinishedProductQualityEvent_actorId_fkey"
    FOREIGN KEY ("actorId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinishedProductStockMovement"
    ADD CONSTRAINT "FinishedProductStockMovement_factoryId_fkey"
    FOREIGN KEY ("factoryId") REFERENCES "Factory"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinishedProductStockMovement"
    ADD CONSTRAINT "FinishedProductStockMovement_lotId_fkey"
    FOREIGN KEY ("lotId") REFERENCES "FinishedProductLot"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinishedProductStockMovement"
    ADD CONSTRAINT "FinishedProductStockMovement_qualityEventId_fkey"
    FOREIGN KEY ("qualityEventId") REFERENCES "FinishedProductQualityEvent"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinishedProductStockMovement"
    ADD CONSTRAINT "FinishedProductStockMovement_actorId_fkey"
    FOREIGN KEY ("actorId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION validate_finished_product_lot_source() RETURNS trigger AS $$
DECLARE
    source_batch "ProductionBatch"%ROWTYPE;
BEGIN
    SELECT * INTO source_batch
    FROM "ProductionBatch"
    WHERE "id" = NEW."productionBatchId"
    FOR KEY SHARE;

    IF NOT FOUND
       OR source_batch."status" <> 'COMPLETED'
       OR source_batch."factoryId" <> NEW."factoryId"
       OR source_batch."batchNo" <> NEW."lotNo"
       OR source_batch."productName" <> NEW."productName"
       OR source_batch."actualQuantity" IS DISTINCT FROM NEW."quantityProduced"
       OR source_batch."unit" IS DISTINCT FROM NEW."unit" THEN
        RAISE EXCEPTION 'Finished product lot must match its completed production batch.';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "FinishedProductLot_source_guard"
BEFORE INSERT ON "FinishedProductLot"
FOR EACH ROW EXECUTE FUNCTION validate_finished_product_lot_source();

CREATE FUNCTION protect_finished_product_lot() RETURNS trigger AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Finished product traceability records cannot be deleted.'
          USING ERRCODE = '55000';
    END IF;

    IF (to_jsonb(NEW) - ARRAY['qualityStatus', 'updatedAt'])
       IS DISTINCT FROM
       (to_jsonb(OLD) - ARRAY['qualityStatus', 'updatedAt']) THEN
        RAISE EXCEPTION 'Finished product lot source data is immutable.'
          USING ERRCODE = '55000';
    END IF;

    IF NEW."qualityStatus" <> OLD."qualityStatus"
       AND NOT (OLD."qualityStatus" = 'QUARANTINE'
         AND NEW."qualityStatus" IN ('AVAILABLE', 'REJECTED')
         AND EXISTS (
           SELECT 1 FROM "FinishedProductQualityEvent" event
           WHERE event."lotId" = OLD."id"
             AND event."fromStatus" = OLD."qualityStatus"
             AND event."toStatus" = NEW."qualityStatus"
             AND event."createdAt" = NEW."updatedAt"
         )) THEN
        RAISE EXCEPTION 'Invalid finished product quality release transition.';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "FinishedProductLot_immutable_source"
BEFORE UPDATE OR DELETE ON "FinishedProductLot"
FOR EACH ROW EXECUTE FUNCTION protect_finished_product_lot();

CREATE FUNCTION validate_finished_product_quality_event() RETURNS trigger AS $$
DECLARE
    current_status "FinishedProductStatus";
BEGIN
    IF TG_OP <> 'INSERT' THEN
        RAISE EXCEPTION 'Finished product quality events are append-only.'
          USING ERRCODE = '55000';
    END IF;
    SELECT "qualityStatus" INTO current_status
    FROM "FinishedProductLot"
    WHERE "id" = NEW."lotId"
    FOR UPDATE;
    IF NOT FOUND OR current_status IS DISTINCT FROM NEW."fromStatus"
       OR NEW."fromStatus" <> 'QUARANTINE'
       OR NEW."toStatus" NOT IN ('AVAILABLE', 'REJECTED') THEN
        RAISE EXCEPTION 'Finished product lot quality decision is invalid or already recorded.';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "FinishedProductQualityEvent_validate"
BEFORE INSERT OR UPDATE OR DELETE ON "FinishedProductQualityEvent"
FOR EACH ROW EXECUTE FUNCTION validate_finished_product_quality_event();

CREATE FUNCTION apply_finished_product_quality_event() RETURNS trigger AS $$
BEGIN
    UPDATE "FinishedProductLot"
    SET "qualityStatus" = NEW."toStatus", "updatedAt" = NEW."createdAt"
    WHERE "id" = NEW."lotId";
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "FinishedProductQualityEvent_apply"
AFTER INSERT ON "FinishedProductQualityEvent"
FOR EACH ROW EXECUTE FUNCTION apply_finished_product_quality_event();

CREATE FUNCTION validate_finished_product_stock_movement() RETURNS trigger AS $$
DECLARE
    source_lot "FinishedProductLot"%ROWTYPE;
BEGIN
    IF TG_OP <> 'INSERT' THEN
        RAISE EXCEPTION 'Finished product stock movements are append-only.'
          USING ERRCODE = '55000';
    END IF;

    SELECT * INTO source_lot
    FROM "FinishedProductLot"
    WHERE "id" = NEW."lotId"
      AND "factoryId" = NEW."factoryId"
    FOR UPDATE;

    IF NOT FOUND
       OR source_lot."qualityStatus" <> 'AVAILABLE'
       OR NEW."movementType" <> 'QUALITY_RELEASE'
       OR NEW."qualityEventId" IS NULL
       OR NEW."unit" <> source_lot."unit"
       OR NEW."quantity" <> source_lot."quantityProduced"
       OR NEW."balanceBefore" <> 0
       OR NEW."balanceAfter" <> NEW."quantity"
       OR NOT EXISTS (
          SELECT 1 FROM "FinishedProductQualityEvent" event
          WHERE event."id" = NEW."qualityEventId"
            AND event."lotId" = NEW."lotId"
            AND event."toStatus" = 'AVAILABLE'
       ) THEN
        RAISE EXCEPTION 'Finished product stock release does not match an approved lot and quality event.';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "FinishedProductStockMovement_validate"
BEFORE INSERT OR UPDATE OR DELETE ON "FinishedProductStockMovement"
FOR EACH ROW EXECUTE FUNCTION validate_finished_product_stock_movement();
