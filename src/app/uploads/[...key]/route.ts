import { type NextRequest } from "next/server";
import { getStoredFile } from "@/lib/storage/fileStorage";
import { getSession } from "@/lib/auth/session";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ key: string[] }> },
) {
  const user = await getSession();
  if (!user) {
    return new Response("Unauthorized", { status: 401 });
  }
  const { key } = await params;
  const relativeUrl = `/uploads/${key.join("/")}`;
  const file = await getStoredFile(relativeUrl);

  if (!file) {
    return new Response("Not found", { status: 404 });
  }

  return new Response(new Blob([new Uint8Array(file.bytes)], { type: file.mime }), {
    headers: {
      "Content-Type": file.mime,
      "Cache-Control": "private, max-age=3600",
    },
  });
}
