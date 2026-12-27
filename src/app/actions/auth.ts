"use server";

import { signIn } from "@/lib/auth";

export async function reconnectGoogleAction() {
  await signIn("google", { redirectTo: "/" });
}
