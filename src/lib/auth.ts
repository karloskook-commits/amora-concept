import { SignJWT, jwtVerify } from "jose";
import { cookies, headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { EXPECTED_ACCOUNT_HEADER, expectedAccountMatches } from "./session-identity";

const COOKIE_NAME = "amora_session";
function secret() {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32) throw new Error("Configure AUTH_SECRET com pelo menos 32 caracteres no arquivo .env.");
  return new TextEncoder().encode(value);
}

export async function createSession(user: { id: string; role: string; name: string }) {
  const token = await new SignJWT({ role: user.role, name: user.name })
    .setProtectedHeader({ alg: "HS256" }).setSubject(user.id)
    .setIssuedAt().setExpirationTime("7d").sign(secret());
  const jar = await cookies();
  jar.set(COOKIE_NAME, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 7 });
}

export async function destroySession() {
  const jar = await cookies();
  jar.delete(COOKIE_NAME);
}

export async function currentUser() {
  const jar = await cookies();
  const token = jar.get(COOKIE_NAME)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    if (!payload.sub) return null;
    // A stale-page marker never grants access; it only rejects a different cookie.
    const expected = (await headers()).get(EXPECTED_ACCOUNT_HEADER);
    if (!expectedAccountMatches(expected, payload.sub, false)) return null;
    return await prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true, name: true, email: true, role: true, phone: true, active: true } });
  } catch { return null; }
}

export async function requireAdmin() {
  const user = await currentUser();
  if (!user || user.role !== "ADMIN" || !user.active) return null;
  return user;
}
