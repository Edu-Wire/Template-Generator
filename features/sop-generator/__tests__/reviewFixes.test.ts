/**
 * Fixes from the counsellor review of two generated SOPs: graduation status and tense, degree
 * and name formatting, score scale, grammar, and identical wording for different students.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mapCrmToNormalizedStudent, mapNormalizedToSop } from "@/services/normalization";
import { buildAcademicStatement, formatScore, isOngoing } from "../lib/academicStatement";
import { polishSopText } from "../lib/polishSopText";
import { renderSopLetterText, getSopExportBlockers } from "../lib/exportReadiness";
import { validateDocumentContext } from "../lib/validateDocumentContext";
import { universitySopTemplate } from "../templates/university-sop";
import type { CrmSnapshot } from "@/types/crmSnapshot";

const NOW = new Date("2026-06-01");

function ctxFor(opts: { name: string; qual: Record<string, unknown>; university: string; course: string; country?: string }) {
  const [first, ...rest] = opts.name.split(" ");
  const snap = {
    student: {
      _id: "65a0000000000000000000cc",
      personalDetails: { firstName: first, lastName: rest.join(" ") },
      academicQualifications: [opts.qual],
      workExperience: [],
      tests: [],
    },
    appliedPrograms: [{ _id: "p", university: { name: opts.university }, course: { title: opts.course }, country: { name: opts.country ?? "Italy" } }],
    documents: [],
  } as unknown as CrmSnapshot;
  const ctx = mapNormalizedToSop(mapCrmToNormalizedStudent(snap));
  ctx.student.city = "Bhopal";
  ctx.student.country = "India";
  return ctx;
}

const bcom = (over: Record<string, unknown> = {}) => ({
  _id: "q", levelOfStudy: "Undergraduate", qualification: "B.com ( Economics )",
  institution: "The Bhopal School of Social Sciences", boardOrUniversity: "Barkatullah University",
  score: "6.65", gradingSystem: "10", endDate: "2099-06-01", ...over,
});

const sections = universitySopTemplate.sections;
const defaults = Object.fromEntries(sections.map((s) => [s.id, s.content]));

describe("review error 1 and 4: graduation status and grammar", () => {
  it("a future graduation year reads as ongoing, never as completed", () => {
    const ctx = ctxFor({ name: "RATNIKA SHAHARE", qual: bcom(), university: "University of Milan", course: "Management of Innovation and Entrepreneurship" });
    const text = renderSopLetterText(ctx, sections, defaults);
    assert.match(text, /I am currently pursuing my B\.Com \(Economics\) at The Bhopal School of Social Sciences, affiliated with Barkatullah University, and expect to graduate in 2099\./);
    assert.doesNotMatch(text, /I completed my B\.Com/);
    assert.doesNotMatch(text, /Having completed my B\.Com/);
    assert.doesNotMatch(text, /Currently pursuing my B\.Com/, "the introduction must not repeat the academic statement");
  });

  it("a past year reads as completed, in proper sentences", () => {
    const ctx = ctxFor({ name: "Test Student", qual: bcom({ endDate: "2024-06-01" }), university: "University of Milan", course: "Economics" });
    const s = buildAcademicStatement(ctx, NOW);
    assert.match(s, /^I completed my B\.Com \(Economics\) at The Bhopal School of Social Sciences, affiliated with Barkatullah University, in 2024\. I achieved an aggregate score of 6\.65\/10 CGPA\.$/);
    assert.doesNotMatch(s, /and achieving/);
  });

  it("the tense follows the current year", () => {
    assert.equal(isOngoing("2027", NOW), true);
    assert.equal(isOngoing("2026", NOW), false);
    assert.equal(isOngoing("2024", NOW), false);
    assert.equal(isOngoing("", NOW), false);
  });
});

describe("review error 2: formatting", () => {
  const ctx = ctxFor({ name: "RATNIKA SHAHARE", qual: bcom(), university: "University of Milan", course: "Management of Innovation and Entrepreneurship" });

  it("the name and the degree are formatted", () => {
    assert.equal(ctx.student.fullName, "Ratnika Shahare");
    assert.equal(ctx.academics.latestQualification, "B.Com (Economics)");
  });

  it("'the University of X' and 'affiliated with' are used in the printed letter", () => {
    const text = renderSopLetterText(ctx, sections, defaults);
    assert.match(text, /at the University of Milan/);
    assert.doesNotMatch(text, /at University of Milan/);
    assert.doesNotMatch(text, /under the Barkatullah/);
    assert.doesNotMatch(text, /\( |\s\)/);
  });

  it("older text is polished the same way", () => {
    assert.equal(
      polishSopText("I completed my B.com ( Economics ) at X under the Barkatullah University, then applied to University of Milan."),
      "I completed my B.Com (Economics) at X affiliated with Barkatullah University, then applied to the University of Milan."
    );
    assert.equal(polishSopText("apply at the University of Milan"), "apply at the University of Milan");
  });
});

describe("review error 3: grading scale", () => {
  it("prints the scale when it is verified", () => {
    assert.equal(formatScore("6.65", "10"), "6.65/10 CGPA");
    assert.equal(formatScore("3.4", "4"), "3.4/4 GPA");
    assert.equal(formatScore("88.6", "percentage"), "88.6%");
    assert.equal(formatScore("88.6%"), "88.6%");
    assert.equal(formatScore("8.1 CGPA"), "8.1 CGPA");
    assert.equal(formatScore("7.2/10"), "7.2/10");
  });

  it("infers a percentage only when the number cannot be a CGPA", () => {
    assert.equal(formatScore("88.6"), "88.6%");
    assert.equal(formatScore("6.65"), "", "ambiguous bare number is not guessed");
    assert.equal(formatScore("6.65", "7"), "6.65/7 GPA");
  });

  it("an unverified scale is left out of the letter and reported", () => {
    const ctx = ctxFor({ name: "Test Student", qual: bcom({ gradingSystem: undefined, endDate: "2024-06-01" }), university: "University of Milan", course: "Economics" });
    const text = renderSopLetterText(ctx, sections, defaults);
    assert.doesNotMatch(text, /6\.65/);
    const issues = validateDocumentContext(ctx, "UNIVERSITY_SOP");
    assert.ok(issues.some((i) => i.id === "academic-score-scale-unknown" && i.severity === "warning"));
  });

  it("a score above its own scale is an error", () => {
    const ctx = ctxFor({ name: "Test Student", qual: bcom({ score: "11/10" }), university: "University of Milan", course: "Economics" });
    assert.ok(validateDocumentContext(ctx, "UNIVERSITY_SOP").some((i) => i.id === "academic-score-invalid" && i.severity === "error"));
  });
});

describe("standard template wording is allowed (counsellor decision)", () => {
  const aafia = ctxFor({ name: "Aafia Ameen", qual: { _id: "q", levelOfStudy: "12th", qualification: "Higher Secondary", subjects: "Physics, Chemistry, Mathematics", institution: "Carmel Senior School", boardOrUniversity: "CBSE", score: "88.6%", endDate: "2026-03-01" }, university: "Politecnico di Torino", course: "Bachelor Degree in Information Engineering" });
  const ratnika = ctxFor({ name: "Ratnika Shahare", qual: bcom({ endDate: "2024-06-01" }), university: "University of Milan", course: "Master Degree in Management of Innovation and Entrepreneurship" });

  const gate = (ctx: typeof aafia, contents: Record<string, string>) =>
    getSopExportBlockers({ ctx, sections, sectionContents: contents, validation: validateDocumentContext(ctx, "UNIVERSITY_SOP") });

  it("the template's standard wording does not block export", () => {
    for (const ctx of [aafia, ratnika]) assert.deepEqual(gate(ctx, defaults), []);
  });
});
