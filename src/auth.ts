import NextAuth, { type Session } from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { VIEW_AS_COOKIE, canImpersonate, getViewAsSecret, verifyViewAs } from "@/lib/impersonation";

const ALLOWED_GOOGLE_EMAILS = new Set(
  (process.env.ALLOWED_GOOGLE_EMAILS ?? "a.ribeiro@glaura.fr")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean),
);
const isDev = process.env.NODE_ENV !== "production";
const adminEmail = process.env.CRM_ADMIN_EMAIL ?? "admin@glaura.fr";
const adminPassword = process.env.CRM_ADMIN_PASSWORD ?? "";
// Shared Instagram-desk login (role INSTAGRAM): only the Instagram section of the CRM. Disabled while the password is unset.
const instagramEmail = (process.env.CRM_INSTAGRAM_EMAIL ?? "insta@glaura.fr").trim().toLowerCase();
const instagramPassword = process.env.CRM_INSTAGRAM_PASSWORD ?? "";

function secretMatches(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return expected.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

/** One access rule for sign-in and every session refresh (they used to disagree on the admin email). */
function isApprovedMember(email: string, member: { accessGrantedAt: Date | null } | null): boolean {
  return ALLOWED_GOOGLE_EMAILS.has(email) || Boolean(member?.accessGrantedAt) || email === adminEmail.toLowerCase()
    || (Boolean(instagramPassword) && email === instagramEmail);
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    // Always show Google's account chooser so a personal Gmail session isn't picked silently.
    Google({ authorization: { params: { prompt: "select_account" } } }),
    Credentials({
      id: "admin-password",
      name: "Admin password",
      credentials: {
        password: { label: "Mot de passe", type: "password" },
      },
      authorize: async (credentials) => {
        const password = typeof credentials?.password === "string" ? credentials.password : "";
        if (!adminPassword || password !== adminPassword) return null;
        return { id: "admin", email: adminEmail, name: "Admin CRM" };
      },
    }),
    Credentials({
      id: "instagram-password",
      name: "Accès Instagram",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Mot de passe", type: "password" },
      },
      authorize: async (credentials) => {
        const email = typeof credentials?.email === "string" ? credentials.email.trim().toLowerCase() : "";
        const password = typeof credentials?.password === "string" ? credentials.password : "";
        if (email !== instagramEmail || !secretMatches(password, instagramPassword)) return null;
        return { id: "instagram", email: instagramEmail, name: "Équipe Instagram" };
      },
    }),
    // Dev-only quick login so we can build/test without Google OAuth creds.
    ...(isDev
      ? [
          Credentials({
            id: "dev",
            name: "Dev login",
            credentials: {},
            authorize: async () => ({ id: "dev", email: "dev@glaura.fr", name: "Dev Admin" }),
          }),
        ]
      : []),
  ],
  session: { strategy: "jwt" },
  pages: { signIn: "/login", error: "/login" },
  callbacks: {
    async signIn({ profile, user, account }) {
      const email = (profile?.email ?? user?.email ?? "").trim().toLowerCase();
      const member = await prisma.user.findUnique({ where: { email } });
      if (member && !member.active) return false;
      if (account?.provider === "google") {
        const approved = profile?.email_verified === true && isApprovedMember(email, member);
        if (!approved) console.warn("[auth] Google sign-in refused", { email, verified: profile?.email_verified === true, member: Boolean(member) });
        return approved;
      }
      return true;
    },
    // Check membership on every request: disabling an account revokes existing JWTs.
    async jwt({ token, account, profile, user }) {
      const email = (profile?.email ?? user?.email)?.trim().toLowerCase();
      if (account && email) {
        const isPasswordAdmin = account.provider === "admin-password";
        const isInstagramLogin = account.provider === "instagram-password";
        const loginRole = isPasswordAdmin ? "ADMIN" : isInstagramLogin ? "INSTAGRAM" : undefined;
        const name = (profile?.name as string) ?? user?.name ?? null;
        const image = (profile?.picture as string) ?? user?.image ?? null;
        const u = await prisma.user.upsert({
          where: { email },
          update: {
            name: name ?? undefined,
            image: image ?? undefined,
            role: loginRole,
            lastLogin: new Date(),
          },
          create: { email, name, image, role: loginRole ?? (email === "dev@glaura.fr" ? "ADMIN" : "COMMERCIAL") },
        });
        token.uid = u.id;
        token.role = u.role;
      }
      if (!token.uid) return null;
      const member = await prisma.user.findUnique({ where: { id: token.uid as string }, select: { active: true, role: true, email: true, accessGrantedAt: true, outboundAccess: true } });
      if (!member?.active) return null;
      const approved = isApprovedMember(member.email.toLowerCase(), member) || (isDev && member.email === "dev@glaura.fr");
      if (!approved) return null;
      token.role = member.role;
      token.outboundAccess = member.outboundAccess;
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.uid as string;
        session.user.role = token.role as string;
        session.user.outboundAccess = token.outboundAccess === true;
      }
      if (token.role === "ADMIN") await applyViewAs(session, token.uid as string);
      return session;
    },
  },
});

// Admin read-only "view as": swap the session identity for the target, keep the real admin in `impersonator`.
async function applyViewAs(session: Session, adminId: string) {
  const secret = getViewAsSecret();
  if (!secret) return;
  let raw: string | undefined;
  try {
    raw = (await cookies()).get(VIEW_AS_COOKIE)?.value;
  } catch {
    return; // outside a request scope
  }
  const payload = verifyViewAs(raw, secret);
  if (!payload) return;
  const target = await prisma.user.findUnique({ where: { id: payload.targetId }, select: { id: true, email: true, name: true, image: true, role: true, active: true, outboundAccess: true } });
  if (!target || !canImpersonate({ id: adminId, role: "ADMIN" }, target)) return;
  session.impersonator = { id: adminId, email: session.user.email, name: session.user.name };
  session.user.id = target.id;
  session.user.email = target.email;
  session.user.name = target.name;
  session.user.image = target.image;
  session.user.role = target.role;
  session.user.outboundAccess = target.outboundAccess;
}
