/**
 * Counsellor inputs: the personal details the CRM does not hold, entered per application.
 *
 * They live in `ctx.story`, so they are saved with the draft and scoped to one student and one
 * application: loading another student or programme starts from a blank set. Nothing here is
 * written to the student's CRM record.
 */

import type { StudentDocumentContext } from "../types/sop-generator";

export type CounsellorInputKey =
  | "hometown"
  | "academicInterest"
  | "fieldSwitchReason"
  | "whyProgram"
  | "universityFacts"
  | "projects"
  | "relevantExperience"
  | "achievements"
  | "extracurriculars"
  | "challenges"
  | "careerGoal"
  | "whyCountry"
  | "gapReason";

export type CounsellorStory = Partial<Record<CounsellorInputKey, string>>;

export interface CounsellorInputField {
  key: CounsellorInputKey;
  label: string;
  help: string;
  multiline: boolean;
  /** Needed for a convincing University SOP: shown as a gap when empty. */
  recommended: boolean;
}

export const COUNSELLOR_INPUT_FIELDS: readonly CounsellorInputField[] = [
  { key: "hometown", label: "Hometown", help: "The student's home city, if different from the CRM address city.", multiline: false, recommended: false },
  { key: "academicInterest", label: "Why this field", help: "How the student's interest in the subject developed, in their own words.", multiline: true, recommended: true },
  { key: "fieldSwitchReason", label: "Reason for changing field", help: "Only when the target course differs from the previous studies.", multiline: true, recommended: false },
  { key: "whyProgram", label: "Why this programme", help: "What attracts the student to this programme.", multiline: true, recommended: true },
  { key: "universityFacts", label: "University or programme facts (verified)", help: "Modules, research areas, labs or partnerships, only if you have checked them on the university's own page.", multiline: true, recommended: false },
  { key: "projects", label: "Projects, certifications, courses", help: "One per line.", multiline: true, recommended: false },
  { key: "relevantExperience", label: "Internships and work experience", help: "Role, organisation and what the student did. Work history from the CRM is added automatically.", multiline: true, recommended: false },
  { key: "achievements", label: "Achievements", help: "Awards, ranks, competitions.", multiline: true, recommended: false },
  { key: "extracurriculars", label: "Extracurricular activities", help: "Clubs, sports, volunteering.", multiline: true, recommended: false },
  { key: "challenges", label: "Challenges overcome", help: "Only if the student shared them.", multiline: true, recommended: false },
  { key: "careerGoal", label: "Short and long term goals", help: "What the student plans to do after the degree.", multiline: true, recommended: true },
  { key: "whyCountry", label: "Why this country", help: "The student's own reasons for choosing the country.", multiline: true, recommended: true },
  { key: "gapReason", label: "Gap years and what the student did", help: "Explains any time between studies.", multiline: true, recommended: false },
] as const;

const MAX_INPUT_LENGTH = 1500;
const FIELD_KEYS = new Set<string>(COUNSELLOR_INPUT_FIELDS.map((f) => f.key));

/** Trims, caps the length and drops template or placeholder text. "" means nothing usable. */
export function sanitizeCounsellorInput(value: unknown): string {
  if (typeof value !== "string") return "";
  const cleaned = value
    .replace(/\{\{[^}]*\}\}/g, "")
    .replace(/\[MISSING:[^\]]*\]/gi, "")
    .replace(/\bNOT_PROVIDED\b/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned.slice(0, MAX_INPUT_LENGTH);
}

/** Keeps only known fields, each sanitized. Safe for untrusted input (API body, old drafts). */
export function cleanCounsellorStory(raw: unknown): CounsellorStory {
  const out: CounsellorStory = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!FIELD_KEYS.has(key)) continue;
    const text = sanitizeCounsellorInput(value);
    if (text) out[key as CounsellorInputKey] = text;
  }
  return out;
}

/** Sets one input. The hometown also becomes the city the letter says the student is from. */
export function setCounsellorInput(
  ctx: StudentDocumentContext,
  key: CounsellorInputKey,
  value: string
): StudentDocumentContext {
  const story = { ...(ctx.story ?? {}), [key]: value };
  const next: StudentDocumentContext = { ...ctx, story };
  if (key === "hometown") {
    // Remember the CRM city the first time, so clearing the hometown restores it.
    const crmCity = ctx.story?.crmCity ?? ctx.student.city;
    story.crmCity = crmCity;
    next.student = { ...ctx.student, city: sanitizeCounsellorInput(value) || crmCity };
  }
  return next;
}

/** The inputs as the master prompt's own placeholders ({{why_field}} and so on). */
export function buildMasterInputsFromStory(raw: unknown): Record<string, string> {
  const s = cleanCounsellorStory(raw);
  const out: Record<string, string> = {};
  const put = (key: string, value?: string) => {
    if (value) out[key] = value;
  };
  put(
    "why_field",
    [s.academicInterest, s.fieldSwitchReason && `Reason for changing field: ${s.fieldSwitchReason}`]
      .filter(Boolean)
      .join("\n")
  );
  put("why_program", s.whyProgram);
  put("professor_or_module", s.universityFacts);
  put("projects_certs", s.projects);
  put("internships", s.relevantExperience);
  put("achievements", s.achievements);
  put("extracurriculars", s.extracurriculars);
  put("challenges", s.challenges);
  put("career_goals", s.careerGoal);
  put("why_country", s.whyCountry);
  put("gap_explanation", s.gapReason);
  return out;
}

export interface PersonalisationGap {
  key: CounsellorInputKey;
  label: string;
  reason: string;
}

/**
 * Details the counsellor should add for a personalised University SOP. Without them the letter
 * can only describe the student's records, and the generator will not invent the rest.
 */
export function getPersonalisationGaps(
  ctx: StudentDocumentContext,
  now: Date = new Date()
): PersonalisationGap[] {
  const story = cleanCounsellorStory(ctx.story);
  const gaps: PersonalisationGap[] = [];
  for (const field of COUNSELLOR_INPUT_FIELDS) {
    if (field.recommended && !story[field.key]) {
      gaps.push({ key: field.key, label: field.label, reason: "Needed to personalise the letter." });
    }
  }
  const finished = parseInt(ctx.academics.completionYear, 10);
  if (!story.gapReason && Number.isFinite(finished) && now.getFullYear() - finished >= 2) {
    gaps.push({
      key: "gapReason",
      label: "Gap years and what the student did",
      reason: `The last qualification ended in ${finished}. Explain the time since, if there was a gap.`,
    });
  }
  return gaps;
}
