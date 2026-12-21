import { readFile } from "node:fs/promises";
import path from "node:path";
import { requireMember } from "@/lib/access";

// Serves the images referenced by the sales playbook (src/content/playbook/playbook.md)
// to signed-in team members only — they live under src/content, not public/, so
// they are never reachable without a session. Drop new images next to playbook.md.

const ROOT = path.join(process.cwd(), "src", "content", "playbook");

const CONTENT_TYPES: Record<string, string> = {
  ".gif": "image/gif",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  await requireMember();
  const segments = (await params).path;
  const file = path.resolve(ROOT, ...segments);
  const type = CONTENT_TYPES[path.extname(file).toLowerCase()];
  if (!file.startsWith(ROOT + path.sep) || !type) return new Response("Introuvable", { status: 404 });
  try {
    const body = await readFile(file);
    return new Response(body, { headers: { "Content-Type": type, "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" } });
  } catch {
    return new Response("Introuvable", { status: 404 });
  }
}
