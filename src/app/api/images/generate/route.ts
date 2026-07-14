// POST /api/images/generate — direct image generation endpoint.
//
// Body: { prompt, size?, n?, model? }
// Returns: { images: GeneratedImage[] }
//
// This is a convenience endpoint for generating images outside the Agent flow
// (e.g., a "quick generate" button in the toolbar). The Design Agent uses
// the same underlying llmGenerateImage() but goes through the runner.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { llmGenerateImage, llmImageStubMode } from "@/lib/llm/client";
import { handler, parseBody, badRequest } from "@/lib/api/response";
import { unauthorized } from "@/lib/api/response";
import { getSession } from "@/lib/auth/session";
import { runInBackground } from "@/lib/cloudflare/env";
import { recordOperation } from "@/lib/db/repositories/operationLogRepo";

const generateSchema = z.object({
  prompt: z.string().min(1).max(4000),
  size: z.enum(["1024x1024", "512x512", "256x256"]).default("1024x1024"),
  n: z.number().int().min(1).max(4).default(1),
  model: z.string().optional(),
});

export async function POST(req: NextRequest) {
  return handler(async () => {
    const user = await getSession();
    if (!user) throw unauthorized("请先登录");
    const startedAt = Date.now();
    const body = await parseBody(req, generateSchema);
    let images: Awaited<ReturnType<typeof llmGenerateImage>>;
    try {
      images = await llmGenerateImage({
        prompt: body.prompt,
        size: body.size,
        n: body.n,
        model: body.model,
      });
    } catch (err) {
      runInBackground(recordOperation({
        userId: user.id,
        category: "image",
        action: "image.generate",
        resourceType: "direct_image",
        status: "failed",
        durationMs: Date.now() - startedAt,
        model: body.model,
        errorCode: "image_generate_failed",
        errorMessage: err instanceof Error ? err.message : "Image generation failed",
      }));
      throw err;
    }
    runInBackground(recordOperation({
      userId: user.id,
      category: "image",
      action: "image.generate",
      resourceType: "direct_image",
      status: "success",
      durationMs: Date.now() - startedAt,
      model: body.model,
      metadata: { count: images.length, size: body.size },
    }));
    return NextResponse.json({
      ok: true,
      data: {
        images,
        stub_mode: llmImageStubMode(),
      },
    });
  });
}
