/**
 * The CRM's SOP form (student.masterInfo): the student's own answers about their programme,
 * field, goals and projects. Read-only mapping, no invented values: template text, placeholders
 * and non-string values become empty.
 */

import type { CrmSnapshot } from "@/types/crmSnapshot";
import type { NormalizedSopForm } from "@/types/normalizedStudent";

const MAX_LEN = 1500;

export function cleanFormText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/\{\{[^}]*\}\}/g, "")
    .replace(/\[MISSING:[^\]]*\]/gi, "")
    .replace(/\bNOT_PROVIDED\b/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_LEN);
}

const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** First plausible intake year (2000 to 2100) in text such as "Italy, September 2027". */
export function parseIntakeYear(text: string): string {
  const m = text.match(/\b(20\d{2}|2100)\b/);
  return m ? m[1] : "";
}

/** Returns undefined when the form holds no usable answer. */
export function mapSopForm(snapshot: CrmSnapshot): NormalizedSopForm | undefined {
  const s = (snapshot.student ?? {}) as { masterInfo?: Record<string, unknown> };
  const mi = rec(s.masterInfo ?? (snapshot as { masterInfo?: unknown }).masterInfo);
  const tp = rec(mi.targetProgram);
  const mf = rec(mi.motivationFit);
  const raw = rec(rec(mi.rawSubmission).academicDetails);

  const form: NormalizedSopForm = {
    intendedUniversityProgram: cleanFormText(tp.intendedUniversityProgram),
    degreeLevel: cleanFormText(tp.degreeLevel),
    intendedCountryIntake: cleanFormText(tp.intendedCountryIntake),
    whyThisProgram: cleanFormText(tp.whyThisProgram),
    careerGoal: cleanFormText(tp.careerGoal),
    specificProfessorOrModule: cleanFormText(tp.specificProfessorOrModule),
    whyThisField: cleanFormText(mf.whyThisField),
    relevantProjects: cleanFormText(mf.relevantProjects),
    challengesOvercome: cleanFormText(mf.challengesOvercome),
    academicAchievements: cleanFormText(mi.academicAchievements ?? raw.academicAchievements),
    backlogsOrGaps: cleanFormText(mi.backlogsOrGaps),
  };
  return Object.values(form).some(Boolean) ? form : undefined;
}
