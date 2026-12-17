/**
 * services/ai/prompts/masterProfileGuidance.ts
 *
 * Turns what we know about the applicant into a short "shape" for the letter: the level of the
 * programme, whether the student is a fresher or has experience, whether there is a gap or a
 * change of field. The model gets the order of paragraphs and the register to use, computed here
 * from facts, never guessed by the model.
 */

import type { CanonicalDocumentData } from "../documents/canonicalDocument";
import { classifyTargetLevel } from "@/services/normalization/selectRelevantQualification";

export type ProgrammeLevel = "BACHELORS" | "MASTERS" | "DIPLOMA" | "DOCTORATE" | "UNKNOWN";

export function detectProgrammeLevel(level: string, courseName = ""): ProgrammeLevel {
  const text = `${level} ${courseName}`;
  if (/\bdiploma\b|\bcertificate\b/i.test(level)) return "DIPLOMA";
  const target = classifyTargetLevel(level) !== "UNKNOWN" ? classifyTargetLevel(level) : classifyTargetLevel(text);
  return target;
}

export interface ProfileShape {
  level: ProgrammeLevel;
  hasExperience: boolean;
  hasGap: boolean;
  changesField: boolean;
}

export function detectProfileShape(data: CanonicalDocumentData, now: Date = new Date()): ProfileShape {
  const extras = data.masterExtras ?? {};
  const level = detectProgrammeLevel(extras.degree_level || data.course.level || "", data.course.officialName || "");
  const hasExperience =
    data.workExperience.some((w) => (w.organisation || w.position || "").trim()) ||
    Boolean(extras.internships?.trim());

  const lastYear = Math.max(0, ...(data.academicHistory ?? []).map((r) => Number(r.year) || 0));
  const hasGap = Boolean(extras.gap_explanation?.trim()) || (lastYear > 0 && now.getFullYear() - lastYear >= 2);

  const changesField =
    Boolean(data.academicTransition?.isTransition) || /reason for changing field/i.test(extras.why_field || "");

  return { level, hasExperience, hasGap, changesField };
}

const LEVEL_REGISTER: Record<ProgrammeLevel, string> = {
  BACHELORS:
    "Bachelor's applicant: the strongest evidence is school subjects, projects and curiosity. Keep the language simple and the claims modest, as a school leaver would write.",
  MASTERS:
    "Master's applicant: build on the undergraduate degree, its subjects, projects and any work. Show readiness for deeper study without exaggeration.",
  DIPLOMA:
    "Diploma applicant: focus on practical skills and the job the programme leads to. Keep it short and concrete.",
  DOCTORATE:
    "Doctoral applicant: lead with the research interest and prior research or project work. Name a research area only if the student gave one.",
  UNKNOWN: "Programme level not stated: write for the level that the target programme name implies, with modest claims.",
};

/** Plain text for the {{profile_guidance}} placeholder. */
export function buildProfileGuidance(data: CanonicalDocumentData, now: Date = new Date()): string {
  const shape = detectProfileShape(data, now);
  const lines: string[] = [LEVEL_REGISTER[shape.level]];

  lines.push(
    shape.hasExperience
      ? "The student has work or internship experience: after the academic background, show how it shaped the choice of this programme."
      : "The student has no work experience: do not mention or imply any. Rely on academics, projects and interests."
  );
  if (shape.hasGap) {
    lines.push(
      "There is a gap since the last qualification: explain it in one calm paragraph using only the gap explanation given, then move on. If no explanation is given, do not mention the gap and list it in the Counsellor notes."
    );
  }
  if (shape.changesField) {
    lines.push(
      "The student is changing field: explain the link between the earlier studies and the new field using only the facts given. Do not claim skills or projects that were not provided."
    );
  }
  lines.push(
    "Paragraph order, adapted to what is filled: opening motivation, academic background, how the interest developed, skills and experience, why this programme, why this university, why this country, the gap if any, short and long term goals, closing. Skip any paragraph that has no facts."
  );
  return lines.join("\n");
}
