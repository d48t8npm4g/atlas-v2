CREATE TYPE "ProductionSafetyIncidentType" AS ENUM (
  'NEAR_MISS',
  'INJURY',
  'EQUIPMENT',
  'PROCESS',
  'OTHER'
);

CREATE TYPE "ProductionSafetySeverity" AS ENUM (
  'LOW',
  'MEDIUM',
  'HIGH',
  'CRITICAL'
);

CREATE TABLE "ProductionLine" (
  "id" TEXT NOT NULL,
  "factoryId" TEXT NOT NULL,
  "code" VARCHAR(40) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "targetDurationMinutes" INTEGER,
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProductionLine_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProductionLine_code_check" CHECK ("code" ~ '^[A-Z0-9_-]{1,40}$'),
  CONSTRAINT "ProductionLine_name_check" CHECK (length(btrim("name")) > 0),
  CONSTRAINT "ProductionLine_target_duration_check" CHECK (
    "targetDurationMinutes" IS NULL OR "targetDurationMinutes" BETWEEN 1 AND 100000
  )
);

CREATE UNIQUE INDEX "ProductionLine_factoryId_code_key"
  ON "ProductionLine"("factoryId", "code");
CREATE INDEX "ProductionLine_factoryId_isActive_name_id_idx"
  ON "ProductionLine"("factoryId", "isActive", "name", "id");

ALTER TABLE "ProductionLine"
  ADD CONSTRAINT "ProductionLine_factoryId_fkey"
    FOREIGN KEY ("factoryId") REFERENCES "Factory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ProductionBatch"
  ADD COLUMN "productionLineId" TEXT,
  ADD COLUMN "targetDurationMinutes" INTEGER,
  ADD CONSTRAINT "ProductionBatch_target_duration_check" CHECK (
    "targetDurationMinutes" IS NULL OR "targetDurationMinutes" BETWEEN 1 AND 100000
  ),
  ADD CONSTRAINT "ProductionBatch_productionLineId_fkey"
    FOREIGN KEY ("productionLineId") REFERENCES "ProductionLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "ProductionBatch_factoryId_productionLineId_status_completedAt_idx"
  ON "ProductionBatch"("factoryId", "productionLineId", "status", "completedAt");

CREATE TABLE "ProductionSafetyIncident" (
  "id" TEXT NOT NULL,
  "factoryId" TEXT NOT NULL,
  "productionLineId" TEXT,
  "productionBatchId" TEXT NOT NULL,
  "incidentType" "ProductionSafetyIncidentType" NOT NULL,
  "severity" "ProductionSafetySeverity" NOT NULL,
  "note" VARCHAR(1000) NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "actorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductionSafetyIncident_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProductionSafetyIncident_note_check" CHECK (length(btrim("note")) > 0)
);

CREATE INDEX "ProductionSafetyIncident_factoryId_productionLineId_occurredAt_id_idx"
  ON "ProductionSafetyIncident"("factoryId", "productionLineId", "occurredAt", "id");
CREATE INDEX "ProductionSafetyIncident_productionBatchId_occurredAt_id_idx"
  ON "ProductionSafetyIncident"("productionBatchId", "occurredAt", "id");
CREATE INDEX "ProductionSafetyIncident_actorId_createdAt_id_idx"
  ON "ProductionSafetyIncident"("actorId", "createdAt", "id");

ALTER TABLE "ProductionSafetyIncident"
  ADD CONSTRAINT "ProductionSafetyIncident_factoryId_fkey"
    FOREIGN KEY ("factoryId") REFERENCES "Factory"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ProductionSafetyIncident_productionLineId_fkey"
    FOREIGN KEY ("productionLineId") REFERENCES "ProductionLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ProductionSafetyIncident_productionBatchId_fkey"
    FOREIGN KEY ("productionBatchId") REFERENCES "ProductionBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ProductionSafetyIncident_actorId_fkey"
    FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION guard_production_safety_incident() RETURNS trigger AS $$
DECLARE
  batch_factory TEXT;
  batch_line TEXT;
  batch_status "ProductionBatchStatus";
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Production safety incident records are append-only.' USING ERRCODE = '55000';
  END IF;

  SELECT batch."factoryId", batch."productionLineId", batch."status"
    INTO batch_factory, batch_line, batch_status
    FROM "ProductionBatch" batch
    WHERE batch."id" = NEW."productionBatchId";
  IF batch_factory IS NULL
    OR batch_factory <> NEW."factoryId"
    OR batch_line IS DISTINCT FROM NEW."productionLineId" THEN
    RAISE EXCEPTION 'Safety incident batch, line, and factory do not match.';
  END IF;
  IF batch_status = 'CANCELLED'::"ProductionBatchStatus" THEN
    RAISE EXCEPTION 'Safety incidents cannot be attached to cancelled batches.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "FactoryMembership" membership
    WHERE membership."factoryId" = NEW."factoryId"
      AND membership."userId" = NEW."actorId"
      AND membership."isActive"
  ) THEN
    RAISE EXCEPTION 'Safety incident actor must be an active factory member.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ProductionSafetyIncident_append_only"
BEFORE INSERT OR UPDATE OR DELETE ON "ProductionSafetyIncident"
FOR EACH ROW EXECUTE FUNCTION guard_production_safety_incident();
