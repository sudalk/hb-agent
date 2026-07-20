import { getCloudflareEnv } from "@/lib/cloudflare/env";
import type { ImageWorkshopJob, ImageWorkshopMode, ImageWorkshopStatus } from "@/lib/image-workshop/types";

type PrismaClient = typeof import("@/lib/db/client")["prisma"];

async function getPrisma(): Promise<PrismaClient> {
  const { prisma } = await import("@/lib/db/client");
  return prisma;
}

function toDate(value: string | Date | null | undefined): Date {
  if (value instanceof Date) return value;
  return value ? new Date(value) : new Date();
}

function parseJsonObject(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function parseJsonArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function mapJobRow(row: any): ImageWorkshopJob {
  return {
    id: row.id,
    owner_id: row.ownerId,
    title: row.title,
    mode: normalizeMode(row.mode),
    prompt: row.prompt,
    model: row.model,
    size: row.size,
    output_format: row.outputFormat === "jpeg" ? "jpeg" : "png",
    watermark: Boolean(row.watermark),
    input_image_urls: parseJsonArray(row.inputImageUrls),
    output_image_urls: parseJsonArray(row.outputImageUrls),
    status: normalizeStatus(row.status),
    error: row.error ?? undefined,
    metadata: parseJsonObject(row.metadata),
    created_at: toDate(row.createdAt).toISOString(),
    updated_at: toDate(row.updatedAt).toISOString(),
  };
}

function normalizeMode(value: string): ImageWorkshopMode {
  if (value === "image_edit" || value === "image_fusion" || value === "image_series") return value;
  return "text_to_image";
}

function normalizeStatus(value: string): ImageWorkshopStatus {
  if (value === "running" || value === "done" || value === "failed") return value;
  return "pending";
}

async function d1All<T>(sql: string, ...bindings: unknown[]): Promise<T[]> {
  const db = getCloudflareEnv()?.DB;
  if (!db) return [];
  const { results } = await db.prepare(sql).bind(...bindings).all<T>();
  return results ?? [];
}

async function d1First<T>(sql: string, ...bindings: unknown[]): Promise<T | null> {
  const db = getCloudflareEnv()?.DB;
  if (!db) return null;
  return db.prepare(sql).bind(...bindings).first<T>();
}

export async function listImageWorkshopJobs(ownerId: string, options?: { mode?: ImageWorkshopMode; excludeMode?: ImageWorkshopMode }): Promise<ImageWorkshopJob[]> {
  if (getCloudflareEnv()?.DB) {
    if (options?.mode) {
      const rows = await d1All<any>(
        'SELECT * FROM "ImageWorkshopJob" WHERE ownerId = ? AND mode = ? ORDER BY updatedAt DESC LIMIT 80',
        ownerId,
        options.mode,
      );
      return rows.map(mapJobRow);
    }
    if (options?.excludeMode) {
      const rows = await d1All<any>(
        'SELECT * FROM "ImageWorkshopJob" WHERE ownerId = ? AND mode != ? ORDER BY updatedAt DESC LIMIT 80',
        ownerId,
        options.excludeMode,
      );
      return rows.map(mapJobRow);
    }
    const rows = await d1All<any>(
      'SELECT * FROM "ImageWorkshopJob" WHERE ownerId = ? ORDER BY updatedAt DESC LIMIT 80',
      ownerId,
    );
    return rows.map(mapJobRow);
  }

  const prisma = await getPrisma();
  const rows = await prisma.imageWorkshopJob.findMany({
    where: {
      ownerId,
      ...(options?.mode ? { mode: options.mode } : {}),
      ...(options?.excludeMode ? { mode: { not: options.excludeMode } } : {}),
    },
    orderBy: { updatedAt: "desc" },
    take: 80,
  });
  return rows.map(mapJobRow);
}

export async function getImageWorkshopJob(id: string, ownerId: string): Promise<ImageWorkshopJob | null> {
  if (getCloudflareEnv()?.DB) {
    const row = await d1First<any>(
      'SELECT * FROM "ImageWorkshopJob" WHERE id = ? AND ownerId = ? LIMIT 1',
      id,
      ownerId,
    );
    return row ? mapJobRow(row) : null;
  }

  const prisma = await getPrisma();
  const row = await prisma.imageWorkshopJob.findFirst({ where: { id, ownerId } });
  return row ? mapJobRow(row) : null;
}

export async function createImageWorkshopJob(input: {
  ownerId: string;
  title: string;
  mode: ImageWorkshopMode;
  prompt: string;
  model: string;
  size: string;
  outputFormat: "png" | "jpeg";
  watermark: boolean;
  inputImageUrls?: string[];
  status?: ImageWorkshopStatus;
  metadata?: Record<string, unknown>;
}): Promise<ImageWorkshopJob> {
  const inputImageUrls = JSON.stringify(input.inputImageUrls ?? []);
  const metadata = JSON.stringify(input.metadata ?? {});
  const db = getCloudflareEnv()?.DB;
  if (db) {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await db
      .prepare(
        'INSERT INTO "ImageWorkshopJob" (id, ownerId, title, mode, prompt, model, size, outputFormat, watermark, inputImageUrls, status, metadata, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(
        id,
        input.ownerId,
        input.title,
        input.mode,
        input.prompt,
        input.model,
        input.size,
        input.outputFormat,
        input.watermark,
        inputImageUrls,
        input.status ?? "pending",
        metadata,
        now,
      )
      .run();
    const job = await getImageWorkshopJob(id, input.ownerId);
    if (!job) throw new Error("Failed to create image workshop job");
    return job;
  }

  const prisma = await getPrisma();
  const row = await prisma.imageWorkshopJob.create({
    data: {
      ownerId: input.ownerId,
      title: input.title,
      mode: input.mode,
      prompt: input.prompt,
      model: input.model,
      size: input.size,
      outputFormat: input.outputFormat,
      watermark: input.watermark,
      inputImageUrls,
      status: input.status ?? "pending",
      metadata,
    },
  });
  return mapJobRow(row);
}

export async function updateImageWorkshopJob(
  id: string,
  ownerId: string,
  patch: {
    outputImageUrls?: string[];
    status?: ImageWorkshopStatus;
    error?: string | null;
    metadata?: Record<string, unknown>;
  },
): Promise<ImageWorkshopJob | null> {
  const existing = await getImageWorkshopJob(id, ownerId);
  if (!existing) return null;

  const db = getCloudflareEnv()?.DB;
  if (db) {
    await db
      .prepare(
        'UPDATE "ImageWorkshopJob" SET outputImageUrls = ?, status = ?, error = ?, metadata = ?, updatedAt = ? WHERE id = ? AND ownerId = ?',
      )
      .bind(
        JSON.stringify(patch.outputImageUrls ?? existing.output_image_urls),
        patch.status ?? existing.status,
        patch.error !== undefined ? patch.error : existing.error ?? null,
        JSON.stringify(patch.metadata ?? existing.metadata),
        new Date().toISOString(),
        id,
        ownerId,
      )
      .run();
    return getImageWorkshopJob(id, ownerId);
  }

  const prisma = await getPrisma();
  const row = await prisma.imageWorkshopJob.update({
    where: { id },
    data: {
      ...(patch.outputImageUrls !== undefined ? { outputImageUrls: JSON.stringify(patch.outputImageUrls) } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.error !== undefined ? { error: patch.error } : {}),
      ...(patch.metadata !== undefined ? { metadata: JSON.stringify(patch.metadata) } : {}),
    },
  });
  return mapJobRow(row);
}

export async function deleteImageWorkshopJob(id: string, ownerId: string): Promise<boolean> {
  const existing = await getImageWorkshopJob(id, ownerId);
  if (!existing) return false;

  const db = getCloudflareEnv()?.DB;
  if (db) {
    await db.prepare('DELETE FROM "ImageWorkshopJob" WHERE id = ? AND ownerId = ?').bind(id, ownerId).run();
    return true;
  }

  const prisma = await getPrisma();
  await prisma.imageWorkshopJob.delete({ where: { id } });
  return true;
}
