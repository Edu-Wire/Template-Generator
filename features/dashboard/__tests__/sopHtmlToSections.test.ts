import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sopHtmlToSections } from "../utils/sopHtmlToSections";
import { docSectionsToHtml } from "../utils/docSectionsToHtml";

describe("sopHtmlToSections", () => {
  it("returns edited editor text, without title, salutation or sign-off", () => {
    const html = docSectionsToHtml(
      [{ heading: "Intro", content: "First para at **University of Macerata**.\n\nSecond & final." }],
      "SOP",
      "Abhijeet Singh – Statement of Purpose"
    ).replace("First para", "EDITED para");
    const out = sopHtmlToSections(html)!;
    assert.deepEqual(out.map((s) => s.content), ["EDITED para at **University of Macerata**.", "Second & final."]);
  });
  it("returns null when there is no usable text", () => {
    assert.equal(sopHtmlToSections(""), null);
    assert.equal(sopHtmlToSections("<p></p>"), null);
  });
});
