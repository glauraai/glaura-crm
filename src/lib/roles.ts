export type AppRole = "ADMIN" | "MANAGER" | "COMMERCIAL" | "INSTAGRAM";

export const ROLE_OPTIONS: readonly AppRole[] = ["COMMERCIAL", "MANAGER", "ADMIN"] as const;

export const ROLE_LABELS: Record<AppRole, string> = {
  ADMIN: "Administrateur",
  MANAGER: "Manager",
  COMMERCIAL: "Commercial",
  INSTAGRAM: "Instagram",
};

export const ROLE_WORKSPACE_LABELS: Record<AppRole, string> = {
  ADMIN: "Administration",
  MANAGER: "Direction commerciale",
  COMMERCIAL: "Espace commercial",
  INSTAGRAM: "Espace Instagram",
};

export function isAdmin(user?: { role?: string | null } | null): boolean {
  return user?.role === "ADMIN";
}

export function isManager(user?: { role?: string | null } | null): boolean {
  return user?.role === "MANAGER";
}

/** True for ADMIN and MANAGER (sales leadership — full team scope). */
export function isManagerOrAdmin(user?: { role?: string | null } | null): boolean {
  return user?.role === "ADMIN" || user?.role === "MANAGER";
}

export function roleLabel(role?: string | null): string {
  return (role && ROLE_LABELS[role as AppRole]) || ROLE_LABELS.COMMERCIAL;
}

export function roleWorkspaceLabel(role?: string | null): string {
  return (role && ROLE_WORKSPACE_LABELS[role as AppRole]) || ROLE_WORKSPACE_LABELS.COMMERCIAL;
}

/** Shared Instagram-desk login: sees only the Instagram section of the CRM. */
export function isInstagramOnly(user?: { role?: string | null } | null): boolean {
  return user?.role === "INSTAGRAM";
}

/** Full Instagram desk (every conversation, automations, outbound): managers, admins and the Instagram-only login. */
export function hasInstagramDesk(user?: { role?: string | null } | null): boolean {
  return isManagerOrAdmin(user) || isInstagramOnly(user);
}

/** The only app sections an INSTAGRAM-role session may open (the sidebar's Instagram group). */
export const INSTAGRAM_ONLY_PATHS = ["/instagram", "/whatsapp", "/automatisations", "/outbound"] as const;
export const INSTAGRAM_ONLY_HOME = "/instagram";

export function isPathAllowedForInstagramOnly(pathname: string): boolean {
  return INSTAGRAM_ONLY_PATHS.some(base => pathname === base || pathname.startsWith(`${base}/`));
}
