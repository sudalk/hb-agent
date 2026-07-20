import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { handler, parseBody, badRequest, unauthorized } from "@/lib/api/response";
import { runInBackground } from "@/lib/cloudflare/env";
import { recordOperation } from "@/lib/db/repositories/operationLogRepo";
import { getSeedreamModel, modeLabel } from "@/lib/image-workshop/models";
import { createImageWorkshopJob, listImageWorkshopJobs, updateImageWorkshopJob } from "@/lib/image-workshop/repository";
import { generateSeedreamImages } from "@/lib/image-workshop/seedream";
import type { ImageWorkshopMode, SeedreamModelId } from "@/lib/image-workshop/types";

const MODE_VALUES = ["text_to_image", "image_edit", "image_fusion", "image_series"] as const;
const MODEL_VALUES = [
  "doubao-seedream-5-0-260128",
  "doubao-seedream-4-5-251128",
  "doubao-seedream-4-0-250828",
] as const;

const generateSchema = z.object({
  title: z.string().trim().max(80).optional(),
  mode: z.enum(MODE_VALUES),
  prompt: z.string().trim().min(1).max(8000),
  model: z.enum(MODEL_VALUES),
  size: z.string().trim().min(1).max(20),
  outputFormat: z.enum(["png", "jpeg"]).default("png"),
  watermark: z.boolean().default(false),
  inputImageUrls: z.array(z.string().min(1)).max(14).default([]),
  maxImages: z.number().int().min(1).max(10).optional(),
  optimizeMode: z.enum(["standard", "fast"]).default("standard"),
});

export async function GET() {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    const jobs = await listImageWorkshopJobs(user.id, { excludeMode: "handdraw_story" });
    return NextResponse.json({ ok: true, data: jobs });
  });
}

export async function POST(req: NextRequest) {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    const startedAt = Date.now();
    const body = await parseBody(req, generateSchema);
    validateGenerateBody(body);

    const title = body.title || `${modeLabel(body.mode)} ${new Date().toLocaleString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })}`;

    const job = await createImageWorkshopJob({
      ownerId: user.id,
      title,
      mode: body.mode,
      prompt: body.prompt,
      model: body.model,
      size: body.size,
      outputFormat: body.outputFormat,
      watermark: body.watermark,
      inputImageUrls: body.inputImageUrls,
      status: "running",
      metadata: {
        maxImages: body.maxImages,
        optimizeMode: body.optimizeMode,
        endpointEnv: getSeedreamModel(body.model).endpointEnv,
      },
    });

    try {
      const result = await generateSeedreamImages({
        ownerId: user.id,
        title,
        mode: body.mode,
        prompt: body.prompt,
        model: body.model,
        size: body.size,
        outputFormat: body.outputFormat,
        watermark: body.watermark,
        inputImageUrls: body.inputImageUrls,
        maxImages: body.maxImages,
        optimizeMode: body.optimizeMode,
      });

      const final = await updateImageWorkshopJob(job.id, user.id, {
        status: "done",
        outputImageUrls: result.storedUrls,
        metadata: {
          ...job.metadata,
          endpointEnv: getSeedreamModel(body.model).endpointEnv,
          remoteSizes: result.remoteSizes,
          rawCount: result.rawCount,
        },
      });

      runInBackground(recordOperation({
        userId: user.id,
        category: "image",
        action: "image_workshop.generate",
        resourceType: "image_workshop_job",
        resourceId: job.id,
        status: "success",
        durationMs: Date.now() - startedAt,
        model: body.model,
        intent: body.mode,
        metadata: {
          count: result.storedUrls.length,
          size: body.size,
          inputCount: body.inputImageUrls.length,
        },
      }));

      return NextResponse.json({ ok: true, data: final ?? job });
    } catch (err) {
      const message = err instanceof Error ? err.message : "图作坊生成失败";
      const failed = await updateImageWorkshopJob(job.id, user.id, {
        status: "failed",
        error: message,
      });
      runInBackground(recordOperation({
        userId: user.id,
        category: "image",
        action: "image_workshop.generate",
        resourceType: "image_workshop_job",
        resourceId: job.id,
        status: "failed",
        durationMs: Date.now() - startedAt,
        model: body.model,
        intent: body.mode,
        errorCode: "seedream_generate_failed",
        errorMessage: message,
      }));
      return NextResponse.json({ ok: true, data: failed ?? job });
    }
  });
}

function validateGenerateBody(body: {
  mode: ImageWorkshopMode;
  model: SeedreamModelId;
  size: string;
  outputFormat: "png" | "jpeg";
  inputImageUrls: string[];
  maxImages?: number;
  optimizeMode: "standard" | "fast";
}) {
  const model = getSeedreamModel(body.model);
  if (!model.sizes.includes(body.size)) {
    throw badRequest(`${model.label} 不支持 ${body.size} 尺寸`);
  }
  if (!model.outputFormats.includes(body.outputFormat)) {
    throw badRequest(`${model.label} 不支持 ${body.outputFormat} 输出`);
  }
  if (body.mode === "text_to_image" && body.inputImageUrls.length > 0) {
    throw badRequest("文生图不需要参考图");
  }
  if (body.mode === "image_edit" && body.inputImageUrls.length !== 1) {
    throw badRequest("图片编辑需要 1 张参考图");
  }
  if (body.mode === "image_fusion" && body.inputImageUrls.length < 2) {
    throw badRequest("多图融合至少需要 2 张参考图");
  }
  if (body.inputImageUrls.length > model.maxReferenceImages) {
    throw badRequest(`${model.label} 最多支持 ${model.maxReferenceImages} 张参考图`);
  }
  if (body.mode === "image_series" && !model.supportsSeries) {
    throw badRequest(`${model.label} 不支持组图生成，请切换 Seedream 5.0 Lite 或 4.x`);
  }
  if (body.mode === "image_series") {
    const maxImages = body.maxImages ?? 4;
    if (body.inputImageUrls.length + maxImages > 15) {
      throw badRequest("参考图数量 + 生成图片数量不能超过 15 张");
    }
  }
  if (body.optimizeMode === "fast" && !model.supportsFastMode) {
    throw badRequest("极速模式仅 Seedream 4.0 支持");
  }
}
