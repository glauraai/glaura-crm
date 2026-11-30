/**
 * Re-hosts external salon images (Planity/Treatwell CDN URLs) into the EU media
 * bucket so the apps + website render them.
 *
 * WHY: `cdnImageUrl` (the goglow apps' image_utils.dart) only rewrites
 * `firebasestorage.googleapis.com` / `storage.googleapis.com` hosts to the
 * images.glaura.ai CDN — an external Planity CDN URL is passed through and does
 * NOT render in the salon page. Every live salon stores Firebase/GCS URLs, and
 * `salon_images` is read as an ARRAY (`List<String>.from`), not a comma-joined
 * string. So onboarding must download each image and upload it to the EU bucket
 * ([MEDIA_BUCKET] = glaura-user-media-eu), matching
 * goglow-firebase/functions/helpers/uploadSalonImages.js but on the EU bucket
 * the apps migrated to (user_media_storage.dart).
 *
 * Returns `https://images.glaura.ai/<path>` URLs. The bucket is private: a
 * direct `storage.googleapis.com/<bucket>/<path>` link answers 403, so the
 * portal, emails and marketing cards could not show it. images.glaura.ai is the
 * CDN that reads the bucket; the apps and the website render it as-is.
 */

import { getMediaBucket } from "@/lib/firebase-admin";

/** Public CDN in front of the EU media bucket (same as the portal's imageCdnUrl). */
const IMAGE_CDN = "https://images.glaura.ai";

/** Cap on how many gallery images we re-host per salon. */
const MAX_IMAGES = 12;

export interface RehostedImages {
  /** Main picture (its own `profile_images/` object), or "" when none hosted. */
  profileImg: string;
  /** Gallery — the re-hosted image URLs, in order. Empty when none hosted. */
  salonImages: string[];
}

function isCloudinary(url: string): boolean {
  return url.includes("res.cloudinary.com");
}

/**
 * Forces a Cloudinary/Planity delivery URL to serve JPEG. Planity uses
 * `.../image/upload/q_auto,f_auto/<id>`, and `f_auto` yields WebP to most
 * clients; swapping it for `f_jpg` guarantees a broadly-renderable JPEG.
 */
function forceJpg(url: string): string {
  return url.replace(/\/image\/upload\/([^/]*)\//, (_m, transforms: string) => {
    const kept = transforms.split(",").filter((t) => t && !/^f_/.test(t));
    kept.push("f_jpg");
    return `/image/upload/${kept.join(",")}/`;
  });
}

async function fetchImage(url: string): Promise<Buffer | null> {
  try {
    const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length >= 1000 ? buf : null;
  } catch {
    return null;
  }
}

/**
 * Downloads one image (forcing JPEG for Cloudinary) and uploads it to the EU
 * media bucket. Returns its images.glaura.ai URL, or null on failure.
 *
 * The bucket uses uniform bucket-level access and is NOT publicly readable, so
 * per-object `makePublic()` is rejected and direct GCS links 403; files are
 * served through the images.glaura.ai CDN only.
 */
async function hostOne(url: string, storagePath: string): Promise<string | null> {
  const buf = await fetchImage(isCloudinary(url) ? forceJpg(url) : url);
  if (!buf) return null;
  const file = getMediaBucket().file(storagePath);
  await file.save(buf, {
    resumable: false,
    contentType: "image/jpeg",
    metadata: { metadata: { originalUrl: url, uploadedBy: "crm-onboarding" } },
  });
  return `${IMAGE_CDN}/${storagePath}`;
}

/**
 * Re-hosts up to [MAX_IMAGES] of `imageUrls` into the EU media bucket under
 * `salon_images/<ownerId>_<i>-<now>.jpg`, plus a dedicated main image under
 * `profile_images/<ownerId>_<now>.jpg`. `now` is injected (epoch ms) so paths
 * are unique per run (busts the CDN's immutable cache) and the function stays
 * deterministic. Never throws — download/upload failures are recorded in
 * `warnings` and simply drop that image.
 *
 * IMPORTANT: both prefixes use a FLAT, single-segment object name
 * (`salon_images/<x>.jpg`, not `salon_images/<owner>/<x>.jpg`). The Firebase
 * Storage rules (`match /salon_images/{fileName}`) and the images.glaura.ai CDN
 * only grant public read to single-segment objects — a nested path is
 * read-denied (403) and 404s through the CDN, so the gallery would not render.
 */
export async function rehostSalonImages(
  ownerId: string,
  imageUrls: readonly string[],
  now: number,
  warnings: string[],
): Promise<RehostedImages> {
  const urls = [...new Set(imageUrls.map((u) => u.trim()).filter(Boolean))]
    .filter((u) => /^https?:\/\//.test(u))
    .slice(0, MAX_IMAGES);
  if (urls.length === 0) return { profileImg: "", salonImages: [] };

  // Downloads/uploads run concurrently (sequentially they cost ~1s per image);
  // results keep the page order.
  const [hostedImages, main] = await Promise.all([
    Promise.all(
      urls.map(async (url, i) => {
        try {
          const hosted = await hostOne(url, `salon_images/${ownerId}_${i}-${now}.jpg`);
          if (!hosted) warnings.push(`salon image skipped (download failed): ${url}`);
          return hosted;
        } catch (error) {
          warnings.push(`salon image upload failed: ${error instanceof Error ? error.message : String(error)}`);
          return null;
        }
      }),
    ),
    hostOne(urls[0], `profile_images/${ownerId}_${now}.jpg`).catch((error: unknown) => {
      warnings.push(`profile image upload failed: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }),
  ]);

  const salonImages = hostedImages.filter((hosted): hosted is string => hosted !== null);
  if (salonImages.length === 0) return { profileImg: "", salonImages: [] };

  const profileImg = main ?? salonImages[0];

  return { profileImg, salonImages };
}
