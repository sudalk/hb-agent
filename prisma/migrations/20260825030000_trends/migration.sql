CREATE TABLE IF NOT EXISTS "TrendQuery" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "sourceStatus" TEXT NOT NULL DEFAULT '{}',
    "resultCount" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TrendQuery_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "TrendFeedItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "queryId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "rank" INTEGER NOT NULL DEFAULT 0,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "whyHot" TEXT NOT NULL DEFAULT '',
    "sources" TEXT NOT NULL DEFAULT '[]',
    "url" TEXT,
    "engagement" TEXT NOT NULL DEFAULT '{}',
    "engagementTotal" INTEGER NOT NULL DEFAULT 0,
    "momentum" TEXT,
    "velocityScore" REAL,
    "score" REAL,
    "publishedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TrendFeedItem_queryId_fkey" FOREIGN KEY ("queryId") REFERENCES "TrendQuery" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "TrendSubscription" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'topic',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "lastRunAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TrendSubscription_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "TrendQuery_ownerId_createdAt_idx" ON "TrendQuery"("ownerId", "createdAt");
CREATE INDEX IF NOT EXISTS "TrendQuery_status_idx" ON "TrendQuery"("status");
CREATE INDEX IF NOT EXISTS "TrendFeedItem_ownerId_createdAt_idx" ON "TrendFeedItem"("ownerId", "createdAt");
CREATE INDEX IF NOT EXISTS "TrendFeedItem_queryId_rank_idx" ON "TrendFeedItem"("queryId", "rank");
CREATE INDEX IF NOT EXISTS "TrendSubscription_ownerId_idx" ON "TrendSubscription"("ownerId");
