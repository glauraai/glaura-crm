import { beforeEach, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  prospectFind: vi.fn(), salonFind: vi.fn(), tourCreate: vi.fn(), tourFindFirst: vi.fn(), tourFindUnique: vi.fn(), tourDelete: vi.fn(),
  stopFindUnique: vi.fn(), stopCreateMany: vi.fn(), stopUpdateMany: vi.fn(), stopUpdate: vi.fn(), stopFindMany: vi.fn(), stopDelete: vi.fn(), activityCreate: vi.fn(),
  user: { id: "rep", role: "COMMERCIAL" } as { id: string; role: string },
}));
vi.mock("@/lib/access", () => ({
  requireMember: async () => db.user,
  isManagerOrAdmin: (u: { role?: string }) => u.role === "ADMIN" || u.role === "MANAGER",
  prospectScope: (u: { id: string }) => ({ OR: [{ assignedToId: u.id }] }),
}));
vi.mock("@/lib/db", () => {
  const tx = { tourStop: { updateMany: db.stopUpdateMany, update: db.stopUpdate, findMany: db.stopFindMany }, activity: { create: db.activityCreate } };
  return { prisma: {
    prospect: { findMany: db.prospectFind }, salon: { findMany: db.salonFind },
    tournee: { create: db.tourCreate, findFirst: db.tourFindFirst, findUnique: db.tourFindUnique, delete: db.tourDelete },
    tourStop: { findUnique: db.stopFindUnique, createMany: db.stopCreateMany, update: db.stopUpdate, delete: db.stopDelete },
    $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx),
  } };
});
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); } }));
import { createTourFromSelection, deleteTour, moveStop, recordStopResult, reopenStop, removeStop } from "./actions";

const form = (entries: [string, string][]) => { const fd = new FormData(); for (const [k, v] of entries) fd.append(k, v); return fd; };
const stopOf = (over: Record<string, unknown> = {}) => ({ id: "s1", tourneeId: "t1", salonId: "salon1", status: "A_FAIRE", tournee: { assignedToId: "rep" }, ...over });

beforeEach(() => {
  vi.clearAllMocks();
  db.user = { id: "rep", role: "COMMERCIAL" };
  db.prospectFind.mockResolvedValue([]); db.salonFind.mockResolvedValue([]);
  db.tourCreate.mockResolvedValue({ id: "t1" });
  db.stopUpdateMany.mockResolvedValue({ count: 1 });
});

it("limits a rep to own/pool prospects and own salons, and creates the tour", async () => {
  db.prospectFind.mockResolvedValue([{ id: "p1", name: "P", address: null, postalCode: "75011" }]);
  db.salonFind.mockResolvedValue([{ id: "salon1", name: "S", address: null, arrondissement: "Paris 2e" }]);
  await expect(createTourFromSelection(form([["stop", "prospect:p1"], ["stop", "salon:salon1"], ["stop", "salon:foreign"]]))).rejects.toThrow("REDIRECT:/tournees/t1");
  const prospectWhere = db.prospectFind.mock.calls[0][0].where.AND;
  expect(prospectWhere[1].OR).toContainEqual({ status: "NOUVEAU", assignedToId: null });
  expect(prospectWhere[1].OR).toContainEqual({ OR: [{ assignedToId: "rep" }] });
  expect(db.salonFind.mock.calls[0][0].where.AND[1]).toEqual({ assignedToId: "rep" });
  const data = db.tourCreate.mock.calls[0][0].data;
  expect(data).toMatchObject({ assignedToId: "rep", zone: null });
  expect(data.stops.create.map((s: { salonId: string | null; position: number }) => [s.salonId, s.position])).toEqual([["salon1", 0], [null, 1]]);
});
it("lets managers add any salon", async () => {
  db.user = { id: "boss", role: "MANAGER" };
  db.salonFind.mockResolvedValue([{ id: "x", name: "S", address: null, arrondissement: null }]);
  await expect(createTourFromSelection(form([["stop", "salon:x"]]))).rejects.toThrow("REDIRECT:/tournees/t1");
  expect(db.salonFind.mock.calls[0][0].where.AND[1]).toEqual({});
});
it("errors when nothing accessible remains", async () => {
  await expect(createTourFromSelection(form([["stop", "salon:foreign"]]))).rejects.toThrow("REDIRECT:/tournees?error=");
  expect(db.tourCreate).not.toHaveBeenCalled();
});
it("appends to an owned open tour, skipping duplicates", async () => {
  db.salonFind.mockResolvedValue([{ id: "a", name: "A", address: null, arrondissement: null }, { id: "b", name: "B", address: null, arrondissement: null }]);
  db.tourFindFirst.mockResolvedValue({ id: "t9", stops: [{ prospectId: null, salonId: "a", position: 4 }] });
  await expect(createTourFromSelection(form([["stop", "salon:a"], ["stop", "salon:b"], ["tourneeId", "t9"]]))).rejects.toThrow("REDIRECT:/tournees/t9");
  expect(db.tourFindFirst.mock.calls[0][0].where).toMatchObject({ id: "t9", assignedToId: "rep", zone: null });
  expect(db.stopCreateMany.mock.calls[0][0].data).toEqual([{ prospectId: null, salonId: "b", tourneeId: "t9", position: 5 }]);
});
it("logs an Activity when a salon stop is done", async () => {
  db.stopFindUnique.mockResolvedValue(stopOf());
  await recordStopResult(form([["stopId", "s1"], ["status", "FAIT"], ["channel", "APPEL"], ["outcome", "RDV_PRIS"], ["note", "  super  "]]));
  expect(db.activityCreate.mock.calls[0][0].data).toEqual({ salonId: "salon1", userId: "rep", type: "APPEL", outcome: "RDV pris", notes: "super", source: "MANUAL" });
});
it("does not log an Activity for prospects, skipped stops or unknown outcomes", async () => {
  db.stopFindUnique.mockResolvedValue(stopOf({ salonId: null }));
  await recordStopResult(form([["stopId", "s1"], ["status", "FAIT"], ["outcome", "REFUS"]]));
  db.stopFindUnique.mockResolvedValue(stopOf());
  await recordStopResult(form([["stopId", "s1"], ["status", "PASSE"]]));
  expect(db.activityCreate).not.toHaveBeenCalled();
  await expect(recordStopResult(form([["stopId", "s1"], ["status", "FAIT"], ["outcome", "HACK"], ["tourneeId", "t1"]]))).rejects.toThrow("REDIRECT:/tournees/t1?error=");
});
it("refuses to double-record a stop", async () => {
  db.stopFindUnique.mockResolvedValue(stopOf());
  db.stopUpdateMany.mockResolvedValue({ count: 0 });
  await expect(recordStopResult(form([["stopId", "s1"], ["status", "FAIT"]]))).rejects.toThrow("REDIRECT:");
  expect(db.activityCreate).not.toHaveBeenCalled();
});
it("blocks other reps from touching a stop but allows managers", async () => {
  db.stopFindUnique.mockResolvedValue(stopOf({ tournee: { assignedToId: "someone" } }));
  for (const act of [recordStopResult, reopenStop, removeStop, moveStop]) {
    await expect(act(form([["stopId", "s1"], ["status", "FAIT"], ["direction", "up"]]))).rejects.toThrow("REDIRECT:/tournees?error=");
  }
  expect(db.stopUpdateMany).not.toHaveBeenCalled();
  expect(db.stopDelete).not.toHaveBeenCalled();
  db.user = { id: "boss", role: "MANAGER" };
  await removeStop(form([["stopId", "s1"]]));
  expect(db.stopDelete).toHaveBeenCalledWith({ where: { id: "s1" } });
});
it("reopens a stop clearing its result", async () => {
  db.stopFindUnique.mockResolvedValue(stopOf({ status: "FAIT" }));
  await reopenStop(form([["stopId", "s1"]]));
  expect(db.stopUpdate.mock.calls[0][0].data).toEqual({ status: "A_FAIRE", doneAt: null, outcome: null, channel: null });
});
it("swaps positions with the neighbour", async () => {
  db.stopFindUnique.mockResolvedValue(stopOf());
  db.stopFindMany.mockResolvedValue([{ id: "a", position: 0 }, { id: "s1", position: 3 }, { id: "c", position: 4 }]);
  await moveStop(form([["stopId", "s1"], ["direction", "up"]]));
  expect(db.stopUpdate.mock.calls.map((c) => [c[0].where.id, c[0].data.position])).toEqual([["s1", 0], ["a", 3]]);
});
it("only deletes zone-less tours", async () => {
  db.tourFindUnique.mockResolvedValue({ id: "t1", zone: "paris-11", assignedToId: "rep" });
  await expect(deleteTour(form([["tourneeId", "t1"]]))).rejects.toThrow("REDIRECT:/tournees/t1?error=");
  expect(db.tourDelete).not.toHaveBeenCalled();
  db.tourFindUnique.mockResolvedValue({ id: "t1", zone: null, assignedToId: "rep" });
  await expect(deleteTour(form([["tourneeId", "t1"]]))).rejects.toThrow("REDIRECT:/tournees");
  expect(db.tourDelete).toHaveBeenCalledWith({ where: { id: "t1" } });
});
