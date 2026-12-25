import path from "node:path";

export function validMediaFilename(filename: string) {
  return /^[a-zA-Z0-9_-]{1,160}\.(?:jpg|jpeg|png|webp)$/i.test(filename);
}
export function mediaDirectory(env: Record<string,string|undefined> = process.env, root = process.cwd()) {
  if (env.AMORA_HOSTED === "true") {
    if (env.AMORA_DATA_DIR !== "/var/data") throw new Error("Configure o disco persistente /var/data.");
    return "/var/data/uploads";
  }
  return path.join(root, "public", "uploads");
}
export function imageExtension(bytes: Uint8Array): "png" | "jpg" | "webp" | null {
  if (bytes.length < 12) return null;
  const b = Buffer.from(bytes);
  if (b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return "png";
  if (b[0] === 255 && b[1] === 216 && b[2] === 255) return "jpg";
  if (b.toString("ascii",0,4) === "RIFF" && b.toString("ascii",8,12) === "WEBP") return "webp";
  return null;
}
export function mediaContentType(filename: string) {
  const ext = path.extname(filename).toLowerCase();
  return ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
}
