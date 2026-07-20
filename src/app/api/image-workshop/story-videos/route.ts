import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { handler, parseBody, badRequest, unauthorized } from "@/lib/api/response";
import { runInBackground } from "@/lib/cloudflare/env";
import { recordOperation } from "@/lib/db/repositories/operationLogRepo";
import { generateHanddrawStoryProject } from "@/lib/image-workshop/handdraw-story";
import { createImageWorkshopJob, listImageWorkshopJobs, updateImageWorkshopJob } from "@/lib/image-workshop/repository";

const storyVideoSchema = z.object({
  title: z.string().trim().max(80).optional(),
  topic: z.string().trim().min(1).max(4000),
  style: z.string().trim().max(2000).default(""),
  duration: z.number().int().min(35).max(45).default(40),
  model: z.string().trim().min(1).max(80).default("gpt-image-2"),
  size: z.string().trim().min(1).max(24).default("1024x1536"),
  outputFormat: z.enum(["png", "jpeg"]).default("png"),
  watermark: z.boolean().default(false),
  voiceEnabled: z.boolean().default(true),
  voiceName: z.string().trim().min(1).max(80).default("zh-CN-XiaoxiaoNeural"),
  voiceRate: z.string().trim().max(12).default("+0%"),
  voiceVolume: z.string().trim().max(12).default("+0%"),
  bgmVolume: z.number().min(0).max(1).default(0.25),
  narrationVolume: z.number().min(0).max(2).default(1),
});

export async function GET() {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    const jobs = await listImageWorkshopJobs(user.id, { mode: "handdraw_story" });
    return NextResponse.json({ ok: true, data: jobs });
  });
}

export async function POST(req: NextRequest) {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    const startedAt = Date.now();
    const body = await parseBody(req, storyVideoSchema);
    if (body.duration % 5 !== 0) throw badRequest("手绘故事视频时长需要是 35、40 或 45 秒");

    const title = body.title || `手绘故事 ${new Date().toLocaleString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })}`;

    const job = await createImageWorkshopJob({
      ownerId: user.id,
      title,
      mode: "handdraw_story",
      prompt: body.topic,
      model: body.model,
      size: body.size,
      outputFormat: body.outputFormat,
      watermark: body.watermark,
      status: "running",
      metadata: {
        storyDuration: body.duration,
        storyStyle: body.style,
        voiceEnabled: body.voiceEnabled,
        voiceName: body.voiceName,
        voiceRate: body.voiceRate,
        imageModel: body.model,
      },
    });

    try {
      const result = await generateHanddrawStoryProject({
        ownerId: user.id,
        title,
        topic: body.topic,
        style: body.style,
        duration: body.duration,
        voiceEnabled: body.voiceEnabled,
        voiceName: body.voiceName,
        voiceRate: body.voiceRate,
        voiceVolume: body.voiceVolume,
        bgmVolume: body.bgmVolume,
        narrationVolume: body.narrationVolume,
        model: body.model,
        size: body.size,
        outputFormat: body.outputFormat,
        watermark: body.watermark,
      });

      const final = await updateImageWorkshopJob(job.id, user.id, {
        status: "done",
        outputImageUrls: result.storedUrls,
        metadata: {
          ...job.metadata,
          packageUrl: result.packageUrl,
          packageName: result.packageName,
          story: result.story,
          scenePromptCount: result.scenePrompts.length,
        },
      });

      runInBackground(recordOperation({
        userId: user.id,
        category: "image",
        action: "image_workshop.story_video.generate",
        resourceType: "image_workshop_job",
        resourceId: job.id,
        status: "success",
        durationMs: Date.now() - startedAt,
        model: body.model,
        intent: "handdraw_story",
        metadata: {
          count: result.storedUrls.length,
          size: body.size,
          packageUrl: result.packageUrl,
        },
      }));

      return NextResponse.json({ ok: true, data: final ?? job });
    } catch (err) {
      const message = err instanceof Error ? err.message : "手绘故事视频工程生成失败";
      const failed = await updateImageWorkshopJob(job.id, user.id, {
        status: "failed",
        error: message,
      });
      runInBackground(recordOperation({
        userId: user.id,
        category: "image",
        action: "image_workshop.story_video.generate",
        resourceType: "image_workshop_job",
        resourceId: job.id,
        status: "failed",
        durationMs: Date.now() - startedAt,
        model: body.model,
        intent: "handdraw_story",
        errorCode: "story_video_generate_failed",
        errorMessage: message,
      }));
      return NextResponse.json({ ok: true, data: failed ?? job });
    }
  });
}
