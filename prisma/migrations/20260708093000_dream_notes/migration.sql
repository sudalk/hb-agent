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

-- CreateIndex
CREATE INDEX "DreamNote_ownerId_idx" ON "DreamNote"("ownerId");

-- CreateIndex
CREATE INDEX "DreamNoteTurn_noteId_idx" ON "DreamNoteTurn"("noteId");

-- CreateIndex
CREATE INDEX "DreamNoteTurn_intent_idx" ON "DreamNoteTurn"("intent");

-- CreateIndex
CREATE INDEX "DreamNoteTurn_status_idx" ON "DreamNoteTurn"("status");
