/**
 * features/document-generator/utils/educationDedupe.ts
 *
 * The CRM sometimes stores the same school record twice (one copy poorer than the other, often with
 * the grade written differently: "70.00%/100" vs "70.00%/Percentage"). Applied when a CV is built
 * from CRM data, this hides a row ONLY when another row already says everything it says.
 *
 * Conservative on purpose: rows that differ in any real fact (a different grade number, a different
 * date, extra details) are all kept — choosing between them is the counsellor's call. The CRM
 * record itself is never modified, and CVs that were already saved are not touched.
 */

import type { EducationEntry } from "@/types";

const norm = (v?: string) => (v ?? "").toLowerCase().replace(/\s+/g, " ").trim();
const GENERIC_SCHOOL_TITLE = /^(grade|class|standard)\s*\d+/i;

/** First number of a grade string: "70.00%/100" and "70.00%/Percentage" both give 70. */
function gradeNumber(v?: string): number | null {
  const m = /[\d.]+/.exec(v ?? "");
  const n = m ? parseFloat(m[0]) : NaN;
  return Number.isFinite(n) ? n : null;
}

/** "Label: value" facts from the pipe-separated CRM description, with grades keyed by number. */
function descriptionFacts(description?: string): string[] {
  return (description ?? "")
    .split("|")
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => {
      const g = /^(final grade|percentage|cgpa|score)\s*:\s*(.+)$/i.exec(t);
      const n = g ? gradeNumber(g[2]) : null;
      return n !== null ? `grade:${n}` : norm(t);
    });
}

function ownGrade(e: EducationEntry): number | null {
  return gradeNumber(e.finalGrade) ?? gradeNumber(e.percentage) ?? gradeNumber(e.cgpa);
}

function haystack(e: EducationEntry): string {
  return norm([e.institution, e.address, e.city, e.country, e.description, e.fieldOfStudy].filter(Boolean).join(" "));
}

/** True when `a` adds nothing that `b` does not already say. */
function isCoveredBy(a: EducationEntry, b: EducationEntry): boolean {
  // Dates: same end date, and a start date only if b has the same one.
  if (!a.endDate || a.endDate !== b.endDate) return false;
  if (a.startDate && a.startDate !== b.startDate) return false;

  // Institution: a's must be empty or the same school (case-insensitive).
  if (a.institution && norm(a.institution) !== norm(b.institution)) return false;

  // Grade: same number or a has none.
  const ga = ownGrade(a);
  if (ga !== null && ga !== ownGrade(b)) return false;

  // Title: equal, or a bare school-level row ("Grade 12th") whose grade matches a fuller row.
  const sameTitle = norm(a.qualification) === norm(b.qualification);
  const bareSchoolRow = GENERIC_SCHOOL_TITLE.test((a.qualification ?? "").trim()) && !a.institution && ga !== null;
  if (!sameTitle && !bareSchoolRow) return false;
  if (norm(a.fieldOfStudy) && norm(a.fieldOfStudy) !== norm(b.fieldOfStudy) && sameTitle) return false;

  // Every other fact of a (description facts, address) must already appear in b.
  const bFacts = new Set(descriptionFacts(b.description));
  const bText = haystack(b);
  const facts = descriptionFacts(a.description);
  if (a.address) facts.push(`address: ${norm(a.address)}`);
  return facts.every((f) => {
    if (bFacts.has(f)) return true;
    const value = f.includes(":") && !f.startsWith("grade:") ? f.slice(f.indexOf(":") + 1).trim() : f;
    return !f.startsWith("grade:") && value.length > 0 && bText.includes(value);
  });
}

export function dedupeEducationEntries(entries: EducationEntry[]): EducationEntry[] {
  return entries.filter(
    (a, i) => !entries.some((b, j) => j !== i && isCoveredBy(a, b) && (!isCoveredBy(b, a) || j < i))
  );
}
