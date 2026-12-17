/**
 * Phase 1 data correctness: no sample-data leakage, no [MISSING] for optional facts, one record
 * per academic field, boards never used as subjects, consistency errors for contradictions.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mapCrmToNormalizedStudent, mapNormalizedToSop } from "@/services/normalization";
import { interpolate, findMissingMarkers } from "../lib/interpolateTemplate";
import { validateDocumentContext, hasErrors } from "../lib/validateDocumentContext";
import { getEmptyStudentDocumentContext } from "../lib/applicationService";
import { universitySopTemplate } from "../templates/university-sop";
import type { CrmSnapshot } from "@/types/crmSnapshot";
import type { StudentDocumentContext } from "../types/sop-generator";

function snapshotWith(quals: Record<string, unknown>[], program: Record<string, unknown>): CrmSnapshot {
  return {
    student: {
      _id: "65a0000000000000000000aa",
      personalDetails: { firstName: "Test", lastName: "Student", gender: "female" },
      academicQualifications: quals,
      workExperience: [],
      tests: [],
    },
    appliedPrograms: [program],
  } as unknown as CrmSnapshot;
}

const torinoProgram = {
  _id: "p1",
  university: { name: "Politecnico di Torino" },
  course: { title: "Bachelor Degree in Information Engineering" },
  country: { name: "Italy" },
};

describe("Phase 1: no sample data leaks into a real application", () => {
  it("the blank context carries no sample value", () => {
    const json = JSON.stringify(getEmptyStudentDocumentContext());
    for (const leaked of ["Padova", "Bhopal", "CBSE", "88.6", "Aafia", "Z9876543"]) {
      assert.equal(json.includes(leaked), false, leaked);
    }
  });

  it("a university city comes from the university, never from another record", () => {
    const ctx = mapNormalizedToSop(mapCrmToNormalizedStudent(snapshotWith([], torinoProgram)));
    assert.equal(ctx.destination.city, "Turin");
  });
});

describe("Phase 1: optional facts never print [MISSING]", () => {
  const ctx = getEmptyStudentDocumentContext();
  ctx.destination.course = "Information Engineering";
  ctx.destination.university = "Politecnico di Torino";

  it("drops the sentence about an unknown intake", () => {
    const section = universitySopTemplate.sections.find((s) => s.id === "why-course")!;
    const text = interpolate(section.content, ctx, { dropOptional: true });
    assert.equal(text.includes("[MISSING"), false);
    assert.equal(/intake/i.test(text), false);
    assert.ok(text.includes("Information Engineering"));
  });

  it("still flags an essential fact that has no value", () => {
    assert.deepEqual(findMissingMarkers(interpolate("Hello {{student.fullName}}.", ctx, { dropOptional: true })), [
      "student.fullName",
    ]);
  });
});

describe("Phase 1: one record per academic field, boards are not subjects", () => {
  it("a record without a score does not borrow the score of another record", () => {
    const snap = snapshotWith(
      [
        { _id: "a", levelOfStudy: "12th", qualification: "Higher Secondary", subjects: "Physics, Chemistry, Mathematics", institution: "School A", boardOrUniversity: "CBSE", endDate: "2022-03-01" },
        { _id: "b", levelOfStudy: "10th", qualification: "Secondary", institution: "School B", score: "95%", endDate: "2020-03-01" },
      ],
      torinoProgram
    );
    const ctx = mapNormalizedToSop(mapCrmToNormalizedStudent(snap));
    assert.equal(ctx.academics.institution, "School A");
    assert.equal(ctx.academics.percentage, "");
  });

  it("a board stored as the subject is not used as a subject", () => {
    const snap = snapshotWith(
      [{ _id: "a", levelOfStudy: "12th", qualification: "Higher Secondary", fieldOfStudy: "CBSE", institution: "School A", boardOrUniversity: "CBSE", score: "88%", endDate: "2022-03-01" }],
      torinoProgram
    );
    const ctx = mapNormalizedToSop(mapCrmToNormalizedStudent(snap));
    assert.equal(/cbse/i.test(ctx.academics.subjects), false);
    assert.equal(ctx.academics.board, "CBSE");
  });

  it("a board that only repeats the institution is dropped", () => {
    const snap = snapshotWith(
      [{ _id: "d", levelOfStudy: "Undergraduate", qualification: "B.Tech Computer Science", institution: "Sample College", boardOrUniversity: "Sample College", score: "8.1 CGPA", endDate: "2026-06-01" }],
      { ...torinoProgram, course: { title: "Master Degree in Computer Engineering" } }
    );
    const ctx = mapNormalizedToSop(mapCrmToNormalizedStudent(snap));
    assert.equal(ctx.academics.board, "");
    assert.equal(ctx.academics.institution, "Sample College");
  });
});

describe("Phase 1: contradictions block the document", () => {
  function base(): StudentDocumentContext {
    const ctx = getEmptyStudentDocumentContext();
    ctx.student.fullName = "Test Student";
    ctx.destination = { ...ctx.destination, country: "Italy", university: "Politecnico di Torino", course: "Information Engineering", city: "Turin" };
    ctx.academics = { ...ctx.academics, latestQualification: "Higher Secondary", institution: "School A", subjects: "Physics, Chemistry, Mathematics", percentage: "88%", board: "CBSE", completionYear: "2022" };
    return ctx;
  }
  const ids = (ctx: StudentDocumentContext) => validateDocumentContext(ctx, "UNIVERSITY_SOP").map((i) => i.id);

  it("passes a consistent record", () => {
    assert.equal(hasErrors(validateDocumentContext(base(), "UNIVERSITY_SOP")), false);
  });
  it("flags two boards in one record", () => {
    const c = base();
    c.academics.board = "CBSE / State Board";
    assert.ok(ids(c).includes("academic-board-conflict"));
  });
  it("flags a board used as a subject", () => {
    const c = base();
    c.academics.subjects = "Physics, CBSE, Mathematics";
    assert.ok(ids(c).includes("academic-board-as-subject"));
  });
  it("flags a percentage above 100", () => {
    const c = base();
    c.academics.percentage = "188%";
    assert.ok(ids(c).includes("academic-score-invalid"));
  });
  it("flags a university city that contradicts the university", () => {
    const c = base();
    c.destination.city = "Padova";
    assert.ok(ids(c).includes("destination-city-mismatch"));
  });
});
