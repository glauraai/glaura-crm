import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  salon: { findMany: vi.fn() },
  salesTask: { findMany: vi.fn(), findUnique: vi.fn(), upsert: vi.fn(), updateMany: vi.fn() },
  agentSuggestion: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
  instagramConversation: { findMany: vi.fn() },
  instagramMessage: { findFirst: vi.fn() },
}));
const cfgMock = vi.hoisted(() => ({ loadVigieConfig: vi.fn(), resolveVigieAdminId: vi.fn() }));

vi.mock("@/lib/db", () => ({ prisma: db }));
vi.mock("./assignees", () => cfgMock);

import {
  buildLeadReminderContext,
  decideDmOverdue,
  decideLeadAction,
  dmTaskCloseOutcome,
  isDmReplyWindowExpired,
  leadSubmissionAt,
  dmDisplayName,
  dmTaskKey,
  excerpt,
  inboxLink,
  isDmAwaitingReply,
  isLeadTouched,
  leadTaskKey,
  resolveDmAssigneeId,
  runVigieLeadSweep,
  shouldAutoCloseDmTask,
  shouldAutoCloseLeadTask,
} from "./leads";

const H = 3600_000;
// Tue 2026-12-15 10:00 Paris (09:00Z)
const T0 = new Date("2026-12-15T09:00:00Z");
const at = (ms: number) => new Date(T0.getTime() + ms);

describe("isLeadTouched", () => {
  const base = { salonCreatedAt: T0, activities: [], tasks: [] };
  it("false with nothing", () => expect(isLeadTouched(base)).toBe(false));
  it("true with a human activity after creation", () => {
    expect(isLeadTouched({ ...base, activities: [{ userId: "u1", createdAt: at(H) }] })).toBe(true);
  });
  it("ignores system activities (no user) and older ones", () => {
    expect(isLeadTouched({ ...base, activities: [{ userId: null, createdAt: at(H) }, { userId: "u1", createdAt: at(-H) }] })).toBe(false);
  });
  it("true with a completed non-VIGIE task", () => {
    expect(isLeadTouched({ ...base, tasks: [{ doneAt: at(H), requestKey: null }] })).toBe(true);
  });
  it("ignores completed VIGIE tasks and open tasks", () => {
    expect(isLeadTouched({ ...base, tasks: [{ doneAt: at(H), requestKey: "vigie-lead:s:remind" }, { doneAt: null, requestKey: "x" }] })).toBe(false);
  });
});

describe("decideLeadAction", () => {
  const input = { createdAt: T0, touched: false, slaMinutes: 60, escalateHours: 24, hasAdmin: true };
  it("no action before the SLA", () => {
    expect(decideLeadAction({ ...input, now: at(30 * 60_000) })).toMatchObject({ remind: false, escalate: false });
  });
  it("no action exactly at the SLA", () => {
    expect(decideLeadAction({ ...input, now: at(H) }).remind).toBe(false);
  });
  it("reminds after the SLA with minutes late", () => {
    expect(decideLeadAction({ ...input, now: at(H + 15 * 60_000) })).toMatchObject({ remind: true, escalate: false, minutesLate: 15 });
  });
  it("escalates after escalateHours wall clock", () => {
    expect(decideLeadAction({ ...input, now: at(25 * H) })).toMatchObject({ remind: true, escalate: true, hoursUntouched: 25 });
  });
  it("does not escalate without an admin", () => {
    expect(decideLeadAction({ ...input, hasAdmin: false, now: at(25 * H) })).toMatchObject({ remind: true, escalate: false });
  });
  it("does nothing when touched", () => {
    expect(decideLeadAction({ ...input, touched: true, now: at(48 * H) })).toMatchObject({ remind: false, escalate: false });
  });
  it("respects business hours: Saturday 18:30 lead is not late Saturday night", () => {
    const sat = new Date("2026-12-19T17:30:00Z");
    expect(decideLeadAction({ ...input, createdAt: sat, now: new Date("2026-12-20T20:00:00Z") }).remind).toBe(false);
    expect(decideLeadAction({ ...input, createdAt: sat, now: new Date("2026-12-21T08:31:00Z") }).remind).toBe(true);
  });
});

describe("DM decisions", () => {
  const now = at(10 * H);
  const conv = { resolvedAt: null, waitingAt: null, lastInboundAt: at(5 * H), lastMessageAt: at(5 * H) };
  it("awaiting reply when open and last message incoming", () => expect(isDmAwaitingReply(conv, now)).toBe(true));
  it("not awaiting when resolved", () => expect(isDmAwaitingReply({ ...conv, resolvedAt: at(6 * H) }, now)).toBe(false));
  it("not awaiting when waiting", () => expect(isDmAwaitingReply({ ...conv, waitingAt: at(6 * H) }, now)).toBe(false));
  it("not awaiting when we replied last", () => expect(isDmAwaitingReply({ ...conv, lastMessageAt: at(6 * H) }, now)).toBe(false));
  it("not awaiting with no inbound", () => expect(isDmAwaitingReply({ ...conv, lastInboundAt: null }, now)).toBe(false));
  it("not awaiting outside the 24h Meta window", () => {
    expect(isDmAwaitingReply({ ...conv, lastInboundAt: at(-30 * H), lastMessageAt: at(-30 * H) }, now)).toBe(false);
  });
  it("overdue after the SLA", () => {
    expect(decideDmOverdue(conv, now, 120)).toEqual({ overdue: true, minutesLate: 180 });
  });
  it("not overdue within SLA", () => {
    expect(decideDmOverdue(conv, at(6 * H), 120).overdue).toBe(false);
  });
  it("not overdue when not awaiting", () => {
    expect(decideDmOverdue({ ...conv, resolvedAt: now }, now, 120).overdue).toBe(false);
  });
});

describe("resolveDmAssigneeId", () => {
  it("whatsapp goes to admin", () => {
    expect(resolveDmAssigneeId({ channel: "whatsapp", ownerUserId: "r", adminId: "a" })).toBe("a");
  });
  it("instagram goes to the connected rep", () => {
    expect(resolveDmAssigneeId({ channel: "instagram", ownerUserId: "r", adminId: "a" })).toBe("r");
  });
  it("shared admin inbox (no owner) goes to the admin, never the salon owner", () => {
    expect(resolveDmAssigneeId({ channel: "instagram", ownerUserId: null, adminId: "a" })).toBe("a");
    expect(resolveDmAssigneeId({ channel: "instagram", ownerUserId: null, adminId: null })).toBeNull();
  });
});

describe("lead submission clock", () => {
  it("uses lastInboundLeadAt, falling back to createdAt", () => {
    expect(leadSubmissionAt(T0, at(H))).toEqual(at(H));
    expect(leadSubmissionAt(T0, null)).toEqual(T0);
  });
});

describe("DM reply window", () => {
  it("expires after 24h", () => {
    expect(isDmReplyWindowExpired(T0, at(23 * H))).toBe(false);
    expect(isDmReplyWindowExpired(T0, at(25 * H))).toBe(true);
    expect(isDmReplyWindowExpired(null, T0)).toBe(true);
  });
  it("picks the close outcome", () => {
    const open = { id: "c1", resolvedAt: null, waitingAt: null, lastInboundAt: T0, lastMessageAt: T0 };
    expect(dmTaskCloseOutcome(open, dmTaskKey("c1", T0), at(H))).toBeNull();
    expect(dmTaskCloseOutcome({ ...open, resolvedAt: T0 }, dmTaskKey("c1", T0), at(H))).toBe("Résolu automatiquement (VIGIE)");
    expect(dmTaskCloseOutcome(open, dmTaskKey("c1", T0), at(25 * H))).toBe("Fenêtre de réponse 24 h expirée (VIGIE)");
  });
});

describe("auto-close decisions", () => {
  it("lead tasks close when touched, left A_CONTACTER or archived", () => {
    expect(shouldAutoCloseLeadTask({ touched: true, hasContactStageOpp: true, salonArchived: false })).toBe(true);
    expect(shouldAutoCloseLeadTask({ touched: false, hasContactStageOpp: false, salonArchived: false })).toBe(true);
    expect(shouldAutoCloseLeadTask({ touched: false, hasContactStageOpp: true, salonArchived: true })).toBe(true);
    expect(shouldAutoCloseLeadTask({ touched: false, hasContactStageOpp: true, salonArchived: false })).toBe(false);
  });
  it("dm tasks close when conversation is gone, resolved, waiting or answered", () => {
    const open = { id: "c1", resolvedAt: null, waitingAt: null, lastInboundAt: T0, lastMessageAt: T0 };
    expect(shouldAutoCloseDmTask(null)).toBe(true);
    expect(shouldAutoCloseDmTask({ ...open, resolvedAt: T0 })).toBe(true);
    expect(shouldAutoCloseDmTask({ ...open, waitingAt: T0 })).toBe(true);
    expect(shouldAutoCloseDmTask({ ...open, lastMessageAt: at(H) })).toBe(true);
    expect(shouldAutoCloseDmTask(open)).toBe(false);
  });
  it("dm tasks close when a newer inbound message superseded them", () => {
    const open = { id: "c1", resolvedAt: null, waitingAt: null, lastInboundAt: at(H), lastMessageAt: at(H) };
    expect(shouldAutoCloseDmTask(open, dmTaskKey("c1", T0))).toBe(true);
    expect(shouldAutoCloseDmTask(open, dmTaskKey("c1", at(H)))).toBe(false);
  });
});

describe("formatting helpers", () => {
  it("builds keys", () => {
    expect(leadTaskKey("s1", "remind")).toBe("vigie-lead:s1:remind");
    expect(leadTaskKey("s1", "escalate")).toBe("vigie-lead:s1:escalate");
    expect(dmTaskKey("c1", T0)).toBe(`vigie-dm:c1:${T0.getTime()}`);
  });
  it("truncates excerpts to 200 chars and flattens whitespace", () => {
    expect(excerpt("a\n\n b")).toBe("a b");
    expect(excerpt("x".repeat(500)).length).toBe(200);
  });
  it("links to the right inbox", () => {
    expect(inboxLink("whatsapp", "c 1")).toBe("/whatsapp?view=all&conversation=c%201");
    expect(inboxLink("instagram", "c1")).toBe("/instagram?view=all&conversation=c1");
  });
  it("names the contact", () => {
    expect(dmDisplayName({ channel: "instagram", username: "bar", phone: null, salonName: "S" })).toBe("@bar");
    expect(dmDisplayName({ channel: "whatsapp", username: null, phone: "+33600000000", salonName: "S" })).toBe("+33600000000");
    expect(dmDisplayName({ channel: "instagram", username: null, phone: null, salonName: "S" })).toBe("S");
    expect(dmDisplayName({ channel: "instagram", username: null, phone: null, salonName: null })).toBe("contact inconnu");
  });
  it("renders the callback context in French with Paris time and link", () => {
    const ctx = buildLeadReminderContext({ salonId: "s1", createdAt: T0, phone: "+33611", contactName: "Léa", contactEmail: null, minutesLate: 12 });
    expect(ctx).toContain("10:00");
    expect(ctx).toContain("Léa · +33611");
    expect(ctx).toContain("12 min");
    expect(ctx).toContain("/salons/s1");
  });
});

describe("runVigieLeadSweep", () => {
  const now = at(30 * H);
  const cfg = { enabled: true, leadSlaMinutes: 60, dmSlaMinutes: 120, escalateHours: 24, billingAssigneeId: null };

  const leadSalon = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    name: `Salon ${id}`,
    phone: "+33600",
    contactName: null,
    contactEmail: null,
    createdAt: T0,
    lastInboundLeadAt: T0,
    assignedToId: "rep1",
    assignedTo: { name: "Rep Un", email: "rep1@x.fr" },
    opportunities: [{ id: `o-${id}` }],
    activities: [],
    tasks: [],
    ...over,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    cfgMock.loadVigieConfig.mockResolvedValue(cfg);
    cfgMock.resolveVigieAdminId.mockResolvedValue("admin1");
    db.salon.findMany.mockResolvedValue([]);
    db.salesTask.findMany.mockResolvedValue([]);
    db.salesTask.findUnique.mockResolvedValue(null);
    db.salesTask.upsert.mockResolvedValue({});
    db.salesTask.updateMany.mockResolvedValue({ count: 1 });
    db.agentSuggestion.findFirst.mockResolvedValue(null);
    db.agentSuggestion.findMany.mockResolvedValue([]);
    db.agentSuggestion.updateMany.mockResolvedValue({ count: 1 });
    db.agentSuggestion.create.mockResolvedValue({});
    db.instagramConversation.findMany.mockResolvedValue([]);
    db.instagramMessage.findFirst.mockResolvedValue({ text: "Bonjour, je veux un RDV" });
  });

  it("skips when disabled", async () => {
    cfgMock.loadVigieConfig.mockResolvedValue({ ...cfg, enabled: false });
    const res = await runVigieLeadSweep(now);
    expect(res).toEqual({ callbackOverdue: 0, dmOverdue: 0, escalated: 0, suggestionsCreated: 0, suggestionsExpired: 0, tasksAutoClosed: 0, skippedReason: "disabled" });
    expect(db.salon.findMany).not.toHaveBeenCalled();
  });

  it("creates reminder + escalation task + suggestion for a stale untouched lead", async () => {
    db.salon.findMany.mockResolvedValueOnce([leadSalon("s1")]);
    const res = await runVigieLeadSweep(now);
    expect(res).toMatchObject({ callbackOverdue: 1, escalated: 1, suggestionsCreated: 1 });
    const keys = db.salesTask.upsert.mock.calls.map((c) => c[0].where.requestKey);
    expect(keys).toEqual(["vigie-lead:s1:remind", "vigie-lead:s1:escalate"]);
    const remind = db.salesTask.upsert.mock.calls[0][0].create;
    expect(remind).toMatchObject({ assignedToId: "rep1", salonId: "s1", title: "📞 Lead entrant à rappeler · Salon s1" });
    const esc = db.salesTask.upsert.mock.calls[1][0].create;
    expect(esc).toMatchObject({ assignedToId: "admin1", title: "🚨 Lead entrant non traité depuis 30 h · Salon s1" });
    expect(db.agentSuggestion.create.mock.calls[0][0].data).toMatchObject({
      agent: "VIGIE",
      kind: "LEAD_REASSIGN",
      targetType: "SALON",
      salonId: "s1",
      opportunityId: "o-s1",
      assignedToId: "admin1",
      proposedPayload: { fromUserId: "rep1", hoursUntouched: 30 },
    });
  });

  it("does not duplicate a pending suggestion", async () => {
    db.salon.findMany.mockResolvedValueOnce([leadSalon("s1")]);
    db.agentSuggestion.findFirst.mockResolvedValue({ id: "sug" });
    const res = await runVigieLeadSweep(now);
    expect(res.suggestionsCreated).toBe(0);
  });

  it("without admin: reminds the rep, skips escalation", async () => {
    cfgMock.resolveVigieAdminId.mockResolvedValue(null);
    db.salon.findMany.mockResolvedValueOnce([leadSalon("s1")]);
    const res = await runVigieLeadSweep(now);
    expect(res).toMatchObject({ callbackOverdue: 1, escalated: 0, suggestionsCreated: 0 });
    expect(db.salesTask.upsert).toHaveBeenCalledTimes(1);
  });

  it("skips task creation when no assignee can be resolved", async () => {
    cfgMock.resolveVigieAdminId.mockResolvedValue(null);
    db.salon.findMany.mockResolvedValueOnce([leadSalon("s1", { assignedToId: null })]);
    await runVigieLeadSweep(now);
    expect(db.salesTask.upsert).not.toHaveBeenCalled();
  });

  it("ignores touched leads", async () => {
    db.salon.findMany.mockResolvedValueOnce([leadSalon("s1", { activities: [{ userId: "rep1", createdAt: at(H) }] })]);
    const res = await runVigieLeadSweep(now);
    expect(res.callbackOverdue).toBe(0);
    expect(db.salesTask.upsert).not.toHaveBeenCalled();
  });

  it("does not recreate existing tasks", async () => {
    db.salon.findMany.mockResolvedValueOnce([leadSalon("s1")]);
    db.salesTask.findUnique.mockResolvedValue({ id: "t" });
    const res = await runVigieLeadSweep(now);
    expect(res.escalated).toBe(0);
    expect(db.salesTask.upsert).not.toHaveBeenCalled();
  });

  it("caps new tasks at 50 per sweep", async () => {
    db.salon.findMany.mockResolvedValueOnce(Array.from({ length: 60 }, (_, i) => leadSalon(`s${i}`, { createdAt: at(24 * H - 2 * H) })));
    await runVigieLeadSweep(now);
    expect(db.salesTask.upsert).toHaveBeenCalledTimes(50);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("cap"));
  });

  it("logs and continues on per-item errors", async () => {
    db.salon.findMany.mockResolvedValueOnce([leadSalon("bad"), leadSalon("good")]);
    db.salesTask.upsert.mockRejectedValueOnce(new Error("boom"));
    const res = await runVigieLeadSweep(now);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("[VIGIE leads]"), expect.anything());
    expect(res.callbackOverdue).toBe(1);
    expect(db.salesTask.upsert.mock.calls.some((c) => c[0].where.requestKey === "vigie-lead:good:remind")).toBe(true);
  });

  const conv = (over: Record<string, unknown> = {}) => ({
    id: "c1",
    channel: "instagram",
    username: "salon_x",
    phone: null,
    ownerUserId: "rep2",
    resolvedAt: null,
    waitingAt: null,
    lastInboundAt: at(26 * H),
    lastMessageAt: at(26 * H),
    salon: { id: "s9", name: "Salon 9" },
    ...over,
  });

  it("creates a DM task for the owning rep with excerpt and inbox link", async () => {
    db.instagramConversation.findMany.mockResolvedValue([conv()]);
    const res = await runVigieLeadSweep(now);
    expect(res.dmOverdue).toBe(1);
    const create = db.salesTask.upsert.mock.calls[0][0].create;
    expect(create).toMatchObject({
      requestKey: `vigie-dm:c1:${at(26 * H).getTime()}`,
      assignedToId: "rep2",
      salonId: "s9",
      instagramConversationId: "c1",
      title: "💬 Message Instagram sans réponse · @salon_x",
    });
    expect(create.context).toContain("Bonjour, je veux un RDV");
    expect(create.context).toContain("/instagram?view=all&conversation=c1");
  });

  it("routes WhatsApp DMs to the admin", async () => {
    db.instagramConversation.findMany.mockResolvedValue([conv({ channel: "whatsapp", username: null, phone: "+33699", ownerUserId: null })]);
    await runVigieLeadSweep(now);
    const create = db.salesTask.upsert.mock.calls[0][0].create;
    expect(create).toMatchObject({ assignedToId: "admin1", title: "💬 Message WhatsApp sans réponse · +33699" });
    expect(create.context).toContain("/whatsapp?view=all");
  });

  it("skips DMs answered last or within SLA", async () => {
    db.instagramConversation.findMany.mockResolvedValue([
      conv({ lastMessageAt: at(27 * H) }),
      conv({ id: "c2", lastInboundAt: at(30 * H - 30 * 60_000), lastMessageAt: at(30 * H - 30 * 60_000) }),
    ]);
    const res = await runVigieLeadSweep(now);
    expect(res.dmOverdue).toBe(0);
  });

  it("auto-closes resolved lead and dm tasks", async () => {
    db.salesTask.findMany
      .mockResolvedValueOnce([{ id: "t1", salonId: "s1" }])
      .mockResolvedValueOnce([{ id: "t2", requestKey: `vigie-dm:c1:${T0.getTime()}`, instagramConversationId: "c1" }, { id: "t3", requestKey: `vigie-dm:c2:${at(29 * H).getTime()}`, instagramConversationId: "c2" }]);
    db.salon.findMany
      .mockResolvedValueOnce([
        { id: "s1", createdAt: T0, lastInboundLeadAt: T0, archivedAt: null, opportunities: [], activities: [], tasks: [] },
      ])
      .mockResolvedValue([]);
    db.instagramConversation.findMany
      .mockResolvedValueOnce([
        { id: "c1", resolvedAt: now, waitingAt: null, lastInboundAt: T0, lastMessageAt: T0 },
        { id: "c2", resolvedAt: null, waitingAt: null, lastInboundAt: at(29 * H), lastMessageAt: at(29 * H) },
      ])
      .mockResolvedValue([]);
    const res = await runVigieLeadSweep(now);
    expect(res.tasksAutoClosed).toBe(2);
    expect(db.salesTask.updateMany).toHaveBeenCalledWith({
      where: { id: "t1", doneAt: null },
      data: { doneAt: now, outcome: "Résolu automatiquement (VIGIE)" },
    });
    expect(db.salesTask.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "t2", doneAt: null } }));
    expect(db.salesTask.updateMany).not.toHaveBeenCalledWith(expect.objectContaining({ where: { id: "t3", doneAt: null } }));
  });

  it("assigns shared-inbox (no owner) Instagram DMs to the admin, not the salon owner", async () => {
    db.instagramConversation.findMany.mockResolvedValue([conv({ ownerUserId: null })]);
    await runVigieLeadSweep(now);
    expect(db.salesTask.upsert.mock.calls[0][0].create.assignedToId).toBe("admin1");
  });

  it("skips shared-inbox DMs when there is no admin", async () => {
    cfgMock.resolveVigieAdminId.mockResolvedValue(null);
    db.instagramConversation.findMany.mockResolvedValue([conv({ ownerUserId: null })]);
    await runVigieLeadSweep(now);
    expect(db.salesTask.upsert).not.toHaveBeenCalled();
  });

  it("closes DM tasks once the 24h reply window expired", async () => {
    db.salesTask.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: "t9", requestKey: `vigie-dm:c1:${T0.getTime()}`, instagramConversationId: "c1" }]);
    db.instagramConversation.findMany
      .mockResolvedValueOnce([{ id: "c1", resolvedAt: null, waitingAt: null, lastInboundAt: T0, lastMessageAt: T0 }])
      .mockResolvedValue([]);
    await runVigieLeadSweep(now);
    expect(db.salesTask.updateMany).toHaveBeenCalledWith({
      where: { id: "t9", doneAt: null },
      data: { doneAt: now, outcome: "Fenêtre de réponse 24 h expirée (VIGIE)" },
    });
  });

  it("dedupes LEAD_REASSIGN against any suggestion within the escalation window", async () => {
    db.salon.findMany.mockResolvedValueOnce([leadSalon("s1")]);
    await runVigieLeadSweep(now);
    const where = db.agentSuggestion.findFirst.mock.calls[0][0].where;
    expect(where).toMatchObject({ agent: "VIGIE", kind: "LEAD_REASSIGN", salonId: "s1" });
    const cutoff = new Date(now.getTime() - 24 * H);
    expect(where.OR).toEqual([{ status: "PENDING" }, { createdAt: { gte: cutoff } }, { reviewedAt: { gte: cutoff } }]);
  });

  it("expires pending reassign suggestions once the lead is handled", async () => {
    db.agentSuggestion.findMany.mockResolvedValue([{ id: "sg1", salonId: "s1" }]);
    db.salon.findMany
      .mockResolvedValueOnce([{ id: "s1", createdAt: T0, lastInboundLeadAt: T0, archivedAt: null, opportunities: [{ id: "o" }], activities: [{ userId: "u", createdAt: at(H) }], tasks: [] }])
      .mockResolvedValue([]);
    const res = await runVigieLeadSweep(now);
    expect(res.suggestionsExpired).toBe(1);
    expect(db.agentSuggestion.updateMany).toHaveBeenCalledWith({
      where: { id: "sg1", status: "PENDING" },
      data: expect.objectContaining({
        status: "REJECTED",
        reviewedAt: now,
        reviewedById: null,
        appliedPayload: expect.objectContaining({ autoExpired: true }),
      }),
    });
  });

  it("restarts the SLA clock on a repeat submission (lastInboundLeadAt) and judges touch after it", async () => {
    // created 30h ago, resubmitted 10 min ago: not late; an activity between the two does not count as touch.
    db.salon.findMany.mockResolvedValueOnce([
      leadSalon("s1", { lastInboundLeadAt: new Date(now.getTime() - 10 * 60_000), activities: [{ userId: "u", createdAt: at(H) }] }),
    ]);
    const res = await runVigieLeadSweep(now);
    expect(res.callbackOverdue).toBe(0);
    db.salon.findMany.mockResolvedValueOnce([
      leadSalon("s2", { lastInboundLeadAt: new Date(now.getTime() - 3 * H), activities: [{ userId: "u", createdAt: at(H) }] }),
    ]);
    const res2 = await runVigieLeadSweep(now);
    expect(res2.callbackOverdue).toBe(1);
  });

  it("prints the current owner name in the escalation context", async () => {
    db.salon.findMany.mockResolvedValueOnce([leadSalon("s1")]);
    await runVigieLeadSweep(now);
    const esc = db.salesTask.upsert.mock.calls[1][0].create;
    expect(esc.context).toContain("Responsable actuel : Rep Un");
    expect(esc.context).not.toContain("rep1");
  });
});
