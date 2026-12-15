import { describe, expect, it } from "vitest";
import { parseSearch, phoneCandidates, prefixEnd } from "./search";

describe("parseSearch", () => {
  it("empty -> none", () => expect(parseSearch("   ")).toEqual({ kind: "none" }));
  it("lowercases emails", () => expect(parseSearch(" Marie@Mail.com ")).toEqual({ kind: "email", value: "marie@mail.com" }));
  it("lowercases names (prefix of the full name)", () => expect(parseSearch("Marie D")).toEqual({ kind: "name", value: "marie d" }));
  it("detects phone numbers", () => expect(parseSearch("06 12 34 56 78")).toMatchObject({ kind: "phone" }));
  it("treats short digit strings as names", () => expect(parseSearch("12")).toEqual({ kind: "name", value: "12" }));
});

describe("phoneCandidates", () => {
  it("covers national, leading-zero-less and +33 forms", () => {
    expect(phoneCandidates("06 12 34 56 78")).toEqual(["0612345678", "612345678"]);
    expect(phoneCandidates("+33 6 12 34 56 78")).toEqual(["33612345678", "612345678"]);
  });
});

it("prefixEnd closes the range", () => expect(prefixEnd("ab")).toBe("ab"));
