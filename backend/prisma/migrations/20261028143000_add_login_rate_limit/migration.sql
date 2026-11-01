CREATE TABLE "LoginAttemptBucket" (
    "key" TEXT NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "windowStartedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoginAttemptBucket_pkey" PRIMARY KEY ("key")
);

CREATE INDEX "LoginAttemptBucket_lockedUntil_idx" ON "LoginAttemptBucket"("lockedUntil");
