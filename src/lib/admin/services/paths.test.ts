import { describe, expect, it } from "vitest";
import { categoryImagePath, checkImage, detectImageType, downloadUrl, MAX_CATEGORY_IMAGE_BYTES } from "./paths";

const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0]);
const webp = new Uint8Array([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBP")]);

describe("storage conventions", () => {
  it("builds images/categories paths and Firebase download URLs", () => {
    const p = categoryImagePath(new Date("2026-01-02T03:04:05.000Z"), "ab12");
    expect(p).toBe("images/categories/2026-01-02T03:04:05.000Z-ab12");
    const url = downloadUrl("glaura-user-media-eu", `${p}.jpg`, "tok");
    expect(url).toBe("https://firebasestorage.googleapis.com/v0/b/glaura-user-media-eu/o/images%2Fcategories%2F2026-01-02T03%3A04%3A05.000Z-ab12.jpg?alt=media&token=tok");
  });
});

describe("image validation", () => {
  it("detects jpeg, png, webp from magic bytes", () => {
    expect(detectImageType(jpeg)).toBe("image/jpeg");
    expect(detectImageType(png)).toBe("image/png");
    expect(detectImageType(webp)).toBe("image/webp");
    expect(detectImageType(new Uint8Array([1, 2, 3, 4]))).toBeNull();
  });
  it("rejects empty, oversized and non-image files", () => {
    expect(checkImage(new Uint8Array())).toMatchObject({ ok: false });
    expect(checkImage(new Uint8Array([...jpeg, ...new Uint8Array(MAX_CATEGORY_IMAGE_BYTES)]))).toMatchObject({ ok: false, error: expect.stringContaining("1 Mo") });
    expect(checkImage(new Uint8Array(Buffer.from("<svg></svg>")))).toMatchObject({ ok: false });
    expect(checkImage(png)).toEqual({ ok: true, type: "image/png" });
  });
  it("accepts exactly 1 MB", () => {
    const b = new Uint8Array(MAX_CATEGORY_IMAGE_BYTES);
    b.set(jpeg);
    expect(checkImage(b).ok).toBe(true);
  });
});
