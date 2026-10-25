-- CreateEnum
CREATE TYPE "public"."MaterialReleaseStatus" AS ENUM ('QUARANTINE', 'AVAILABLE', 'REJECTED');

-- AlterTable
ALTER TABLE "public"."RawMaterial" ADD COLUMN     "releaseStatus" "public"."MaterialReleaseStatus" NOT NULL DEFAULT 'QUARANTINE';
