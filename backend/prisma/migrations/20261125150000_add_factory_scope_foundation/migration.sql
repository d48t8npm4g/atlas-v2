CREATE TABLE "Factory" (
    "id" TEXT NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Factory_pkey" PRIMARY KEY ("id")
);

INSERT INTO "Factory" ("id", "code", "name", "isDefault", "isActive", "createdAt", "updatedAt")
VALUES ('default-factory', 'DEFAULT', 'Merkez Fabrika', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

CREATE UNIQUE INDEX "Factory_code_key" ON "Factory"("code");
CREATE INDEX "Factory_isActive_name_id_idx" ON "Factory"("isActive", "name", "id");

CREATE TABLE "FactoryMembership" (
    "userId" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'OPERATOR',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FactoryMembership_pkey" PRIMARY KEY ("userId", "factoryId")
);

INSERT INTO "FactoryMembership" ("userId", "factoryId", "role", "isActive", "createdAt", "updatedAt")
SELECT "id", 'default-factory', "role", "isActive", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "User";

ALTER TABLE "RawMaterial"
    ADD COLUMN "factoryId" TEXT NOT NULL DEFAULT 'default-factory';

ALTER TABLE "ProductionBatch"
    ADD COLUMN "factoryId" TEXT NOT NULL DEFAULT 'default-factory';

DROP INDEX "RawMaterial_lotNo_key";
DROP INDEX "ProductionBatch_batchNo_key";

CREATE UNIQUE INDEX "RawMaterial_factoryId_lotNo_key" ON "RawMaterial"("factoryId", "lotNo");
CREATE INDEX "RawMaterial_factoryId_archivedAt_createdAt_id_idx" ON "RawMaterial"("factoryId", "archivedAt", "createdAt", "id");
CREATE UNIQUE INDEX "ProductionBatch_factoryId_batchNo_key" ON "ProductionBatch"("factoryId", "batchNo");
CREATE INDEX "ProductionBatch_factoryId_createdAt_id_idx" ON "ProductionBatch"("factoryId", "createdAt", "id");

ALTER TABLE "FactoryMembership"
    ADD CONSTRAINT "FactoryMembership_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "FactoryMembership_factoryId_fkey"
    FOREIGN KEY ("factoryId") REFERENCES "Factory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RawMaterial"
    ADD CONSTRAINT "RawMaterial_factoryId_fkey"
    FOREIGN KEY ("factoryId") REFERENCES "Factory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ProductionBatch"
    ADD CONSTRAINT "ProductionBatch_factoryId_fkey"
    FOREIGN KEY ("factoryId") REFERENCES "Factory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "FactoryMembership_factoryId_role_isActive_userId_idx"
    ON "FactoryMembership"("factoryId", "role", "isActive", "userId");
