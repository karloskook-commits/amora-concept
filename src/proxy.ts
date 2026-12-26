import { NextRequest, NextResponse } from "next/server";
import { previewDecision } from "@/lib/preview-gate";
export function proxy(request:NextRequest) {
  // Health has no store data and the payment endpoint authenticates its own
  // signature, independently of the temporary storefront preview password.
  const pathname = request.nextUrl.pathname;
  if (pathname === "/api/health" || pathname === "/api/payments/live/webhook" || pathname === "/api/payments/live/pix/webhook") return NextResponse.next();
  const decision=previewDecision(process.env,request.headers.get("authorization"));
  if(decision==="allow") return NextResponse.next();
  return new NextResponse(decision==="maintenance" ? "Amora Concept — em preparação." : "Área de prévia privada.", {
    status:decision==="maintenance" ? 503:401,
    headers:{"Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow", ...(decision==="challenge"?{"WWW-Authenticate":'Basic realm="Amora Concept preview", charset="UTF-8"'}:{})},
  });
}
export const config={matcher:["/:path*"]};
