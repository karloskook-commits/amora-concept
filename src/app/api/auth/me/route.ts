import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
export async function GET() {
  const user = await currentUser();
  return NextResponse.json({ user: user?.active ? user : null }, { headers: { "Cache-Control": "no-store" } });
}
