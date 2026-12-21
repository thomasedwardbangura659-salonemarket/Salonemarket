import { cookies } from "next/headers";
import {
  ROTATION_SEED_COOKIE,
  isValidRotationSeed,
  rotationWindow,
} from "@/lib/rotation";

export async function getRotationSeed(): Promise<string> {
  const cookieStore = await cookies();
  const value = cookieStore.get(ROTATION_SEED_COOKIE)?.value;
  return isValidRotationSeed(value) ? value : rotationWindow();
}
