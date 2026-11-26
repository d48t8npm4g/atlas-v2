ALTER TABLE "public"."AuditLog"
    ADD COLUMN "actorIdSnapshot" TEXT,
    ADD COLUMN "actorEmailSnapshot" VARCHAR(320),
    ADD COLUMN "actorNameSnapshot" VARCHAR(200),
    ADD COLUMN "actorRoleSnapshot" VARCHAR(40);

UPDATE "public"."AuditLog" AS "log"
SET "actorIdSnapshot" = "log"."actorId",
    "actorEmailSnapshot" = "user"."email",
    "actorNameSnapshot" = "user"."name",
    "actorRoleSnapshot" = "user"."role"::text
FROM "public"."User" AS "user"
WHERE "user"."id" = "log"."actorId";

CREATE FUNCTION "public"."reject_audit_log_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    -- Deleting a user may only clear the optional actor foreign key. The
    -- immutable actor snapshots retain the identity attached to the event.
    IF TG_OP = 'UPDATE'
       AND OLD."actorId" IS NOT NULL
       AND NEW."actorId" IS NULL
       AND (to_jsonb(NEW) - 'actorId') = (to_jsonb(OLD) - 'actorId') THEN
        RETURN NEW;
    END IF;

    RAISE EXCEPTION 'AuditLog is append-only'
        USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER "AuditLog_append_only"
BEFORE UPDATE OR DELETE ON "public"."AuditLog"
FOR EACH ROW
EXECUTE FUNCTION "public"."reject_audit_log_mutation"();
