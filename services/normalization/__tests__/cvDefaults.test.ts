import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mapCrmToNormalizedStudent, mapNormalizedToResume } from "@/services/normalization";
import { synthesizeEuropassAboutMe } from "@/services/normalization/synthesizeEuropassAboutMe";
import type { CrmSnapshot } from "@/types/crmSnapshot";

function snapshot(tests: unknown[], program = { course: "MSc Hospitality Management", university: "Sample University" }, name = ["Sample", "Student"]) {
  return {
    student: {
      _id: "65a000000000000000000010",
      personalDetails: { firstName: name[0], lastName: name[1], gender: "female" },
      academicQualifications: [
        { _id: "q1", levelOfStudy: "Undergraduate", qualification: "Bachelor of Hotel Management", institution: "Sample Institute", score: "72%" },
      ],
      workExperience: [],
      tests,
    },
    appliedPrograms: [{ _id: "p1", university: { name: program.university }, course: { title: program.course }, country: { name: "Italy" } }],
    documents: [],
  } as unknown as CrmSnapshot;
}

const resumeOf = (snap: CrmSnapshot) => mapNormalizedToResume(mapCrmToNormalizedStudent(snap)).student!;

describe("CV defaults, language mapping and About Me", () => {
  it("does not invent English C1 or a mother tongue when the CRM has no language data", () => {
    const cv = resumeOf(snapshot([]));
    assert.equal(cv.languages, undefined, "no English proficiency is assumed");
    assert.equal(cv.motherTongue, "");
  });

  it("never derives CEFR levels from IELTS scores; the exam stays in englishCertificate", () => {
    const cv = resumeOf(
      snapshot([{ _id: "t", type: "IELTS", overallScore: "4.5", subscores: { listening: "3.5", reading: "2.5", writing: "5.5", speaking: "8.5" } }])
    );
    assert.equal(cv.languages, undefined, "no CEFR language row is invented from exam scores");
    assert.equal(cv.englishCertificate?.score, "4.5");
    assert.equal(cv.englishCertificate?.listening, "3.5");
    assert.equal(cv.englishCertificate?.speaking, "8.5");
  });

  it("keeps CRM work history as employment, never as internships", () => {
    const snap = snapshot([]);
    (snap.student as unknown as { workExperience: unknown[] }).workExperience = [
      { _id: "w1", position: "Analyst", organisation: "Acme Ltd", workingFrom: "2021-01-01", workingUpto: "2022-06-30", jobProfile: "Built reports." },
    ];
    const cv = resumeOf(snap);
    assert.equal(cv.employment?.length, 1);
    assert.equal(cv.employment?.[0].role, "Analyst");
    assert.equal(cv.employment?.[0].company, "Acme Ltd");
    assert.equal(cv.internships, undefined);
    assert.equal(cv.meta?.schemaVersion, 2);
    assert.equal(cv.meta?.studentId, "65a000000000000000000010");
  });

  it("About Me states CRM facts only: no superlatives, no keyword-guessed domain", () => {
    const text = synthesizeEuropassAboutMe(mapCrmToNormalizedStudent(snapshot([])));
    assert.ok(text.includes("Bachelor of Hotel Management"));
    assert.ok(text.includes("72%"));
    assert.ok(text.includes("MSc Hospitality Management"));
    for (const invented of ["remarkable", "prestigious", "close-knit", "computer science", "technical prowess"]) {
      assert.ok(!text.includes(invented), `must not contain "${invented}": ${text}`);
    }
  });
});
