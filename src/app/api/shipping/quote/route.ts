import { ACCOUNT_CHANGED_MESSAGE, EXPECTED_ACCOUNT_HEADER, expectedAccountMatches } from "@/lib/session-identity";
import { NextRequest, NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { checkoutInput, loadCheckout, shippingOptions } from "@/lib/shipping";
import { signQuote } from "@/lib/shipping-core";

export async function POST(request: NextRequest) {
  const user = await currentUser();
  if (!user?.active) return NextResponse.json({ error: "Entre na sua conta para calcular o frete." }, { status: 401 });
  if (!expectedAccountMatches(request.headers.get(EXPECTED_ACCOUNT_HEADER), user.id))
    return NextResponse.json({ error: ACCOUNT_CHANGED_MESSAGE }, { status: 409 });
  const parsed = checkoutInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "Confira a sacola." }, { status: 400 });
  try {
    const checkout = await loadCheckout(user.id, parsed.data);
    const options = await shippingOptions(parsed.data, checkout);
    const expiresAt = Date.now() + 15 * 60 * 1000;
    return NextResponse.json({
      subtotalCents: checkout.subtotal, expiresAt,
      options: options.map(option => ({ ...option,
        token: signQuote({ ...checkout.identity, option, expiresAt }, process.env.AUTH_SECRET || "") })),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível calcular o frete." }, { status: 400 });
  }
}
