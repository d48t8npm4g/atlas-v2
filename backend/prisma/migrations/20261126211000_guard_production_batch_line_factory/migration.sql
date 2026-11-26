CREATE FUNCTION guard_production_batch_line_factory() RETURNS trigger AS $$
DECLARE
  line_factory TEXT;
  line_target_minutes INTEGER;
BEGIN
  IF NEW."productionLineId" IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT line."factoryId", line."targetDurationMinutes"
    INTO line_factory, line_target_minutes
    FROM "ProductionLine" line
    WHERE line."id" = NEW."productionLineId";
  IF line_factory IS NULL OR line_factory <> NEW."factoryId" THEN
    RAISE EXCEPTION 'Production batch and line must belong to the same factory.';
  END IF;
  IF TG_OP = 'INSERT' AND NEW."targetDurationMinutes" IS DISTINCT FROM line_target_minutes THEN
    RAISE EXCEPTION 'Production batch target duration must snapshot the selected line target.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ProductionBatch_line_factory_guard"
BEFORE INSERT OR UPDATE OF "factoryId", "productionLineId" ON "ProductionBatch"
FOR EACH ROW EXECUTE FUNCTION guard_production_batch_line_factory();

CREATE OR REPLACE FUNCTION guard_production_safety_incident() RETURNS trigger AS $$
DECLARE
  batch_factory TEXT;
  batch_line TEXT;
  line_factory TEXT;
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
  IF NEW."productionLineId" IS NOT NULL THEN
    SELECT line."factoryId" INTO line_factory
      FROM "ProductionLine" line
      WHERE line."id" = NEW."productionLineId";
    IF line_factory IS DISTINCT FROM NEW."factoryId" THEN
      RAISE EXCEPTION 'Safety incident line must belong to the same factory.';
    END IF;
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
