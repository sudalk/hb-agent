-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "avatar" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "EmailVerification" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "purpose" TEXT NOT NULL DEFAULT 'login',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" DATETIME NOT NULL,
    "consumedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "EmailAllowlist" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "note" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "AppSetting" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "OperationLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT,
    "category" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "resourceType" TEXT,
    "resourceId" TEXT,
    "status" TEXT NOT NULL,
    "durationMs" INTEGER,
    "model" TEXT,
    "intent" TEXT,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "metadata" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OperationLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DreamNote" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "memory" TEXT NOT NULL DEFAULT '',
    "persona" TEXT,
    "metadata" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DreamNote_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DreamNoteTurn" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "noteId" TEXT NOT NULL,
    "inputImageUrl" TEXT NOT NULL,
    "transcription" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "intent" TEXT NOT NULL,
    "replyText" TEXT,
    "drawPrompt" TEXT,
    "outputImageUrl" TEXT,
    "status" TEXT NOT NULL DEFAULT 'done',
    "error" TEXT,
    "metadata" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DreamNoteTurn_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "DreamNote" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ImageWorkshopJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "size" TEXT NOT NULL,
    "outputFormat" TEXT NOT NULL,
    "watermark" BOOLEAN NOT NULL DEFAULT false,
    "inputImageUrls" TEXT NOT NULL DEFAULT '[]',
    "outputImageUrls" TEXT NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "error" TEXT,
    "metadata" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ImageWorkshopJob_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Canvas" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "metadata" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Canvas_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CanvasObject" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "canvasId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "position" TEXT NOT NULL,
    "style" TEXT,
    "metadata" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CanvasObject_canvasId_fkey" FOREIGN KEY ("canvasId") REFERENCES "Canvas" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Region" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "canvasId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "memberObjectIds" TEXT NOT NULL DEFAULT '[]',
    "memberRegionIds" TEXT NOT NULL DEFAULT '[]',
    "position" TEXT NOT NULL,
    "style" TEXT,
    "metadata" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Region_canvasId_fkey" FOREIGN KEY ("canvasId") REFERENCES "Canvas" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Relation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "canvasId" TEXT NOT NULL,
    "fromObjectId" TEXT NOT NULL,
    "toObjectId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "label" TEXT,
    "metadata" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Relation_canvasId_fkey" FOREIGN KEY ("canvasId") REFERENCES "Canvas" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Annotation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "canvasId" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "intent" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "persistent" BOOLEAN NOT NULL DEFAULT false,
    "createdBy" TEXT NOT NULL DEFAULT 'user_local',
    "resolvedByAgentRunId" TEXT,
    "metadata" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Annotation_canvasId_fkey" FOREIGN KEY ("canvasId") REFERENCES "Canvas" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Annotation_resolvedByAgentRunId_fkey" FOREIGN KEY ("resolvedByAgentRunId") REFERENCES "AgentRun" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SelectionSnapshot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "canvasId" TEXT NOT NULL,
    "objectIds" TEXT NOT NULL DEFAULT '[]',
    "regionIds" TEXT NOT NULL DEFAULT '[]',
    "annotationIds" TEXT NOT NULL DEFAULT '[]',
    "imageRegions" TEXT NOT NULL DEFAULT '[]',
    "snapshot" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SelectionSnapshot_canvasId_fkey" FOREIGN KEY ("canvasId") REFERENCES "Canvas" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AgentProfile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "capabilities" TEXT NOT NULL DEFAULT '[]',
    "inputTypes" TEXT NOT NULL DEFAULT '[]',
    "outputTypes" TEXT NOT NULL DEFAULT '[]',
    "defaultActions" TEXT NOT NULL DEFAULT '[]',
    "systemPrompt" TEXT NOT NULL,
    "outputSchemaId" TEXT NOT NULL,
    "model" TEXT NOT NULL DEFAULT 'gpt-4o-mini',
    "temperature" REAL NOT NULL DEFAULT 0.7,
    "metadata" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "AgentRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "canvasId" TEXT NOT NULL,
    "agentId" TEXT,
    "selectionId" TEXT NOT NULL,
    "annotationId" TEXT,
    "understanding" TEXT,
    "contextSummary" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "progress" TEXT NOT NULL DEFAULT '[]',
    "steps" TEXT NOT NULL DEFAULT '[]',
    "plan" TEXT,
    "error" TEXT,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "AgentRun_canvasId_fkey" FOREIGN KEY ("canvasId") REFERENCES "Canvas" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AgentRun_selectionId_fkey" FOREIGN KEY ("selectionId") REFERENCES "SelectionSnapshot" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "AgentRun_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "AgentProfile" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Output" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "canvasId" TEXT NOT NULL,
    "agentRunId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "parentOutputId" TEXT,
    "relationsGenerated" TEXT NOT NULL DEFAULT '[]',
    "metadata" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Output_canvasId_fkey" FOREIGN KEY ("canvasId") REFERENCES "Canvas" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Output_agentRunId_fkey" FOREIGN KEY ("agentRunId") REFERENCES "AgentRun" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "User_name_key" ON "User"("name");

-- CreateIndex
CREATE INDEX "EmailVerification_email_purpose_idx" ON "EmailVerification"("email", "purpose");

-- CreateIndex
CREATE INDEX "EmailVerification_expiresAt_idx" ON "EmailVerification"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "EmailAllowlist_email_key" ON "EmailAllowlist"("email");

CREATE INDEX "OperationLog_createdAt_idx" ON "OperationLog"("createdAt");
CREATE INDEX "OperationLog_userId_createdAt_idx" ON "OperationLog"("userId", "createdAt");
CREATE INDEX "OperationLog_category_createdAt_idx" ON "OperationLog"("category", "createdAt");
CREATE INDEX "OperationLog_status_createdAt_idx" ON "OperationLog"("status", "createdAt");
CREATE INDEX "OperationLog_resourceType_resourceId_idx" ON "OperationLog"("resourceType", "resourceId");
CREATE INDEX "ImageWorkshopJob_ownerId_updatedAt_idx" ON "ImageWorkshopJob"("ownerId", "updatedAt");
CREATE INDEX "ImageWorkshopJob_mode_idx" ON "ImageWorkshopJob"("mode");
CREATE INDEX "ImageWorkshopJob_status_idx" ON "ImageWorkshopJob"("status");

-- SeedData
INSERT OR IGNORE INTO "EmailAllowlist" ("id", "email", "note", "enabled")
VALUES ('admin_likuai2026_proton_me', 'likuai2026@proton.me', '管理员账号', true);

-- SeedData
INSERT OR IGNORE INTO "AppSetting" ("key", "value")
VALUES
  ('default_chat_model', 'gpt-5.5'),
  ('default_image_model', 'gpt-image-2,seedream-5-lite'),
  ('planner_model', 'gpt-5.4'),
  ('generator_model', 'gpt-5.4'),
  ('reviewer_model', 'gpt-5.4'),
  ('vision_model', 'gpt-5.4');

-- CreateIndex
CREATE INDEX "Canvas_ownerId_idx" ON "Canvas"("ownerId");

-- CreateIndex
CREATE INDEX "DreamNote_ownerId_idx" ON "DreamNote"("ownerId");

-- CreateIndex
CREATE INDEX "DreamNoteTurn_noteId_idx" ON "DreamNoteTurn"("noteId");

-- CreateIndex
CREATE INDEX "DreamNoteTurn_intent_idx" ON "DreamNoteTurn"("intent");

-- CreateIndex
CREATE INDEX "DreamNoteTurn_status_idx" ON "DreamNoteTurn"("status");

-- CreateIndex
CREATE INDEX "CanvasObject_canvasId_idx" ON "CanvasObject"("canvasId");

-- CreateIndex
CREATE INDEX "CanvasObject_type_idx" ON "CanvasObject"("type");

-- CreateIndex
CREATE INDEX "Region_canvasId_idx" ON "Region"("canvasId");

-- CreateIndex
CREATE INDEX "Relation_canvasId_idx" ON "Relation"("canvasId");

-- CreateIndex
CREATE INDEX "Relation_fromObjectId_idx" ON "Relation"("fromObjectId");

-- CreateIndex
CREATE INDEX "Relation_toObjectId_idx" ON "Relation"("toObjectId");

-- CreateIndex
CREATE INDEX "Relation_type_idx" ON "Relation"("type");

-- CreateIndex
CREATE INDEX "Annotation_canvasId_idx" ON "Annotation"("canvasId");

-- CreateIndex
CREATE INDEX "Annotation_status_idx" ON "Annotation"("status");

-- CreateIndex
CREATE INDEX "Annotation_persistent_idx" ON "Annotation"("persistent");

-- CreateIndex
CREATE INDEX "Annotation_resolvedByAgentRunId_idx" ON "Annotation"("resolvedByAgentRunId");

-- CreateIndex
CREATE INDEX "SelectionSnapshot_canvasId_idx" ON "SelectionSnapshot"("canvasId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentProfile_role_key" ON "AgentProfile"("role");

-- CreateIndex
CREATE INDEX "AgentRun_canvasId_idx" ON "AgentRun"("canvasId");

-- CreateIndex
CREATE INDEX "AgentRun_agentId_idx" ON "AgentRun"("agentId");

-- CreateIndex
CREATE INDEX "AgentRun_status_idx" ON "AgentRun"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Output_agentRunId_key" ON "Output"("agentRunId");

-- CreateIndex
CREATE INDEX "Output_canvasId_idx" ON "Output"("canvasId");

-- CreateIndex
CREATE INDEX "Output_status_idx" ON "Output"("status");

-- CreateIndex
CREATE INDEX "Output_type_idx" ON "Output"("type");

-- CreateTable
CREATE TABLE "TrendQuery" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "sourceStatus" TEXT NOT NULL DEFAULT '{}',
    "resultCount" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "TrendQuery_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TrendFeedItem" (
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

-- CreateTable
CREATE TABLE "TrendSubscription" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'topic',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "lastRunAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TrendSubscription_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "TrendQuery_ownerId_createdAt_idx" ON "TrendQuery"("ownerId", "createdAt");

-- CreateIndex
CREATE INDEX "TrendQuery_status_idx" ON "TrendQuery"("status");

-- CreateIndex
CREATE INDEX "TrendFeedItem_ownerId_createdAt_idx" ON "TrendFeedItem"("ownerId", "createdAt");

-- CreateIndex
CREATE INDEX "TrendFeedItem_queryId_rank_idx" ON "TrendFeedItem"("queryId", "rank");

-- CreateIndex
CREATE INDEX "TrendSubscription_ownerId_idx" ON "TrendSubscription"("ownerId");
