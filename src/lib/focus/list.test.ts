import { describe, expect, it } from "vitest";
import { buildFocusList, type FocusSalon } from "./list";
import { DAILY_NEW_CONTACT_QUOTA, FOCUS_LIST_CAP } from "./config";

const now = new Date("2026-12-02T10:00:00Z");
const day = 86_400_000;

function salon(id: string, over: Partial<FocusSalon> = {}): FocusSalon {
  return {
    id, name: id, status: "INTERESSE", priorityLabel: null, gtmScore: 50, gtmPriority: "B", gtmAngle: null,
    nextActionAt: new Date(now.getTime() + day), lastContactedAt: now, appointmentAt: null,
    phone: null, instagram: null, arrondissement: null, opportunities: [], ...over,
  };
}

describe("buildFocusList", () => {
  it("sorts warm salons by fit and caps the active list", () => {
    const salons = Array.from({ length: FOCUS_LIST_CAP + 3 }, (_, i) => salon(`s${i}`, { gtmScore: i }));
    const { active, waiting } = buildFocusList(salons, now);
    expect(active).toHaveLength(FOCUS_LIST_CAP);
    expect(waiting).toHaveLength(3);
    expect(active[0].id).toBe(`s${FOCUS_LIST_CAP + 2}`);
    expect(waiting[0].gtmScore).toBeGreaterThanOrEqual(waiting[2].gtmScore ?? 0);
  });

  it("flags needsNextStep, overdue and untouched", () => {
    const { active } = buildFocusList(
      [
        salon("none", { nextActionAt: null, lastContactedAt: null, gtmScore: 90 }),
        salon("far", { nextActionAt: new Date(now.getTime() + 10 * day), gtmScore: 80 }),
        salon("late", { nextActionAt: new Date(now.getTime() - day), gtmScore: 70 }),
        salon("ok", { gtmScore: 60 }),
      ],
      now,
    );
    const by = Object.fromEntries(active.map((a) => [a.id, a]));
    expect(by.none).toMatchObject({ needsNextStep: true, overdue: false, untouched: true });
    expect(by.far.needsNextStep).toBe(true);
    expect(by.late).toMatchObject({ overdue: true, needsNextStep: false });
    expect(by.ok).toMatchObject({ needsNextStep: false, overdue: false, untouched: false });
  });

  it("builds a quota-limited cold queue of A/B A_VISITER salons", () => {
    const cold = Array.from({ length: DAILY_NEW_CONTACT_QUOTA + 5 }, (_, i) =>
      salon(`c${i}`, { status: "A_VISITER", gtmScore: i, nextActionAt: null }),
    );
    const extra = [
      salon("cC", { status: "A_VISITER", gtmPriority: "C", gtmScore: 99 }),
      salon("cQ", { status: "A_VISITER", gtmPriority: "A_QUALIFIER", gtmScore: 99 }),
    ];
    const { active, coldQueue } = buildFocusList([...cold, ...extra], now);
    expect(active).toHaveLength(0);
    expect(coldQueue).toHaveLength(DAILY_NEW_CONTACT_QUOTA);
    expect(coldQueue[0].id).toBe(`c${DAILY_NEW_CONTACT_QUOTA + 4}`);
  });

  it("never lists chains, out-of-target or existing clients", () => {
    const out = buildFocusList(
      ["CHAINE", "HORS_CIBLE", "EXCLU"].flatMap((p) => [
        salon(`w-${p}`, { gtmPriority: p }),
        salon(`c-${p}`, { status: "A_VISITER", gtmPriority: p }),
      ]),
      now,
    );
    expect(out).toEqual({ active: [], waiting: [], coldQueue: [] });
  });

  it("treats a warm opportunity stage as warm, not cold", () => {
    const { active, coldQueue } = buildFocusList(
      [salon("w", { status: "A_VISITER", opportunities: [{ stage: "R1_PROGRAMME" }] })],
      now,
    );
    expect(active).toHaveLength(1);
    expect(coldQueue).toHaveLength(0);
  });
});
