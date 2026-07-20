-- CreateTable
CREATE TABLE "AppSetting" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Seed default model settings.
INSERT OR IGNORE INTO "AppSetting" ("key", "value")
VALUES
  ('default_chat_model', 'gpt-5.5'),
  ('default_image_model', 'gpt-image-2,seedream-5-lite'),
  ('planner_model', 'gpt-5.4'),
  ('generator_model', 'gpt-5.4'),
  ('reviewer_model', 'gpt-5.4'),
  ('vision_model', 'gpt-5.4');
