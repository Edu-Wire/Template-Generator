import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { stripBoardNames } from "@/services/normalization/boardNames";
import { getSopExportBlockers } from "../lib/exportReadiness";
import { getEmptyStudentDocumentContext } from "../lib/applicationService";
import { universitySopTemplate as t } from "../templates/university-sop";

describe("board is not a subject", () => {
  it("strips board names from a subject list", () => {
    assert.equal(stripBoardNames("State Board"), "");
    assert.equal(stripBoardNames("CBSE"), "");
    assert.equal(stripBoardNames("Physics, CBSE, Mathematics"), "Physics, Mathematics");
    assert.equal(stripBoardNames("Physics, Chemistry"), "Physics, Chemistry");
    assert.equal(stripBoardNames(undefined), "");
  });

  it("an alignment problem is listed once, not twice", () => {
    const ctx = getEmptyStudentDocumentContext();
    const blockers = getSopExportBlockers({
      ctx,
      sections: t.sections,
      sectionContents: {},
      validation: [{ id: "academic-alignment-unknown", field: "x", severity: "error", message: "Academic alignment could not be determined from the available data." }],
      isAlignmentUnknown: true,
    });
    assert.equal(blockers.filter((m) => /alignment/i.test(m)).length, 1);
  });
});

import { describeAlignmentUnknown } from "../lib/exportReadiness";

describe("alignment unknown explains itself", () => {
  it("names the previous education that could not be classified", () => {
    const msg = describeAlignmentUnknown(
      { sourceField: { domain: "UNKNOWN" }, targetField: { domain: "ENGINEERING" } },
      [{ levelOfStudy: "12th", qualification: "Higher Secondary" }],
      "Information Engineering"
    );
    assert.match(msg, /previous education could not be matched/);
    assert.match(msg, /12th Higher Secondary \(no subjects or field recorded\)/);
    assert.doesNotMatch(msg, /course "/);
    assert.match(msg, /alignment banner/);
  });
  it("names the course when that side is unknown", () => {
    const msg = describeAlignmentUnknown({ sourceField: { domain: "SCIENCE" }, targetField: { domain: "UNKNOWN" } }, [], "Xyz Studies");
    assert.match(msg, /The course "Xyz Studies" could not be matched/);
  });
  it("is empty when nothing is unknown", () => {
    assert.equal(describeAlignmentUnknown({ sourceField: { domain: "SCIENCE" }, targetField: { domain: "SCIENCE" } }, []), "");
  });
});
