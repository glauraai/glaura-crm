import { describe, expect, it } from "vitest";
import { trimHtmlForExtraction } from "./extract";

const html = `<html><script>
var x = {"appointmentTypes":{"Soins":[{"name":"Pose","price":"30.00","duration":45,"active":true}]},
"calendars":{"33 RUE JULIETTE DE WS  94500 CHAMPIGNY":[{"id":7689693,"name":"BY CANDY R"},{"id":12374773,"name":"Laurena"},{"id":10511495,"name":"NIAA.B "},{"id":1,"name":"Laurena"}],"":[{"id":"any","name":"Peu importe"}]}};
</script></html>`;

describe("trimHtmlForExtraction (acuity)", () => {
  const text = trimHtmlForExtraction(html, "acuity");

  it("lists calendar names as staff, deduped, without the pseudo-entry", () => {
    const staff = text.split("STAFF:")[1];
    expect(staff).toContain("- BY CANDY R");
    expect(staff).toMatch(/- NIAA\.B$/m);
    expect(staff.match(/- Laurena/g)).toHaveLength(1);
    expect(staff).not.toContain("Peu importe");
  });

  it("uses the first non-empty location key as address", () => {
    expect(text).toContain("ADDRESS: 33 RUE JULIETTE DE WS 94500 CHAMPIGNY");
  });
});
