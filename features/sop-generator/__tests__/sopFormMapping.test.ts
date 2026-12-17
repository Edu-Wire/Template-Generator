/** The CRM SOP form (student.masterInfo) reaches the SOP context and the master prompt inputs. */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mapCrmToNormalizedStudent, mapNormalizedToSop } from "@/services/normalization";
import { parseIntakeYear } from "@/services/normalization/mapSopForm";
import { buildMasterInputsFromStory } from "../lib/counsellorInputs";
import type { CrmSnapshot } from "@/types/crmSnapshot";

function snap(masterInfo?: Record<string, unknown>): CrmSnapshot {
  return {
    student: {
      _id: "65a0000000000000000000ff",
      personalDetails: { firstName: "Test", lastName: "Student" },
      academicQualifications: [],
      workExperience: [],
      tests: [],
      ...(masterInfo ? { masterInfo } : {}),
    },
    appliedPrograms: [{ _id: "p", university: { name: "University of Milan" }, course: { title: "Economics" }, country: { name: "Italy" } }],
    documents: [],
  } as unknown as CrmSnapshot;
}

const filled = {
  targetProgram: {
    intendedUniversityProgram: "Economics, University of Milan",
    degreeLevel: "Masters",
    intendedCountryIntake: "Italy, September 2027",
    whyThisProgram: "The programme combines econometrics with policy work.",
    careerGoal: "Join a policy research team, later lead economic analysis.",
    specificProfessorOrModule: "Module: Advanced Econometrics",
  },
  motivationFit: {
    whyThisField: "A school project on local markets made me curious.",
    relevantProjects: "Price tracking study of Bhopal vegetable markets",
    challengesOvercome: "Studied while supporting the family shop",
  },
  academicAchievements: "Department rank 3",
  backlogsOrGaps: "One year preparing for entrance exams",
};

describe("CRM SOP form mapping", () => {
  it("maps every answered field into the SOP story and the intake year", () => {
    const ctx = mapNormalizedToSop(mapCrmToNormalizedStudent(snap(filled)));
    assert.equal(ctx.story?.academicInterest, filled.motivationFit.whyThisField);
    assert.equal(ctx.story?.whyProgram, filled.targetProgram.whyThisProgram);
    assert.equal(ctx.story?.universityFacts, filled.targetProgram.specificProfessorOrModule);
    assert.equal(ctx.story?.projects, filled.motivationFit.relevantProjects);
    assert.equal(ctx.story?.challenges, filled.motivationFit.challengesOvercome);
    assert.equal(ctx.story?.careerGoal, filled.targetProgram.careerGoal);
    assert.equal(ctx.story?.achievements, "Department rank 3");
    assert.equal(ctx.story?.gapReason, filled.backlogsOrGaps);
    assert.equal(ctx.destination.intakeYear, "2027");
  });

  it("the answers become the master prompt's own slots", () => {
    const ctx = mapNormalizedToSop(mapCrmToNormalizedStudent(snap(filled)));
    const inputs = buildMasterInputsFromStory(ctx.story);
    assert.match(inputs.why_field, /school project/);
    assert.match(inputs.why_program, /econometrics/);
    assert.match(inputs.career_goals, /policy research/);
    assert.match(inputs.professor_or_module, /Advanced Econometrics/);
    assert.match(inputs.projects_certs, /Price tracking/);
    assert.match(inputs.gap_explanation, /entrance exams/);
  });

  it("an empty or missing form adds nothing and invents nothing", () => {
    for (const mi of [undefined, { targetProgram: {}, motivationFit: {}, academicAchievements: "", backlogsOrGaps: "" }]) {
      const ctx = mapNormalizedToSop(mapCrmToNormalizedStudent(snap(mi)));
      assert.equal(ctx.story, undefined);
      assert.equal(ctx.destination.intakeYear, "");
    }
  });

  it("placeholder text in an answer is dropped", () => {
    const ctx = mapNormalizedToSop(
      mapCrmToNormalizedStudent(snap({ targetProgram: { careerGoal: "{{career.goal}} NOT_PROVIDED" }, motivationFit: { whyThisField: "Real answer" } }))
    );
    assert.equal(ctx.story?.careerGoal, undefined);
    assert.equal(ctx.story?.academicInterest, "Real answer");
  });

  it("parses the intake year only when one is written", () => {
    assert.equal(parseIntakeYear("Fall 2027"), "2027");
    assert.equal(parseIntakeYear("September"), "");
    assert.equal(parseIntakeYear("Italy"), "");
  });
});
