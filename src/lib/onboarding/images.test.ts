import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { save } = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("@/lib/firebase-admin", () => ({
  MEDIA_BUCKET: "glaura-user-media-eu",
  getMediaBucket: () => ({ file: () => ({ save }) }),
}));

import { rehostSalonImages } from "./images";

beforeEach(() => {
  save.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(new Uint8Array(2000), { status: 200 })),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("rehostSalonImages", () => {
  it("stores the files in the EU bucket but saves images.glaura.ai links (the bucket is private)", async () => {
    const warnings: string[] = [];
    const result = await rehostSalonImages("uid1", ["https://cdn.example/a.jpg", "https://cdn.example/b.jpg"], 1700, warnings);

    expect(result.salonImages).toEqual([
      "https://images.glaura.ai/salon_images/uid1_0-1700.jpg",
      "https://images.glaura.ai/salon_images/uid1_1-1700.jpg",
    ]);
    expect(result.profileImg).toBe("https://images.glaura.ai/profile_images/uid1_1700.jpg");
    expect(JSON.stringify(result)).not.toContain("storage.googleapis.com");
    expect(save).toHaveBeenCalledTimes(3);
    expect(warnings).toEqual([]);
  });
});
