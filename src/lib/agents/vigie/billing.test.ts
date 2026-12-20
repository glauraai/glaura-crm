import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  loadVigieConfig: vi.fn(),
  resolveVigieAdminId: vi.fn(),
  salonFindMany: vi.fn(),
  taskFindUnique: vi.fn(),
  taskFindMany: vi.fn(),
  taskCreate: vi.fn(),
  taskUpdate: vi.fn(),
  taskUpdateMany: vi.fn(),
  getDb: vi.fn(),
}));

vi.mock("./assignees", () => ({ loadVigieConfig: m.loadVigieConfig, resolveVigieAdminId: m.resolveVigieAdminId }));
vi.mock("@/lib/firebase-admin", () => ({ getDb: m.getDb }));
vi.mock("@/lib/db", () => ({
  prisma: {
    salon: { findMany: m.salonFindMany },
    salesTask: {
      findUnique: m.taskFindUnique,
      findMany: m.taskFindMany,
      create: m.taskCreate,
      update: m.taskUpdate,
      updateMany: m.taskUpdateMany,
    },
  },
}));

import {
  classifyBillingIssue,
  latestFailureByProvider,
  parseSeverity,
  providerIdFromKey,
  runVigieBillingSweep,
  type BillingIssueInput,
} from "./billing";

const now = new Date("2026-12-20T10:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600_000);

const base: BillingIssueInput = {
  providerId: "p1",
  name: "Salon Lumière",
  subscriptionStatus: "active",
  accountRestricted: false,
  restrictedReason: null,
  stripeCustomerId: "cus_123",
  salonId: "s1",
  failure: {
    invoiceId: "in_1",
    attemptCount: 2,
    amountCents: 3900,
    failedAt: hoursAgo(5),
    nextAttempt: new Date("2026-12-23T08:00:00Z"),
  },
  invoiceStatus: "payment_failed",
  now,
};

describe("classifyBillingIssue", () => {
  it("returns null when healthy", () => {
    expect(classifyBillingIssue({ ...base, failure: null, invoiceStatus: null })).toBeNull();
  });

  it("classifies a recent unpaid failure as FAILED_RETRYING due in 24h", () => {
    const issue = classifyBillingIssue(base)!;
    expect(issue.severity).toBe("FAILED_RETRYING");
    expect(issue.requestKey).toBe("vigie-billing:p1:in_1");
    expect(issue.title).toBe("💳 Paiement en échec · Salon Lumière");
    expect(issue.dueAt.getTime()).toBe(now.getTime() + 24 * 3600_000);
    expect(issue.context).toMatch(/39,00\s€/);
    expect(issue.context).toContain("Tentative n°2");
    expect(issue.context).toContain("23/12/2026 09:00");
    expect(issue.context).toContain("https://dashboard.stripe.com/customers/cus_123");
    expect(issue.context).toContain("/salons/s1");
    expect(issue.context).toContain("Contacter le salon pour mettre à jour le moyen de paiement");
    expect(parseSeverity(issue.context)).toBe("FAILED_RETRYING");
  });

  it("ignores a failure whose invoice mirror is missing or settled", () => {
    expect(classifyBillingIssue({ ...base, invoiceStatus: null })).toBeNull();
    expect(classifyBillingIssue({ ...base, invoiceStatus: "void" })).toBeNull();
  });

  it("ignores a paid invoice and an old failure", () => {
    expect(classifyBillingIssue({ ...base, invoiceStatus: "paid" })).toBeNull();
    expect(classifyBillingIssue({ ...base, failure: { ...base.failure!, failedAt: hoursAgo(24 * 8) } })).toBeNull();
  });

  it.each(["past_due", "unpaid"])("flags status %s as PAST_DUE", (status) => {
    const issue = classifyBillingIssue({ ...base, subscriptionStatus: status, failure: null, invoiceStatus: null })!;
    expect(issue.severity).toBe("PAST_DUE");
    expect(issue.requestKey).toBe(`vigie-billing:p1:${status}`);
  });

  it("flags restricted accounts, due now, with reason", () => {
    const issue = classifyBillingIssue({
      ...base,
      subscriptionStatus: "past_due",
      accountRestricted: true,
      restrictedReason: "3 échecs de paiement",
      failure: { ...base.failure!, nextAttempt: null },
    })!;
    expect(issue.severity).toBe("RESTRICTED");
    expect(issue.title).toBe("⛔ Compte restreint · Salon Lumière");
    expect(issue.dueAt).toEqual(now);
    expect(issue.context).toContain("3 échecs de paiement");
    expect(issue.context).toContain("plus de nouvelle tentative");
  });

  it("uses providerId as name fallback and omits unknown links", () => {
    const issue = classifyBillingIssue({ ...base, name: "", stripeCustomerId: null, salonId: null })!;
    expect(issue.title).toContain("p1");
    expect(issue.context).not.toContain("dashboard.stripe.com");
    expect(issue.context).not.toContain("/salons/");
  });

  it("does not mutate its input", () => {
    const frozen = Object.freeze({ ...base, failure: Object.freeze({ ...base.failure! }) });
    expect(() => classifyBillingIssue(frozen)).not.toThrow();
  });
});

describe("helpers", () => {
  it("picks the latest failure per provider", () => {
    const f = (providerId: string, invoiceId: string, h: number) => ({
      providerId, invoiceId, attemptCount: 1, amountCents: 1, failedAt: hoursAgo(h), nextAttempt: null,
    });
    const out = latestFailureByProvider([f("a", "old", 10), f("a", "new", 2), f("b", "x", 3)]);
    expect(out.get("a")?.invoiceId).toBe("new");
    expect(out.size).toBe(2);
  });

  it("parses provider id from key", () => {
    expect(providerIdFromKey("vigie-billing:p1:in_1")).toBe("p1");
    expect(providerIdFromKey("other:p1")).toBeNull();
  });
});

type Doc = { id: string; data: Record<string, unknown> };
const snap = (docs: Doc[]) => ({
  docs: docs.map((d) => ({ id: d.id, exists: true, data: () => d.data, get: (k: string) => d.data[k] })),
});
const ts = (d: Date) => ({ toMillis: () => d.getTime() });

function fakeDb(opts: { pastDue?: Doc[]; restricted?: Doc[]; failures?: Doc[]; invoices?: Doc[]; profiles?: Doc[] }) {
  const lookup = (docs: Doc[] = []) => (id: string) => docs.find((d) => d.id === id);
  const invoices = lookup(opts.invoices);
  const profiles = lookup(opts.profiles);
  const ref = (col: string, id: string) => ({ col, id });
  return {
    collection: (name: string) => ({
      where: (field: string) => ({
        get: async () =>
          name === "paymentFailures" ? snap(opts.failures ?? []) : snap(field === "accountRestricted" ? (opts.restricted ?? []) : (opts.pastDue ?? [])),
      }),
      doc: (id: string) => ref(name, id),
    }),
    getAll: async (...refs: { col: string; id: string }[]) =>
      refs.map((r) => {
        const d = (r.col === "invoices" ? invoices : profiles)(r.id);
        return {
          id: r.id,
          exists: !!d,
          data: () => d?.data,
          get: (k: string) => d?.data[k],
        };
      }),
  };
}

const failureDoc = (id: string, providerId: string, invoiceId: string, hAgo = 5): Doc => ({
  id,
  data: { providerId, invoiceId, attemptCount: 1, amount: 1490, failedAt: ts(hoursAgo(hAgo)), nextAttempt: null },
});

describe("runVigieBillingSweep", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.loadVigieConfig.mockResolvedValue({ enabled: true, billingAssigneeId: null });
    m.resolveVigieAdminId.mockResolvedValue("admin1");
    m.salonFindMany.mockResolvedValue([{ id: "s1", name: "Salon CRM", providerId: "p1" }]);
    m.taskFindUnique.mockResolvedValue(null);
    m.taskFindMany.mockResolvedValue([]);
    m.taskCreate.mockResolvedValue({});
    m.taskUpdate.mockResolvedValue({});
    m.taskUpdateMany.mockResolvedValue({ count: 0 });
  });

  it("skips when disabled", async () => {
    m.loadVigieConfig.mockResolvedValue({ enabled: false, billingAssigneeId: null });
    const r = await runVigieBillingSweep(now);
    expect(r.skippedReason).toBe("disabled");
    expect(m.getDb).not.toHaveBeenCalled();
  });

  it("skips when no admin", async () => {
    m.resolveVigieAdminId.mockResolvedValue(null);
    expect((await runVigieBillingSweep(now)).skippedReason).toBe("no_admin");
    expect(m.taskCreate).not.toHaveBeenCalled();
  });

  it("creates a task for a past_due profile assigned to the admin", async () => {
    m.getDb.mockReturnValue(
      fakeDb({ pastDue: [{ id: "p1", data: { companyName: "Salon A", stripeSubscriptionStatus: "past_due", stripeCustomerId: "cus_1" } }] }),
    );
    const r = await runVigieBillingSweep(now);
    expect(r).toMatchObject({ flagged: 1, tasksCreated: 1, tasksUpdated: 0, tasksAutoClosed: 0 });
    const data = m.taskCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({ requestKey: "vigie-billing:p1:past_due", assignedToId: "admin1", salonId: "s1" });
    expect(data.title).toContain("Salon A");
  });

  it("includes a failure-only provider when the invoice is not paid, skips it when paid", async () => {
    m.getDb.mockReturnValue(
      fakeDb({
        failures: [failureDoc("f1", "p1", "in_1"), failureDoc("f2", "p2", "in_2")],
        invoices: [{ id: "in_1", data: { status: "payment_failed" } }, { id: "in_2", data: { status: "paid" } }],
        profiles: [
          { id: "p1", data: { companyName: "Salon A", stripeSubscriptionStatus: "active" } },
          { id: "p2", data: { companyName: "Salon B", stripeSubscriptionStatus: "active" } },
        ],
      }),
    );
    const r = await runVigieBillingSweep(now);
    expect(r.flagged).toBe(1);
    expect(m.taskCreate.mock.calls[0][0].data.requestKey).toBe("vigie-billing:p1:in_1");
  });

  it("merges a restricted provider that also has a failure into one task", async () => {
    m.getDb.mockReturnValue(
      fakeDb({
        restricted: [{ id: "p1", data: { companyName: "A", accountRestricted: true, stripeSubscriptionStatus: "past_due" } }],
        pastDue: [{ id: "p1", data: { companyName: "A", accountRestricted: true, stripeSubscriptionStatus: "past_due" } }],
        failures: [failureDoc("f1", "p1", "in_1")],
        invoices: [{ id: "in_1", data: { status: "payment_failed" } }],
      }),
    );
    const r = await runVigieBillingSweep(now);
    expect(r.flagged).toBe(1);
    expect(m.taskCreate).toHaveBeenCalledTimes(1);
    expect(m.taskCreate.mock.calls[0][0].data.title).toContain("⛔");
  });

  it("reopens a closed task only when severity increased", async () => {
    m.getDb.mockReturnValue(
      fakeDb({ restricted: [{ id: "p1", data: { companyName: "A", accountRestricted: true, stripeSubscriptionStatus: "past_due" } }] }),
    );
    m.taskFindUnique.mockResolvedValue({
      id: "t1",
      title: "old",
      context: "x\nVIGIE:severity=PAST_DUE",
      doneAt: hoursAgo(1),
    });
    const r = await runVigieBillingSweep(now);
    expect(r.tasksUpdated).toBe(1);
    expect(m.taskUpdate.mock.calls[0][0].data).toMatchObject({ doneAt: null, outcome: null });
  });

  it("leaves a manually closed task closed at same severity", async () => {
    m.getDb.mockReturnValue(
      fakeDb({ pastDue: [{ id: "p1", data: { companyName: "A", stripeSubscriptionStatus: "past_due" } }] }),
    );
    m.taskFindUnique.mockResolvedValue({ id: "t1", title: "old", context: "VIGIE:severity=PAST_DUE", doneAt: hoursAgo(1) });
    const r = await runVigieBillingSweep(now);
    expect(r).toMatchObject({ tasksCreated: 0, tasksUpdated: 0 });
    expect(m.taskUpdate).not.toHaveBeenCalled();
  });

  it("refreshes an open task without reopening and does not count unchanged", async () => {
    m.getDb.mockReturnValue(
      fakeDb({ pastDue: [{ id: "p1", data: { companyName: "A", stripeSubscriptionStatus: "past_due" } }] }),
    );
    m.taskFindUnique.mockResolvedValue({ id: "t1", title: "old", context: "VIGIE:severity=PAST_DUE", doneAt: null });
    const r = await runVigieBillingSweep(now);
    expect(r.tasksUpdated).toBe(1);
    expect(m.taskUpdate.mock.calls[0][0].data).not.toHaveProperty("doneAt");

    // identical content -> unchanged
    const { classifyBillingIssue: classify } = await import("./billing");
    const issue = classify({
      providerId: "p1", name: "A", subscriptionStatus: "past_due", accountRestricted: false, restrictedReason: null,
      stripeCustomerId: null, salonId: "s1", failure: null, invoiceStatus: null, now,
    })!;
    m.taskUpdate.mockClear();
    m.taskFindUnique.mockResolvedValue({ id: "t1", title: issue.title, context: issue.context, doneAt: null });
    const r2 = await runVigieBillingSweep(now);
    expect(r2.tasksUpdated).toBe(0);
    expect(m.taskUpdate).not.toHaveBeenCalled();
  });

  it("auto-closes open tasks of providers no longer flagged", async () => {
    m.getDb.mockReturnValue(
      fakeDb({ pastDue: [{ id: "p1", data: { companyName: "A", stripeSubscriptionStatus: "past_due" } }] }),
    );
    m.taskFindMany.mockResolvedValue([
      { id: "t-keep", requestKey: "vigie-billing:p1:past_due" },
      { id: "t-close", requestKey: "vigie-billing:p9:in_9" },
    ]);
    m.taskUpdateMany.mockResolvedValue({ count: 1 });
    const r = await runVigieBillingSweep(now);
    expect(r.tasksAutoClosed).toBe(1);
    const call = m.taskUpdateMany.mock.calls[0][0];
    expect(call.where.id.in).toEqual(["t-close"]);
    expect(call.data).toEqual({ doneAt: now, outcome: "Résolu automatiquement : paiement régularisé (VIGIE)" });
  });

  it("catches per-provider errors, keeps going, and does not auto-close the errored one", async () => {
    m.getDb.mockReturnValue(
      fakeDb({
        pastDue: [
          { id: "p1", data: { companyName: "A", stripeSubscriptionStatus: "past_due" } },
          { id: "p3", data: { companyName: "C", stripeSubscriptionStatus: "unpaid" } },
        ],
      }),
    );
    m.taskFindUnique.mockRejectedValueOnce(new Error("db down"));
    m.taskFindMany.mockResolvedValue([{ id: "t1", requestKey: "vigie-billing:p1:past_due" }]);
    const r = await runVigieBillingSweep(now);
    expect(r.tasksCreated).toBe(1);
    expect(m.taskUpdateMany).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("[VIGIE billing]"), "db down");
  });

  it("returns firestore_error without closing anything when the read fails", async () => {
    m.getDb.mockImplementation(() => {
      throw new Error("no creds");
    });
    const r = await runVigieBillingSweep(now);
    expect(r.skippedReason).toBe("firestore_error");
    expect(m.taskFindMany).not.toHaveBeenCalled();
  });
});
