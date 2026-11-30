import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { Sidebar } from "@/components/Sidebar";
import { ViewAsStopButton } from "@/components/ViewAsControls";
import { VIEW_AS_COOKIE, getViewAsSecret, verifyViewAs } from "@/lib/impersonation";
import { cookies } from "next/headers";
import { roleLabel } from "@/lib/roles";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  let expiry = "";
  if (session.impersonator) {
    const secret = getViewAsSecret();
    const payload = secret ? verifyViewAs((await cookies()).get(VIEW_AS_COOKIE)?.value, secret) : null;
    if (payload) expiry = ` · expire à ${new Date(payload.expiresAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" })}`;
  }

  return (
    <div className="min-h-screen bg-slate-50">
      {session.impersonator && (
        <div role="status" className="flex flex-wrap items-center justify-center gap-3 bg-rose-600 px-4 py-2 text-sm font-medium text-white">
          <span>Tu vois le CRM en tant que {session.user.name ?? session.user.email} ({roleLabel(session.user.role)}) — lecture seule{expiry}</span>
          <ViewAsStopButton />
        </div>
      )}
      <div className="flex min-h-screen">
        <Sidebar user={session.user} />
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
