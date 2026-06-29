// POST /api/upload — upload an image (multipart/form-data)
//
// Returns: { url, width, height, mime, size }
// The image dimensions are read via the `sharp` package.

import { NextResponse, type NextRequest } from "next/server";
import sharp from "sharp";
import { storeFile } from "@/lib/storage/fileStorage";
import { handler, badRequest } from "@/lib/api/response";

const MAX_SIZE = 10 * 1024 * 1024; // 10 MB
const ALLOWED_MIMES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

export async function POST(req: NextRequest) {
  return handler(async () => {
    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      throw badRequest("No file uploaded (expected field 'file')");
    }
    if (file.size > MAX_SIZE) {
      throw badRequest(`File too large (max ${MAX_SIZE / 1024 / 1024}MB)`);
    }
    if (!ALLOWED_MIMES.includes(file.type)) {
      throw badRequest(`Unsupported mime: ${file.type}. Allowed: ${ALLOWED_MIMES.join(", ")}`);
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "png";

    // Read dimensions
    const metadata = await sharp(bytes).metadata();
    const width = metadata.width ?? 0;
    const height = metadata.height ?? 0;

    const stored = await storeFile(bytes, file.type, ext);

    return NextResponse.json({
      ok: true,
      data: {
        url: stored.url,
        width,
        height,
        mime: stored.mime,
        size: stored.size,
        filename: file.name,
      },
    });
  });
}
