import { createHash, timingSafeEqual } from "node:crypto";
type Env = Record<string,string|undefined>;
const digest = (s:string) => createHash("sha256").update(s).digest();
export function previewDecision(env:Env, authorization:string | null) {
  if(env.AMORA_HOSTED!=="true" || env.AMORA_PUBLIC_SITE==="true") return "allow";
  const pass=env.AMORA_PREVIEW_PASSWORD;
  if(!pass || !/^[A-Za-z0-9_-]{24,128}$/.test(pass)) return "maintenance";
  if(!authorization?.startsWith("Basic ")) return "challenge";
  try {
    const given=Buffer.from(authorization.slice(6),"base64").toString("utf8");
    return timingSafeEqual(digest(given),digest("amora-preview:"+pass)) ? "allow":"challenge";
  } catch { return "challenge"; }
}
