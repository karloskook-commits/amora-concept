import { readFile } from "node:fs/promises";
import path from "node:path";
import { mediaDirectory, mediaContentType, validMediaFilename } from "@/lib/media-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(_request: Request, context: {params:Promise<{filename:string}>}) {
  const {filename} = await context.params;
  if (!validMediaFilename(filename)) return new Response(null,{status:404});
  try {
    const bytes=await readFile(path.join(mediaDirectory(),filename));
    if (bytes.length > 5*1024*1024) return new Response(null,{status:404});
    return new Response(new Uint8Array(bytes), {
      headers: {"Content-Type":mediaContentType(filename), "X-Content-Type-Options":"nosniff", "Cache-Control":"public, max-age=3600"},
    });
  } catch { return new Response(null,{status:404}); }
}
