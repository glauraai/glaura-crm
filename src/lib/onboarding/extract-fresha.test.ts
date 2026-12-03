import { describe, expect, it } from "vitest";
import { extractPageReviews, trimHtmlForExtraction } from "./extract";

const page = (location: unknown) =>
  `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: { pageProps: { data: { location } } },
  })}</script></html>`;

const staffOf = (html: string) => trimHtmlForExtraction(html, "fresha").split("STAFF:")[1];

describe("trimHtmlForExtraction (fresha staff)", () => {
  it("reads staff from the GraphQL connection shape Fresha ships", () => {
    const staff = staffOf(page({
      name: "Atelier",
      employeeProfiles: {
        edges: [
          { node: { displayName: "Sabrina", employeeId: "1" } },
          { node: { displayName: "Tiffany", employeeId: "2" } },
          { node: { displayName: " " } },
        ],
      },
    }));
    expect(staff).toContain("- Sabrina");
    expect(staff).toContain("- Tiffany");
    expect(staff).not.toContain("(none found)");
  });

  it("still accepts a plain array of names", () => {
    expect(staffOf(page({ name: "Atelier", employeeProfiles: [{ name: "Violaine" }, "Léa"] }))).toMatch(/- Violaine[\s\S]*- Léa/);
  });
});

describe("extractPageReviews (fresha)", () => {
  it("reads reviews from the GraphQL connection, verbatim", () => {
    const reviews = extractPageReviews(page({
      name: "Atelier",
      reviews: {
        edges: [
          { node: { author: { name: "Hélène T" }, rating: 5, text: " Top ! ", date: { iso: "2026-12-02T23:18:58.991Z" } } },
          { node: { author: null, rating: null, text: "Bien" } },
          { node: null },
        ],
      },
    }), "fresha");
    expect(reviews).toEqual([
      { author: "Hélène T", rating: 5, text: "Top !", date: "2026-12-02T23:18:58.991Z" },
      { author: "Anonyme", rating: null, text: "Bien", date: null },
    ]);
  });
});
