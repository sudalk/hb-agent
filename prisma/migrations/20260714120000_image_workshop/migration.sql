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
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ImageWorkshopJob_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ImageWorkshopJob_ownerId_updatedAt_idx" ON "ImageWorkshopJob"("ownerId", "updatedAt");

-- CreateIndex
CREATE INDEX "ImageWorkshopJob_mode_idx" ON "ImageWorkshopJob"("mode");

-- CreateIndex
CREATE INDEX "ImageWorkshopJob_status_idx" ON "ImageWorkshopJob"("status");
