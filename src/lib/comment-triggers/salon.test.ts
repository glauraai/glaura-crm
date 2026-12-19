import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({
  salonFind: vi.fn(), salonCreate: vi.fn(), prospectFind: vi.fn(), convert: vi.fn(), convUpdate: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  prisma: {
    salon: { findFirst: m.salonFind, create: m.salonCreate },
    prospect: { findFirst: m.prospectFind },
    instagramConversation: { updateMany: m.convUpdate },
    $transaction: (fn: (tx: unknown) => unknown) => fn({}),
  },
}));
vi.mock("@/lib/prospection/convert", () => ({ convertProspectInTx: m.convert }));
vi.mock("@/lib/slugs", () => ({ uniqueSalonSlug: async (name: string) => name.replace(/\W/g, "-") }));
import { ensureCommenterSalon, linkConversationSalon } from "./salon";

beforeEach(() => {
  vi.clearAllMocks();
  m.salonFind.mockResolvedValue(null); m.prospectFind.mockResolvedValue(null);
  m.salonCreate.mockResolvedValue({ id: "new" }); m.convUpdate.mockResolvedValue({ count: 1 });
});

it("reuses the salon that already has this Instagram handle", async () => {
  m.salonFind.mockResolvedValue({ id: "s1" });
  expect(await ensureCommenterSalon("@Lea.Beauty", "owner")).toBe("s1");
  expect(m.salonFind).toHaveBeenCalledWith(expect.objectContaining({ where: { instagram: "lea.beauty", archivedAt: null } }));
  expect(m.salonCreate).not.toHaveBeenCalled();
});
it("uses the salon of an already converted prospect", async () => {
  m.prospectFind.mockResolvedValue({ id: "p1", salonId: "s2" });
  expect(await ensureCommenterSalon("lea.beauty", "owner")).toBe("s2");
  expect(m.convert).not.toHaveBeenCalled();
});
it("converts a matching prospect so the salon gets its full details", async () => {
  m.prospectFind.mockResolvedValue({ id: "p1", salonId: null });
  m.convert.mockResolvedValue("s3");
  expect(await ensureCommenterSalon("lea.beauty", "owner")).toBe("s3");
  expect(m.convert).toHaveBeenCalledWith({}, expect.objectContaining({ id: "p1" }), "owner");
});
it("creates a minimal Instagram salon when nothing matches", async () => {
  expect(await ensureCommenterSalon("lea.beauty", null)).toBe("new");
  expect(m.salonCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ name: "@lea.beauty", instagram: "lea.beauty", source: "MANUAL", sourceLabel: "Instagram — commentaire" }) });
});
it("skips a prospect conversion without an owner and creates a plain salon", async () => {
  m.prospectFind.mockResolvedValue({ id: "p1", salonId: null });
  expect(await ensureCommenterSalon("lea.beauty", null)).toBe("new");
  expect(m.convert).not.toHaveBeenCalled();
});
it("does nothing for a missing or invalid handle", async () => {
  expect(await ensureCommenterSalon(null, "owner")).toBeNull();
  expect(await ensureCommenterSalon("not a handle!", "owner")).toBeNull();
  expect(m.salonFind).not.toHaveBeenCalled();
});
it("links the conversation only when it has no salon yet", async () => {
  m.salonFind.mockResolvedValue({ id: "s1" });
  await linkConversationSalon("acc:u1", "lea.beauty", "owner");
  expect(m.convUpdate).toHaveBeenCalledWith({ where: { id: "acc:u1", salonId: null }, data: { salonId: "s1" } });
});
