import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildMasterInputsFromStory,
  cleanCounsellorStory,
  getPersonalisationGaps,
  sanitizeCounsellorInput,
  setCounsellorInput,
} from "../lib/counsellorInputs";
import { getEmptyStudentDocumentContext } from "../lib/applicationService";
import { buildMasterPrompt } from "@/services/ai/prompts/fillMasterPrompt";
import { normalizeDocumentData } from "@/services/ai/documents/normalizeDocumentData";

describe("counsellor inputs", () => {
  it("drops placeholders and unknown keys, caps length", () => {
    assert.equal(sanitizeCounsellorInput("Loves {{student.city}} robotics [MISSING: x] NOT_PROVIDED"), "Loves robotics");
    assert.deepEqual(cleanCounsellorStory({ hometown: " Bhopal ", evil: "x", careerGoal: 5 }), { hometown: "Bhopal" });
    assert.equal(sanitizeCounsellorInput("a".repeat(5000)).length, 1500);
  });

  it("hometown sets the city; other inputs do not touch student data", () => {
    const ctx = getEmptyStudentDocumentContext();
    ctx.student.city = "Pune";
    const a = setCounsellorInput(ctx, "hometown", "Bhopal");
    assert.equal(a.student.city, "Bhopal");
    assert.equal(ctx.student.city, "Pune", "input is not mutated");
    const b = setCounsellorInput(a, "careerGoal", "Become an embedded engineer");
    assert.equal(b.student.city, "Bhopal");
  });

  it("clearing the hometown keeps the CRM city", () => {
    const ctx = getEmptyStudentDocumentContext();
    ctx.student.city = "Pune";
    assert.equal(setCounsellorInput(setCounsellorInput(ctx, "hometown", "Bhopal"), "hometown", "").student.city, "Pune");
  });

  it("reports recommended gaps and a possible gap in studies", () => {
    const ctx = getEmptyStudentDocumentContext();
    ctx.academics.completionYear = "2021";
    const labels: string[] = getPersonalisationGaps(ctx, new Date("2026-06-01")).map((g) => g.key);
    for (const k of ["academicInterest", "whyProgram", "careerGoal", "whyCountry", "gapReason"]) assert.ok(labels.includes(k), k);
    const full = setCounsellorInput(ctx, "gapReason", "Prepared for entrance exams");
    assert.equal(getPersonalisationGaps(full, new Date("2026-06-01")).some((g) => g.key === "gapReason"), false);
  });

  it("reaches the master prompt and nothing else is invented", () => {
    let ctx = getEmptyStudentDocumentContext();
    ctx.student.fullName = "Test Student";
    ctx = setCounsellorInput(ctx, "academicInterest", "Built a line follower robot in school");
    ctx = setCounsellorInput(ctx, "careerGoal", "Work in embedded systems");
    ctx = setCounsellorInput(ctx, "gapReason", "Entrance exam preparation");
    const prompt = buildMasterPrompt(
      normalizeDocumentData({
        documentType: "UNIVERSITY_SOP",
        student: ctx.student,
        masterInputs: buildMasterInputsFromStory(ctx.story),
      } as never)
    );
    assert.match(prompt, /Why this field: Built a line follower robot in school/);
    assert.match(prompt, /Career goals \(short and long term\): Work in embedded systems/);
    assert.match(prompt, /Gap years and reason: Entrance exam preparation/);
    assert.match(prompt, /Why this country: NOT_PROVIDED/);
    assert.match(prompt, /Challenges overcome: NOT_PROVIDED/);
  });

  it("a second application starts blank", () => {
    const a = setCounsellorInput(getEmptyStudentDocumentContext(), "whyCountry", "Strong engineering industry");
    const b = getEmptyStudentDocumentContext();
    assert.equal(b.story?.whyCountry ?? "", "");
    assert.equal(a.story?.whyCountry, "Strong engineering industry");
  });
});
