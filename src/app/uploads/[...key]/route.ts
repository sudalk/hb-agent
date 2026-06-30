import { type NextRequest } from "next/server";
import { getStoredFile } from "@/lib/storage/fileStorage";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ key: string[] }> },
) {
  const { key } = await params;
  const relativeUrl = `/uploads/${key.join("/")}`;
  const file = await getStoredFile(relativeUrl);

  if (!file) {
    return new Response("Not found", { status: 404 });
  }

  return new Response(new Blob([new Uint8Array(file.bytes)], { type: file.mime }), {
    headers: {
      "Content-Type": file.mime,
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
