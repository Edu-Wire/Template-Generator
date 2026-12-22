/**
 * The academic background sentences of a University SOP, built from the verified record.
 *
 *  - A graduation year in the future reads "currently pursuing ... expect to graduate in YEAR",
 *    never "completed ... in YEAR".
 *  - A school board reads "under the CBSE"; a degree's awarding university reads
 *    "affiliated with X".
 *  - A score always carries its scale (88.6%, 6.65/10 CGPA). A bare number whose scale is not
 *    verified is left out instead of guessed.
 */

import type { StudentDocumentContext } from "../types/sop-generator";

const SCHOOL_RE =
  /\b(class|grade|xii|xi|12th|11th|10th|higher secondary|senior secondary|secondary|hsc|ssc|intermediate|plus two|pre[- ]?university|puc)\b|\+2/i;

export function isSchoolQualification(qualification: string): boolean {
  return SCHOOL_RE.test(qualification);
}

/** True when the study is not finished yet: the completion year is after the current year. */
export function isOngoing(year: string | undefined, now: Date = new Date()): boolean {
  const y = parseInt((year ?? "").trim(), 10);
  return Number.isFinite(y) && y > now.getFullYear();
}

/** "88.6%", "6.65/10 CGPA", "3.4/4 GPA", or "" when the scale cannot be verified. */
export function formatScore(score: string | undefined, gradingScale?: string): string {
  const raw = (score ?? "").replace(/\s+/g, " ").trim();
  if (!raw) return "";
  if (/%|percent/i.test(raw)) return raw.replace(/\s*percent(age)?/i, "%").replace(/\s+%/, "%");
  if (/cgpa|gpa|\/\s*\d/i.test(raw)) return raw;

  const n = parseFloat(raw);
  if (!Number.isFinite(n) || !/^\d+(\.\d+)?$/.test(raw)) return raw;
  const scale = (gradingScale ?? "").trim().toLowerCase();
  if (/percent/.test(scale) || scale === "100") return `${raw}%`;
  const s = parseFloat(scale);
  if (Number.isFinite(s) && s > 0 && s <= 10 && n <= s) return `${raw}/${scale} ${s === 10 ? "CGPA" : "GPA"}`;
  // A bare number above 10 can only be a percentage. Up to 10 it could be a CGPA or a GPA: unverified.
  if (n > 10 && n <= 100) return `${raw}%`;
  return "";
}

export function hasUnverifiedScale(ctx: StudentDocumentContext): boolean {
  const score = ctx.academics?.percentage?.trim();
  return Boolean(score) && formatScore(score, ctx.academics.gradingScale) === "";
}

function join(parts: string[]): string {
  return parts.filter(Boolean).join(" ");
}

export function buildAcademicLead(ctx: StudentDocumentContext, now: Date = new Date()): string {
  const { latestQualification: q, institution: inst, completionYear } = ctx.academics ?? {};
  if (!q?.trim() || !inst?.trim()) return "";
  return isOngoing(completionYear, now)
    ? `Currently pursuing my ${q} at ${inst}, `
    : `Having completed my ${q} at ${inst}, `;
}

export function buildAcademicStatement(ctx: StudentDocumentContext, now: Date = new Date()): string {
  const a = ctx.academics;
  if (!a) return "";
  const q = a.latestQualification?.trim();
  if (!q) return "";
  const inst = a.institution?.trim();
  const board = a.board?.trim();
  const year = a.completionYear?.trim();
  const subjects = a.subjects?.trim();
  const score = formatScore(a.percentage, a.gradingScale);
  const ongoing = isOngoing(year, now);
  const boardPhrase = board ? (isSchoolQualification(q) ? `under the ${board}` : `affiliated with ${board}`) : "";

  const first: string[] = [ongoing ? `I am currently pursuing my ${q}` : `I completed my ${q}`];
  if (inst) first.push(`at ${inst}`);
  let sentence = join(first);
  if (boardPhrase) sentence += `, ${boardPhrase}`;
  if (ongoing) {
    sentence += `, and expect to graduate in ${year}`;
  } else if (year) {
    sentence += `, in ${year}`;
  }
  if (!ongoing && subjects) sentence += `, focusing on ${subjects}`;
  sentence += ".";

  const extra: string[] = [];
  if (ongoing && subjects) extra.push(`My studies focus on ${subjects}.`);
  if (score) extra.push(ongoing ? `My current aggregate score is ${score}.` : `I achieved an aggregate score of ${score}.`);
  return join([sentence, ...extra]);
}

/** Resolver for `{{derived.*}}` placeholders. Returns undefined when there is nothing to say. */
export function deriveField(ctx: StudentDocumentContext, key: string, now: Date = new Date()): string | undefined {
  const value =
    key === "academicStatement" ? buildAcademicStatement(ctx, now)
    : key === "academicLead" ? buildAcademicLead(ctx, now)
    : "";
  return value || undefined;
}

/** The plain fields each derived placeholder reads, so a gap in one is still reported. */
export const DERIVED_DEPENDENCIES: Record<string, string[]> = {
  "derived.academicStatement": [
    "academics.latestQualification",
    "academics.institution",
    "academics.board",
    "academics.completionYear",
    "academics.subjects",
    "academics.percentage",
  ],
  "derived.academicLead": ["academics.latestQualification", "academics.institution"],
};

/**
 * Year used in the exported file name. The CRM holds no intake year, so when none is set and the
 * student is still studying, the year they graduate is used (they cannot start before it).
 */
export function sopFilenameYear(
  ctx: { destination: { intakeYear?: string }; academics: { completionYear?: string } },
  now: Date = new Date()
): number {
  const intake = Number.parseInt(ctx.destination.intakeYear ?? "", 10);
  const grad = Number.parseInt(ctx.academics.completionYear ?? "", 10);
  const current = now.getFullYear();
  if (Number.isFinite(intake) && intake > 2000) return Math.max(intake, Number.isFinite(grad) ? grad : 0);
  if (Number.isFinite(grad) && grad > current) return grad;
  return current;
}

/** True when a set intake year falls before the student's graduation year. */
export function intakeBeforeGraduation(ctx: {
  destination: { intakeYear?: string };
  academics: { completionYear?: string };
}): boolean {
  const intake = Number.parseInt(ctx.destination.intakeYear ?? "", 10);
  const grad = Number.parseInt(ctx.academics.completionYear ?? "", 10);
  return Number.isFinite(intake) && Number.isFinite(grad) && intake < grad;
}
