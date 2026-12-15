import { describe, expect, it } from "vitest";
import { decodeCursor, encodeCursor, isListableCustomer, parseListParams, sortByCreatedDesc, toUserRow } from "./list-logic";

describe("isListableCustomer", () => {
  it("keeps customers", () => expect(isListableCustomer({ userRole: 0 })).toBe(true));
  it("drops providers, soft-deleted and legacy-deleted (userRole 2) accounts", () => {
    expect(isListableCustomer({ userRole: 2 })).toBe(false);
    expect(isListableCustomer({ userRole: 0, isDeleted: true })).toBe(false);
    expect(isListableCustomer({ userRole: 2, initialUserRole: 0, isDeleted: true })).toBe(false);
  });
});

describe("toUserRow", () => {
  it("maps profile fields", () => {
    expect(toUserRow("u1", { name: " Léa ", email: "l@x.fr", countryCode: "+33", phone: "612345678", createdAt: new Date(5000), creditEuroBalance: 12.5 }))
      .toEqual({ uid: "u1", name: "Léa", email: "l@x.fr", phone: "+33 612345678", createdAtMs: 5000, creditEuros: 12.5 });
  });
  it("tolerates missing fields", () => expect(toUserRow("u2", {})).toMatchObject({ name: "", phone: "", createdAtMs: null, creditEuros: null }));
});

it("sorts newest first, missing dates last", () => {
  const rows = ["a", "b", "c"].map((uid, i) => ({ ...toUserRow(uid, {}), createdAtMs: i === 1 ? null : i * 1e12 }));
  expect(sortByCreatedDesc(rows).map((r) => r.uid)).toEqual(["c", "a", "b"]);
});

describe("cursor", () => {
  it.each([{ by: "created", s: 10, n: 5, id: "u1" }, { by: "id", id: "u1" }, { by: "email", v: "a@b.fr" }] as const)("round-trips %o", (c) => expect(decodeCursor(encodeCursor(c))).toEqual(c));
  it("rejects garbage and tampered shapes", () => {
    expect(decodeCursor("not-base64-json")).toBeNull();
    expect(decodeCursor(encodeCursor({ by: "id", id: "" }))).toBeNull();
    expect(decodeCursor("")).toBeNull();
  });
  it("parseListParams ignores an invalid cursor", () => expect(parseListParams({ q: " x ", cursor: "zzz" })).toEqual({ q: "x", cursor: null }));
});
