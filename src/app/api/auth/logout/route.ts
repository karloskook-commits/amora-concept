import { NextRequest, NextResponse } from "next/server";
import { currentUser, destroySession } from "@/lib/auth";
import { ACCOUNT_CHANGED_MESSAGE, EXPECTED_ACCOUNT_HEADER, expectedAccountMatches } from "@/lib/session-identity";
export async function POST(request: NextRequest) {
  const user = await currentUser();
  if (!user?.active || !expectedAccountMatches(request.headers.get(EXPECTED_ACCOUNT_HEADER), user.id))
    return NextResponse.json({ error: ACCOUNT_CHANGED_MESSAGE }, { status: 409 });
  await destroySession();
  return NextResponse.json({ ok: true });
}
