ALTER TABLE "public"."StockMovement"
    ADD COLUMN "ledgerSequence" BIGSERIAL,
    ADD COLUMN "balanceBefore" JSONB,
    ADD COLUMN "balanceAfter" JSONB,
    ADD COLUMN "reversesMovementId" TEXT;

CREATE UNIQUE INDEX "StockMovement_reversesMovementId_key"
    ON "public"."StockMovement"("reversesMovementId");

CREATE UNIQUE INDEX "StockMovement_ledgerSequence_key"
    ON "public"."StockMovement"("ledgerSequence");

CREATE INDEX "StockMovement_rawMaterialId_ledgerSequence_idx"
    ON "public"."StockMovement"("rawMaterialId", "ledgerSequence" DESC);

ALTER TABLE "public"."StockMovement"
    ADD CONSTRAINT "StockMovement_reversesMovementId_fkey"
    FOREIGN KEY ("reversesMovementId")
    REFERENCES "public"."StockMovement"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "public"."StockMovement"
    ADD CONSTRAINT "StockMovement_reversal_link_check"
    CHECK (
        ("type" = 'REVERSAL' AND "reversesMovementId" IS NOT NULL)
        OR ("type" <> 'REVERSAL' AND "reversesMovementId" IS NULL)
    );

CREATE FUNCTION "public"."reject_stock_movement_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'StockMovement is append-only'
        USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER "StockMovement_append_only"
BEFORE UPDATE OR DELETE ON "public"."StockMovement"
FOR EACH ROW
EXECUTE FUNCTION "public"."reject_stock_movement_mutation"();
