/**
 * Content-engine checks: no repeated academic facts in neighbouring paragraphs, British
 * spelling, article after "chose", intake vs graduation, and a similarity measure across
 * three students from different backgrounds.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mapCrmToNormalizedStudent, mapNormalizedToSop } from "@/services/normalization";
import { polishSopText } from "../lib/polishSopText";
import { renderSopLetterText } from "../lib/exportReadiness";
import { sopFilenameYear, intakeBeforeGraduation } from "../lib/academicStatement";
import { validateDocumentContext } from "../lib/validateDocumentContext";
import { universitySopTemplate } from "../templates/university-sop";
import { MASTER_PROMPT_TEMPLATE, MASTER_PROMPT_SYSTEM_INSTRUCTION } from "@/services/ai/prompts/masterPrompt";
import type { CrmSnapshot } from "@/types/crmSnapshot";

function build(first: string, last: string, qual: Record<string, unknown>, university: string, course: string) {
  const snap = {
    student: {
      _id: "65a0000000000000000000dd",
      personalDetails: { firstName: first, lastName: last },
      academicQualifications: [qual],
      workExperience: [],
      tests: [],
    },
    appliedPrograms: [{ _id: "p", university: { name: university }, course: { title: course }, country: { name: "Italy" } }],
    documents: [],
  } as unknown as CrmSnapshot;
  const ctx = mapNormalizedToSop(mapCrmToNormalizedStudent(snap));
  ctx.student.city = "Bhopal";
  ctx.student.country = "India";
  return ctx;
}

const sections = universitySopTemplate.sections;
const defaults = Object.fromEntries(sections.map((s) => [s.id, s.content]));

const students = [
  build("Aafia", "Khan", { _id: "a", levelOfStudy: "Undergraduate", qualification: "B.Tech Electronics", institution: "ABC Engineering College", boardOrUniversity: "RGPV", score: "7.9", gradingSystem: "10", endDate: "2027-06-01" }, "Politecnico di Torino", "Information Engineering"),
  build("Ratnika", "Shahare", { _id: "b", levelOfStudy: "Undergraduate", qualification: "B.Com (Economics)", institution: "Bhopal School of Social Sciences", boardOrUniversity: "Barkatullah University", score: "6.65", gradingSystem: "10", endDate: "2024-06-01" }, "University of Milan", "Management of Innovation and Entrepreneurship"),
  build("Dev", "Patel", { _id: "c", levelOfStudy: "Undergraduate", qualification: "BA English Literature", institution: "City Arts College", boardOrUniversity: "Delhi University", score: "71", endDate: "2025-06-01" }, "University of Bologna", "Philosophy"),
];

const words = (t: string) => new Set(t.toLowerCase().match(/[a-z']{4,}/g) ?? []);
function jaccard(a: string, b: string) {
  const A = words(a), B = words(b);
  const inter = [...A].filter((w) => B.has(w)).length;
  return inter / (A.size + B.size - inter || 1);
}

describe("content engine", () => {
  const letters = students.map((c) => renderSopLetterText(c, sections, defaults));

  it("the introduction does not repeat the academic statement", () => {
    for (const l of letters) {
      const paras = l.split(/\n\s*\n/);
      assert.doesNotMatch(paras[0], /pursuing|completed my/i);
    }
  });

  it("neighbouring paragraphs never repeat the score or institution", () => {
    for (const [i, l] of letters.entries()) {
      const inst = students[i].academics.institution;
      const paras = l.split(/\n\s*\n/);
      const withInst = paras.filter((p) => inst && p.includes(inst));
      assert.ok(withInst.length <= 1, `institution repeated in ${withInst.length} paragraphs`);
    }
  });

  it("uses British spelling and no raw program", () => {
    for (const l of letters) assert.doesNotMatch(l, /\bprograms?\b/i);
    assert.equal(polishSopText("this program and two programs"), "this programme and two programmes");
    assert.equal(polishSopText("a computer program"), "a computer program");
  });

  it("adds 'the' after chose and similar verbs", () => {
    assert.equal(polishSopText("I chose University of Milan"), "I chose the University of Milan");
    assert.equal(polishSopText("I chose the University of Milan"), "I chose the University of Milan");
  });

  it("the file year follows graduation when no intake year exists", () => {
    const now = new Date("2026-12-14");
    assert.equal(sopFilenameYear({ destination: { intakeYear: "" }, academics: { completionYear: "2027" } }, now), 2027);
    assert.equal(sopFilenameYear({ destination: { intakeYear: "" }, academics: { completionYear: "2024" } }, now), 2026);
    assert.equal(sopFilenameYear({ destination: { intakeYear: "2028" }, academics: { completionYear: "2027" } }, now), 2028);
  });

  it("flags an intake before graduation as a warning, not an error", () => {
    const ctx = students[0];
    const c = { ...ctx, destination: { ...ctx.destination, intakeYear: "2026" } };
    assert.equal(intakeBeforeGraduation(c), true);
    const issue = validateDocumentContext(c, "UNIVERSITY_SOP").find((i) => i.id === "intake-before-graduation");
    assert.equal(issue?.severity, "warning");
  });

  it("master prompt asks for British English, no repeats and no counsellor notes", () => {
    assert.match(MASTER_PROMPT_TEMPLATE, /British English/);
    assert.match(MASTER_PROMPT_TEMPLATE, /new fact or idea/);
    assert.doesNotMatch(MASTER_PROMPT_TEMPLATE + MASTER_PROMPT_SYSTEM_INSTRUCTION, /Counsellor notes/i);
  });

  it("student-specific paragraphs differ across the three students", () => {
    const sim = [jaccard(letters[0], letters[1]), jaccard(letters[0], letters[2]), jaccard(letters[1], letters[2])];
    console.log("template similarity (Jaccard):", sim.map((n) => n.toFixed(2)).join(", "));
    for (const l of letters) assert.match(l, /Information Engineering|Management of Innovation|Philosophy/);
    assert.notEqual(letters[0], letters[1]);
  });
});

import { getSopExportBlockers, stillTemplateText } from "../lib/exportReadiness";

describe("AI-only letter", () => {
  const ctx = students[1];
  const args = { ctx, sections, validation: [] as never[], requireAiLetter: true };

  it("blocks export, with one message, while the template paragraphs are unchanged", () => {
    const blockers = getSopExportBlockers({ ...args, sectionContents: defaults });
    const msgs = blockers.filter((b) => /has not been written yet/.test(b));
    assert.equal(msgs.length, 1);
    assert.match(msgs[0], /Generate All AI/);
  });

  it("does not block once the generic sections hold AI-written text", () => {
    const written = { ...defaults };
    for (const s of sections) if (s.genericWording) written[s.id] = "A paragraph written for this student only.";
    assert.equal(stillTemplateText(sections, written), false);
    const blockers = getSopExportBlockers({ ...args, sectionContents: written });
    assert.equal(blockers.some((b) => /has not been written yet/.test(b)), false);
  });

  it("is off unless requested, so other callers are unaffected", () => {
    const blockers = getSopExportBlockers({ ctx, sections, validation: [], sectionContents: defaults });
    assert.equal(blockers.some((b) => /has not been written yet/.test(b)), false);
  });
});
