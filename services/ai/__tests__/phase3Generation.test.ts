import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { normalizeDocumentData } from "@/services/ai/documents/normalizeDocumentData";
import { buildMasterPrompt } from "@/services/ai/prompts/fillMasterPrompt";
import { buildProfileGuidance, detectProfileShape } from "@/services/ai/prompts/masterProfileGuidance";
import { evaluateGenerationGuard } from "@/services/academicAlignment/generationGuard";

const NOW = new Date("2026-06-01");

function data(raw: Record<string, unknown>) {
  return normalizeDocumentData({ documentType: "UNIVERSITY_SOP", student: { fullName: "Test Student" }, ...raw } as never);
}

describe("profile shape", () => {
  it("fresher, bachelor's, no gap", () => {
    const d = data({
      destination: { degreeLevel: "Bachelor's", course: "Information Engineering", university: "Politecnico di Torino", country: "Italy" },
      academics: { qualifications: [{ id: "a", levelOfStudy: "12th", qualification: "Higher Secondary", score: "88%", completionYear: "2026" }] },
    });
    const shape = detectProfileShape(d, NOW);
    assert.deepEqual([shape.level, shape.hasExperience, shape.hasGap, shape.changesField], ["BACHELORS", false, false, false]);
    const g = buildProfileGuidance(d, NOW);
    assert.match(g, /Bachelor's applicant/);
    assert.match(g, /no work experience: do not mention or imply any/);
    assert.doesNotMatch(g, /gap since/);
  });

  it("experienced master's student with a gap and a change of field", () => {
    const d = data({
      destination: { degreeLevel: "Master's", course: "Data Science", university: "University of Catania", country: "Italy" },
      academics: { qualifications: [{ id: "a", levelOfStudy: "Undergraduate", qualification: "B.Com", score: "70%", completionYear: "2021" }] },
      workExperience: [{ company: "Acme", position: "Analyst" }],
      masterInputs: { why_field: "Interest in data.\nReason for changing field: Worked with reports", gap_explanation: "Family business" },
    });
    const g = buildProfileGuidance(d, NOW);
    assert.match(g, /Master's applicant/);
    assert.match(g, /work or internship experience/);
    assert.match(g, /gap since the last qualification/);
    assert.match(g, /changing field/);
  });

  it("gap without an explanation is sent to the counsellor notes, not invented", () => {
    const d = data({
      destination: { degreeLevel: "Master's", course: "X", university: "Y", country: "Italy" },
      academics: { qualifications: [{ id: "a", levelOfStudy: "Undergraduate", qualification: "B.Sc", completionYear: "2020" }] },
    });
    assert.match(buildProfileGuidance(d, NOW), /do not mention the gap and list it in the Counsellor notes/);
  });

  it("the filled prompt carries the guidance and the verified facts rule", () => {
    const prompt = buildMasterPrompt(data({ destination: { degreeLevel: "Bachelor's", course: "C", university: "U", country: "Italy" } }));
    assert.match(prompt, /STUDENT PROFILE SHAPE/);
    assert.match(prompt, /Bachelor's applicant/);
    assert.match(prompt, /Never name modules, laboratories, partnerships/);
    assert.equal(/\{\{/.test(prompt), false);
  });
});

describe("server alignment guard", () => {
  const law = [{ id: "q", levelOfStudy: "Undergraduate", qualification: "LLB", fieldOfStudy: "Law", institution: "Law College", score: "70%" }];
  const engineering = {
    id: "p", university: "Politecnico di Torino", course: "Master in Computer Engineering",
    country: "Italy", degreeLevel: "Master's", courseCategory: "Other",
  };

  it("blocks an unresolved mismatch (law to engineering)", () => {
    const r = evaluateGenerationGuard({ qualifications: law as never, targetProgram: engineering as never });
    assert.equal(r.allowed, false);
    assert.ok(r.reason);
  });

  it("allows an aligned application", () => {
    const cs = [{ id: "q", levelOfStudy: "Undergraduate", qualification: "B.Tech Computer Science", fieldOfStudy: "Computer Science", institution: "College", score: "8 CGPA" }];
    assert.equal(evaluateGenerationGuard({ qualifications: cs as never, targetProgram: engineering as never }).allowed, true);
  });

  it("a confirmation for another course is stale and blocks", () => {
    const r = evaluateGenerationGuard({
      qualifications: law as never,
      targetProgram: engineering as never,
      storedResolution: { resolution: "INTENTIONAL_CONFIRMED", targetCourseSnapshot: "Master in Business Law", transitionContext: null } as never,
    });
    assert.equal(r.allowed, false);
    assert.equal(r.isStale, true);
  });
});
