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

const generateSchema = z.object({
  prompt: z.string().min(1).max(4000),
  size: z.enum(["1024x1024", "512x512", "256x256"]).default("1024x1024"),
  n: z.number().int().min(1).max(4).default(1),
  model: z.string().optional(),
});

export async function POST(req: NextRequest) {
  return handler(async () => {
    const body = await parseBody(req, generateSchema);
    const images = await llmGenerateImage({
      prompt: body.prompt,
      size: body.size,
      n: body.n,
      model: body.model,
    });
    return NextResponse.json({
      ok: true,
      data: {
        images,
        stub_mode: llmImageStubMode(),
      },
    });
  });
}
