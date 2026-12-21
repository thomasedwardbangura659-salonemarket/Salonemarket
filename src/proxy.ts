import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";
import {
  ROTATION_SEED_COOKIE,
  createRotationSeed,
  isValidRotationSeed,
} from "@/lib/rotation";

export async function proxy(request: NextRequest) {
  const existing = request.cookies.get(ROTATION_SEED_COOKIE)?.value;
  const seed = isValidRotationSeed(existing) ? existing : createRotationSeed();
  const issued = seed !== existing;
  if (issued) {
    request.cookies.set(ROTATION_SEED_COOKIE, seed);
  }
  const response = await updateSession(request);
  if (issued) {
    response.cookies.set(ROTATION_SEED_COOKIE, seed, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
    });
  }
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
