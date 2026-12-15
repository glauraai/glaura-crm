/** Firestore collection paths and Storage conventions shared with the Flutter admin / portal. */
export const CATEGORIES_PATH = "categories/service/list";
export const SUBCATEGORIES = "subcategories";
export const SERVICES = "services";
export const AGENTS = "agents";

export const CATEGORY_IMAGE_FOLDER = "images/categories";
export const MAX_CATEGORY_IMAGE_BYTES = 1_048_576; // same 1 MB cap as Flutter
export const IMAGE_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;
export type ImageType = keyof typeof IMAGE_TYPES;

/** Storage object path: `images/categories/<timestamp>` like Flutter, plus a random suffix to avoid collisions. */
export function categoryImagePath(now: Date, suffix: string): string {
  return `${CATEGORY_IMAGE_FOLDER}/${now.toISOString()}-${suffix}`;
}

/** Firebase download URL (the format Flutter's getDownloadURL stores), for an object saved with a download token. */
export function downloadUrl(bucket: string, path: string, token: string): string {
  return `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
}

/** Sniffs the real image type from magic bytes (never trust the client-supplied mime). */
export function detectImageType(b: Uint8Array): ImageType | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  const ascii = (from: number, s: string) => [...s].every((c, i) => b[from + i] === c.charCodeAt(0));
  if (b.length >= 12 && ascii(0, "RIFF") && ascii(8, "WEBP")) return "image/webp";
  return null;
}

export type ImageCheck = { ok: true; type: ImageType } | { ok: false; error: string };

export function checkImage(bytes: Uint8Array): ImageCheck {
  if (bytes.length === 0) return { ok: false, error: "Image vide." };
  if (bytes.length > MAX_CATEGORY_IMAGE_BYTES) return { ok: false, error: "L’image doit faire moins de 1 Mo." };
  const type = detectImageType(bytes);
  return type ? { ok: true, type } : { ok: false, error: "Format d’image non pris en charge (JPEG, PNG ou WebP)." };
}
