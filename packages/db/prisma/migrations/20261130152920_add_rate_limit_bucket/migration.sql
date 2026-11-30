-- CreateTable: in-database rate limit counter for login attempts (survives serverless)
CREATE TABLE "RateLimitBucket" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "windowStart" TIMESTAMPTZ NOT NULL,
    "blockedUntil" TIMESTAMPTZ,

    CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("key")
);
