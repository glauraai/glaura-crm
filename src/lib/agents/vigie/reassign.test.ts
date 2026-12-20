import { describe, expect, it } from "vitest";
import { pickReassignTarget } from "./reassign";

describe("pickReassignTarget", () => {
  it("returns the next rep in round-robin order", () => {
    expect(pickReassignTarget(["a", "b", "c"], "a", "x")).toBe("b");
  });

  it("skips the rep the lead is taken away from", () => {
    expect(pickReassignTarget(["a", "b", "c"], "a", "b")).toBe("c");
  });

  it("wraps around and still skips the current owner", () => {
    expect(pickReassignTarget(["a", "b", "c"], "b", "c")).toBe("a");
  });

  it("starts from the first rep when there is no round-robin state", () => {
    expect(pickReassignTarget(["a", "b"], null, "a")).toBe("b");
  });

  it("returns null when the current owner is the only rep", () => {
    expect(pickReassignTarget(["a"], "a", "a")).toBeNull();
  });

  it("returns null when there are no reps", () => {
    expect(pickReassignTarget([], null, null)).toBeNull();
  });
});
