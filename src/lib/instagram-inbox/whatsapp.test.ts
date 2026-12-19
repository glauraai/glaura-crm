import { beforeEach, describe, expect, it, vi } from "vitest";
const db = vi.hoisted(() => ({ find: vi.fn(), update: vi.fn(), raw: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { instagramConversation: { findUnique: db.find, updateMany: db.update }, $queryRaw: db.raw } }));
import { waDigits } from "@/lib/phone";
import { linkWhatsappSalon, sendWhatsappText } from "./whatsapp";

describe("waDigits", () => {
  it.each([["06 12 34 56 78", "33612345678"], ["+33 6 12 34 56 78", "33612345678"], ["0033612345678", "33612345678"], ["33612345678", "33612345678"], ["+44 7700 900123", "447700900123"], ["", ""]])("%s → %s", (input, out) => expect(waDigits(input)).toBe(out));
});

describe("linkWhatsappSalon", () => {
  beforeEach(() => { vi.resetAllMocks(); db.find.mockResolvedValue({ salonId: null }); });
  it("links on a single match across phone formats", async () => {
    db.raw.mockResolvedValue([{ id: "s1", phone: "06 12 34 56 78" }]);
    expect(await linkWhatsappSalon("crm_whatsapp:33612345678", "33612345678")).toBe("s1");
    expect(db.update).toHaveBeenCalledWith({ where: { id: "crm_whatsapp:33612345678", salonId: null }, data: { salonId: "s1" } });
  });
  it("does not link when two salons share the number", async () => {
    db.raw.mockResolvedValue([{ id: "s1", phone: "0612345678" }, { id: "s2", phone: "+33612345678" }]);
    expect(await linkWhatsappSalon("c", "33612345678")).toBeNull(); expect(db.update).not.toHaveBeenCalled();
  });
  it("ignores candidates whose normalized number differs", async () => {
    db.raw.mockResolvedValue([{ id: "s1", phone: "0712345678" }]);
    expect(await linkWhatsappSalon("c", "33612345678")).toBeNull(); expect(db.update).not.toHaveBeenCalled();
  });
  it("does nothing when already linked", async () => {
    db.find.mockResolvedValue({ salonId: "s9" });
    expect(await linkWhatsappSalon("c", "33612345678")).toBeNull(); expect(db.raw).not.toHaveBeenCalled();
  });
});

describe("sendWhatsappText", () => {
  const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
  beforeEach(() => { vi.stubEnv("CRM_INSTAGRAM_SECRET", "s3"); vi.stubEnv("GLAURA_API_URL", "https://api.test"); });
  it("posts {to,text} with the CRM secret and returns the message id", async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply(200, { messageId: "wamid.1" })); vi.stubGlobal("fetch", fetchMock);
    expect(await sendWhatsappText("336", "Salut")).toEqual({ messageId: "wamid.1" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.test/crm/whatsapp/send"); expect(init.headers["X-Crm-Secret"]).toBe("s3"); expect(JSON.parse(init.body)).toEqual({ to: "336", text: "Salut" });
  });
  it("maps 409 WINDOW_CLOSED and other failures to French messages", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(409, { error: "WINDOW_CLOSED" })));
    await expect(sendWhatsappText("336", "x")).rejects.toThrow("La fenêtre de réponse de 24 heures est fermée.");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(502, { error: "SEND_FAILED" })));
    await expect(sendWhatsappText("336", "x")).rejects.toThrow("L’envoi WhatsApp a échoué");
  });
});
