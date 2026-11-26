CREATE TYPE "ProductionStageStatus" AS ENUM ('PLANNED', 'IN_PROGRESS', 'PAUSED', 'COMPLETED');
CREATE TYPE "ProductionStageEventType" AS ENUM ('START', 'PAUSE', 'RESUME', 'COMPLETE');
CREATE TYPE "ProductionDowntimeReason" AS ENUM ('BREAKDOWN', 'MATERIAL_SHORTAGE', 'QUALITY_HOLD', 'CHANGEOVER', 'STAFFING', 'UTILITIES', 'OTHER');

CREATE TABLE "ProductionBatchStage" (
    "id" TEXT NOT NULL,
    "productionBatchId" TEXT NOT NULL,
    "stageCode" VARCHAR(40) NOT NULL,
    "stageName" VARCHAR(120) NOT NULL,
    "targetMinutes" INTEGER,
    "status" "ProductionStageStatus" NOT NULL DEFAULT 'PLANNED',
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProductionBatchStage_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ProductionBatchStage_target_check" CHECK ("targetMinutes" IS NULL OR "targetMinutes" > 0),
    CONSTRAINT "ProductionBatchStage_clock_check" CHECK (
      ("status" = 'PLANNED' AND "startedAt" IS NULL AND "completedAt" IS NULL)
      OR ("status" IN ('IN_PROGRESS', 'PAUSED') AND "startedAt" IS NOT NULL AND "completedAt" IS NULL)
      OR ("status" = 'COMPLETED' AND "startedAt" IS NOT NULL AND "completedAt" >= "startedAt")
    )
);

CREATE TABLE "ProductionStageEvent" (
    "id" TEXT NOT NULL,
    "ledgerSequence" BIGSERIAL NOT NULL,
    "stageId" TEXT NOT NULL,
    "eventType" "ProductionStageEventType" NOT NULL,
    "downtimeReason" "ProductionDowntimeReason",
    "note" VARCHAR(500),
    "actorId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProductionStageEvent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ProductionStageEvent_pause_reason_check" CHECK (
      ("eventType" = 'PAUSE' AND "downtimeReason" IS NOT NULL)
      OR ("eventType" <> 'PAUSE' AND "downtimeReason" IS NULL)
    )
);

CREATE UNIQUE INDEX "ProductionStageEvent_ledgerSequence_key" ON "ProductionStageEvent"("ledgerSequence");
CREATE UNIQUE INDEX "ProductionBatchStage_productionBatchId_stageCode_key" ON "ProductionBatchStage"("productionBatchId", "stageCode");
CREATE INDEX "ProductionBatchStage_productionBatchId_status_stageCode_idx" ON "ProductionBatchStage"("productionBatchId", "status", "stageCode");
CREATE INDEX "ProductionBatchStage_status_completedAt_idx" ON "ProductionBatchStage"("status", "completedAt");
CREATE INDEX "ProductionStageEvent_stageId_ledgerSequence_idx" ON "ProductionStageEvent"("stageId", "ledgerSequence");
CREATE INDEX "ProductionStageEvent_downtimeReason_occurredAt_idx" ON "ProductionStageEvent"("downtimeReason", "occurredAt");

ALTER TABLE "ProductionBatchStage" ADD CONSTRAINT "ProductionBatchStage_productionBatchId_fkey" FOREIGN KEY ("productionBatchId") REFERENCES "ProductionBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProductionStageEvent" ADD CONSTRAINT "ProductionStageEvent_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "ProductionBatchStage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProductionStageEvent" ADD CONSTRAINT "ProductionStageEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE FUNCTION protect_production_stage_transition() RETURNS trigger AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD."status" <> 'PLANNED'
           OR EXISTS (SELECT 1 FROM "ProductionStageEvent" WHERE "stageId" = OLD."id") THEN
            RAISE EXCEPTION 'Only an unstarted stage without events can be removed.';
        END IF;
        RETURN OLD;
    END IF;
    IF OLD."status" <> 'PLANNED' AND
       (NEW."stageCode" IS DISTINCT FROM OLD."stageCode"
        OR NEW."stageName" IS DISTINCT FROM OLD."stageName"
        OR NEW."targetMinutes" IS DISTINCT FROM OLD."targetMinutes"
        OR NEW."productionBatchId" IS DISTINCT FROM OLD."productionBatchId") THEN
        RAISE EXCEPTION 'Started production stages cannot be edited.';
    END IF;
    IF OLD."status" = 'PLANNED' AND NEW."status" = 'PLANNED' THEN
        IF NEW."startedAt" IS DISTINCT FROM OLD."startedAt"
           OR NEW."completedAt" IS DISTINCT FROM OLD."completedAt" THEN
            RAISE EXCEPTION 'Stage timestamps can only change during a valid transition.';
        END IF;
    ELSIF OLD."status" = 'PLANNED' AND NEW."status" = 'IN_PROGRESS' THEN
        IF OLD."startedAt" IS NOT NULL OR NEW."startedAt" IS NULL
           OR NEW."completedAt" IS NOT NULL THEN
            RAISE EXCEPTION 'Starting a stage requires its first start timestamp.';
        END IF;
    ELSIF OLD."status" = 'IN_PROGRESS' AND NEW."status" = 'PAUSED' THEN
        IF NEW."startedAt" IS DISTINCT FROM OLD."startedAt"
           OR NEW."completedAt" IS DISTINCT FROM OLD."completedAt" THEN
            RAISE EXCEPTION 'Pausing a stage cannot change its timestamps.';
        END IF;
    ELSIF OLD."status" = 'PAUSED' AND NEW."status" = 'IN_PROGRESS' THEN
        IF NEW."startedAt" IS DISTINCT FROM OLD."startedAt"
           OR NEW."completedAt" IS DISTINCT FROM OLD."completedAt" THEN
            RAISE EXCEPTION 'Resuming a stage cannot change its timestamps.';
        END IF;
    ELSIF OLD."status" = 'IN_PROGRESS' AND NEW."status" = 'COMPLETED' THEN
        IF NEW."startedAt" IS DISTINCT FROM OLD."startedAt"
           OR NEW."completedAt" IS NULL
           OR NEW."completedAt" < NEW."startedAt" THEN
            RAISE EXCEPTION 'Completing a stage requires a valid completion timestamp.';
        END IF;
    ELSE
        RAISE EXCEPTION 'Invalid production stage transition.';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ProductionBatchStage_transition_guard"
BEFORE UPDATE OR DELETE ON "ProductionBatchStage"
FOR EACH ROW EXECUTE FUNCTION protect_production_stage_transition();

CREATE FUNCTION protect_production_stage_event() RETURNS trigger AS $$
DECLARE
    stage_status "ProductionStageStatus";
    previous_event_type "ProductionStageEventType";
BEGIN
    IF TG_OP <> 'INSERT' THEN
        RAISE EXCEPTION 'Production stage events are append-only.' USING ERRCODE = '55000';
    END IF;
    SELECT "status" INTO stage_status FROM "ProductionBatchStage" WHERE "id" = NEW."stageId" FOR UPDATE;
    SELECT "eventType" INTO previous_event_type
    FROM "ProductionStageEvent"
    WHERE "stageId" = NEW."stageId"
    ORDER BY "ledgerSequence" DESC
    LIMIT 1;
    IF (NEW."eventType" = 'START'
        AND (stage_status <> 'IN_PROGRESS' OR previous_event_type IS NOT NULL))
       OR (NEW."eventType" = 'PAUSE'
        AND (stage_status <> 'PAUSED' OR previous_event_type IS NULL
          OR previous_event_type NOT IN ('START', 'RESUME')))
       OR (NEW."eventType" = 'RESUME'
        AND (stage_status <> 'IN_PROGRESS' OR previous_event_type IS DISTINCT FROM 'PAUSE'))
       OR (NEW."eventType" = 'COMPLETE'
        AND (stage_status <> 'COMPLETED' OR previous_event_type IS NULL
          OR previous_event_type NOT IN ('START', 'RESUME'))) THEN
        RAISE EXCEPTION 'Production stage event does not match the stage status.';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ProductionStageEvent_append_only"
BEFORE INSERT OR UPDATE OR DELETE ON "ProductionStageEvent"
FOR EACH ROW EXECUTE FUNCTION protect_production_stage_event();
