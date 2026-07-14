-- CreateTable
CREATE TABLE "EmailAllowlist" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "note" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "EmailAllowlist_email_key" ON "EmailAllowlist"("email");

-- Seed the initial administrator as an enabled login account.
INSERT OR IGNORE INTO "EmailAllowlist" ("id", "email", "note", "enabled")
VALUES ('admin_likuai2026_proton_me', 'likuai2026@proton.me', '管理员账号', true);
