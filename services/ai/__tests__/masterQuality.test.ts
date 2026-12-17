import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { blockingQualityIssues, validateDocumentQuality, type QualityContext } from "@/services/ai/validators/masterQualityValidator";
import { buildQualityContext } from "@/services/ai/generation/generateDocument";
import { normalizeDocumentData } from "@/services/ai/documents/normalizeDocumentData";

const qc: QualityContext = {
  universityName: "Politecnico di Torino",
  courseName: "Information Engineering",
  universityCity: "Turin",
  studentCities: ["Bhopal"],
  allowedScores: ["88.6%"],
  allowedFacts: ["Politecnico di Torino", "Information Engineering"],
};
const codes = (t: string, c: QualityContext = qc) => validateDocumentQuality(t, c).map((i) => i.code);
const blocking = (t: string, c: QualityContext = qc) => blockingQualityIssues(validateDocumentQuality(t, c)).map((i) => i.code);

const GOOD =
  "I come from Bhopal and finished Class 12 with 88.6% in Physics, Chemistry and Mathematics. I want to study Information Engineering at Politecnico di Torino because it joins electronics with software. My goal is to work on embedded systems after the degree.";

describe("document quality validator", () => {
  it("passes a clean letter", () => {
    assert.deepEqual(validateDocumentQuality(GOOD, qc), []);
  });

  it("blocks placeholders, undefined, N/A and internal field names", () => {
    for (const bad of ["The programme [MISSING: destination.intakeText].", "I scored undefined marks.", "Intake is N/A.", "Using destination.city here.", "Value null here."]) {
      assert.ok(blocking(bad).includes("PLACEHOLDER_OR_FIELD_NAME"), bad);
    }
  });

  it("blocks another city named for the university (Padova for a Turin university)", () => {
    assert.ok(blocking("Politecnico di Torino in Padova is where I will study.").includes("WRONG_CITY"));
    assert.equal(blocking("Politecnico di Torino in Torino is where I will study.").includes("WRONG_CITY"), false);
    assert.equal(blocking("I will study in Turin.").includes("WRONG_CITY"), false);
  });

  it("blocks a score that is not on the record, allows the real one", () => {
    assert.ok(blocking("I scored 92% in Class 12.").includes("UNSUPPORTED_SCORE"));
    assert.equal(blocking("I scored 88.6% in Class 12.").includes("UNSUPPORTED_SCORE"), false);
  });

  it("flags a score stated twice as a warning", () => {
    const issues = validateDocumentQuality("I scored 88.6% in school. My 88.6% shows steady work.", qc);
    assert.ok(issues.some((i) => i.code === "REPEATED_SCORE" && i.severity === "warning"));
  });

  it("blocks invented rankings, statistics, faculty and laboratories unless supplied", () => {
    for (const bad of [
      "The university is ranked among the best in Europe.",
      "Nearly 95% of graduates find jobs quickly.",
      "I want to learn from Professor Rossi in the department.",
      "I will work in the Robotics Laboratory there.",
    ]) assert.ok(blocking(bad).includes("UNSUPPORTED_CLAIM"), bad);
    const supplied: QualityContext = { ...qc, allowedFacts: ["Professor Rossi researches control systems"] };
    assert.equal(blocking("I want to learn from Professor Rossi in the department.", supplied).includes("UNSUPPORTED_CLAIM"), false);
  });

  it("blocks a paragraph that is cut off", () => {
    assert.ok(blocking("I have always been interested in how circuits and software work together and I want to").includes("INCOMPLETE_PARAGRAPH"));
    assert.equal(blocking(GOOD).includes("INCOMPLETE_PARAGRAPH"), false);
  });

  it("enforces the word limit: block far outside, warn near the edge", () => {
    const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i % 7}`).join(" ") + ".";
    assert.ok(blocking(words(400), { wordLimit: 250 }).includes("WORD_COUNT"));
    assert.ok(blocking(words(100), { wordLimit: 250 }).includes("WORD_COUNT"));
    const near = validateDocumentQuality(words(280), { wordLimit: 250 });
    assert.ok(near.some((i) => i.code === "WORD_COUNT" && i.severity === "warning"));
    assert.deepEqual(validateDocumentQuality(words(250), { wordLimit: 250 }), []);
  });

  it("warns about duplicate sentences, repeated names and basic slips", () => {
    const dup = "I enjoy building small electronic circuits at home. I enjoy building small electronic circuits at home.";
    assert.ok(codes(dup).includes("DUPLICATE_SENTENCE"));
    const names = Array.from({ length: 6 }, () => "Politecnico di Torino offers a good course.").join(" ");
    assert.ok(codes(names).includes("REPEATED_NAME"));
    assert.ok(codes("I want to to study here.").includes("SPELLING_OR_GRAMMAR"));
  });

  it("skips checks whose data is not given", () => {
    assert.deepEqual(validateDocumentQuality("I scored 92% and live in Padova.", {}), []);
  });
});

describe("quality context from canonical data", () => {
  it("collects the student's scores, the university city and the limit", () => {
    const d = normalizeDocumentData({
      documentType: "UNIVERSITY_SOP",
      student: { fullName: "T S", city: "Bhopal" },
      destination: { university: "Politecnico di Torino", course: "Information Engineering", country: "Italy" },
      academics: { qualifications: [{ id: "a", levelOfStudy: "12th", qualification: "HS", score: "88.6%", completionYear: "2026" }] },
      wordLimit: 250,
    } as never);
    const c = buildQualityContext(d);
    assert.equal(c.universityCity, "Turin");
    assert.equal(c.wordLimit, 250);
    assert.ok(c.allowedScores!.some((s) => s.includes("88.6")));
    assert.ok(c.studentCities!.includes("Bhopal"));
  });
});
