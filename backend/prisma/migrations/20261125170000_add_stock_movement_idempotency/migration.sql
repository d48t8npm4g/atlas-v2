ALTER TABLE "public"."StockMovement"
    ADD COLUMN "idempotencyKey" VARCHAR(36),
    ADD COLUMN "requestHash" VARCHAR(64);

CREATE UNIQUE INDEX "StockMovement_idempotencyKey_key"
    ON "public"."StockMovement"("idempotencyKey");
