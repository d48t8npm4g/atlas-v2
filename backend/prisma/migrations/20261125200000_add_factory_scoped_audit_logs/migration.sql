ALTER TABLE "public"."AuditLog"
ADD COLUMN "factoryId" TEXT;

CREATE INDEX "AuditLog_factoryId_createdAt_id_idx"
ON "public"."AuditLog"("factoryId", "createdAt", "id");

ALTER TABLE "public"."AuditLog"
ADD CONSTRAINT "AuditLog_factoryId_fkey"
FOREIGN KEY ("factoryId") REFERENCES "public"."Factory"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
