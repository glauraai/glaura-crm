import "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: string;
      outboundAccess?: boolean;
      name?: string | null;
      email?: string | null;
      image?: string | null;
    };
    /** Set when an admin is viewing the CRM as another member (read-only). */
    impersonator?: { id: string; email?: string | null; name?: string | null };
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    uid?: string;
    role?: string;
    outboundAccess?: boolean;
  }
}
