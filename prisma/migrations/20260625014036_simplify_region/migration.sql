/*
  Warnings:

  - You are about to drop the `RegionMember` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropIndex
DROP INDEX "RegionMember_regionId_childRegionId_key";

-- DropIndex
DROP INDEX "RegionMember_regionId_objectId_key";

-- DropIndex
DROP INDEX "RegionMember_objectId_idx";

-- DropIndex
DROP INDEX "RegionMember_regionId_idx";

-- DropTable
PRAGMA foreign_keys=off;
DROP TABLE "RegionMember";
PRAGMA foreign_keys=on;

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Region" (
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
INSERT INTO "new_Region" ("canvasId", "createdAt", "id", "metadata", "position", "style", "title", "updatedAt") SELECT "canvasId", "createdAt", "id", "metadata", "position", "style", "title", "updatedAt" FROM "Region";
DROP TABLE "Region";
ALTER TABLE "new_Region" RENAME TO "Region";
CREATE INDEX "Region_canvasId_idx" ON "Region"("canvasId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
