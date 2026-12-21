"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isAdmin, requireInboxMember } from "@/lib/access";
import { buildAuthorizeUrl, disconnectAccount } from "./connect";
import { STATE_COOKIE, STATE_TTL_MS, issueState } from "./connect-state";

export async function startInstagramConnect(fd: FormData) {
  const user = await requireInboxMember();
  let target: string;
  try {
    const { state, cookie } = issueState(user.id);
    // Only admins may request comment access (test accounts only: the permission is not approved for others).
    target = buildAuthorizeUrl(state, isAdmin(user) && fd.get("comments") === "on");
    (await cookies()).set(STATE_COOKIE, cookie, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: STATE_TTL_MS / 1000 });
  } catch (error) {
    redirect(`/instagram/compte?error=${encodeURIComponent(error instanceof Error ? error.message : "Connexion impossible.")}`);
  }
  redirect(target);
}

export async function disconnectInstagram() {
  const user = await requireInboxMember();
  try {
    await disconnectAccount(user.id);
  } catch (error) {
    redirect(`/instagram/compte?error=${encodeURIComponent(error instanceof Error ? error.message : "Déconnexion impossible.")}`);
  }
  redirect("/instagram/compte?disconnected=1");
}
