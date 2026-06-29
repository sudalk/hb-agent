-- CreateTable
CREATE TABLE "Canvas" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL DEFAULT 'user_local',
    "version" INTEGER NOT NULL DEFAULT 1,
    "metadata" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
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
    "position" TEXT NOT NULL,
    "style" TEXT,
    "metadata" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Region_canvasId_fkey" FOREIGN KEY ("canvasId") REFERENCES "Canvas" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "RegionMember" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "regionId" TEXT NOT NULL,
    "objectId" TEXT,
    "childRegionId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RegionMember_regionId_fkey" FOREIGN KEY ("regionId") REFERENCES "Region" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RegionMember_objectId_fkey" FOREIGN KEY ("objectId") REFERENCES "CanvasObject" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RegionMember_childRegionId_fkey" FOREIGN KEY ("childRegionId") REFERENCES "Region" ("id") ON DELETE CASCADE ON UPDATE CASCADE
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
CREATE INDEX "Canvas_ownerId_idx" ON "Canvas"("ownerId");

-- CreateIndex
CREATE INDEX "CanvasObject_canvasId_idx" ON "CanvasObject"("canvasId");

-- CreateIndex
CREATE INDEX "CanvasObject_type_idx" ON "CanvasObject"("type");

-- CreateIndex
CREATE INDEX "Region_canvasId_idx" ON "Region"("canvasId");

-- CreateIndex
CREATE INDEX "RegionMember_regionId_idx" ON "RegionMember"("regionId");

-- CreateIndex
CREATE INDEX "RegionMember_objectId_idx" ON "RegionMember"("objectId");

-- CreateIndex
CREATE UNIQUE INDEX "RegionMember_regionId_objectId_key" ON "RegionMember"("regionId", "objectId");

-- CreateIndex
CREATE UNIQUE INDEX "RegionMember_regionId_childRegionId_key" ON "RegionMember"("regionId", "childRegionId");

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
