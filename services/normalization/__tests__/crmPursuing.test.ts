import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mapCrmToNormalizedStudent } from "../mapCrmToNormalizedStudent";
import { mapNormalizedToResume } from "../mapNormalizedToResume";

function education(extra: Record<string, unknown>) {
  const snapshot = {
    student: {
      academicQualifications: [
        { levelOfStudy: "Undergraduate", qualification: "B.Com", institution: "Uni", startDate: "2024-07-01T00:00:00.000Z", ...extra },
      ],
    },
  };
  return mapNormalizedToResume(mapCrmToNormalizedStudent(snapshot)).student.education![0];
}

describe("CRM education still in progress", () => {
  for (const extra of [
    { endDate: "Pursuing" },
    { score: "Pursuing" },
    { status: "Ongoing" },
    { duration: "Currently pursuing" },
    { isPursuing: true },
    { currentlyStudying: "yes" },
  ]) {
    it(`marks ${JSON.stringify(extra)} as currently studying`, () => {
      const entry = education(extra);
      assert.equal(entry.currentlyStudying, true);
      assert.equal(entry.endDate, "");
      assert.ok(!entry.finalGrade);
    });
  }

  it("does not guess from a missing end date or an unrelated status", () => {
    assert.ok(!education({}).currentlyStudying);
    assert.ok(!education({ status: "Pending", isPursuing: false }).currentlyStudying);
  });
});
