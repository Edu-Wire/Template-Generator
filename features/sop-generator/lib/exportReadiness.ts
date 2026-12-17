/**
 * What blocks the export of a University SOP. Pure, so the workspace and the tests use the
 * same rule: blocking validation errors, an unresolved academic mismatch, missing essential
 * facts, and text with placeholders, a wrong university city, an invented claim or a cut off
 * paragraph.
 */

import { polishSopText } from "./polishSopText";
import type { StudentDocumentContext, TemplateSection, ValidationIssue } from "../types/sop-generator";
import { findMissingMarkers, interpolate } from "./interpolateTemplate";
import { blockingQualityIssues, validateDocumentQuality } from "@/services/ai/validators/masterQualityValidator";
import { lookupUniversityCity } from "@/services/normalization/universityCity";

/** Says which side the alignment check could not classify, and what it looked at. */
export function describeAlignmentUnknown(
  result: { sourceField?: { domain?: string }; targetField?: { domain?: string } } | null | undefined,
  qualifications: Array<{ levelOfStudy?: string; qualification?: string; subjects?: string; fieldOfStudy?: string }>,
  course?: string
): string {
  const parts: string[] = [];
  if (result?.sourceField?.domain === "UNKNOWN") {
    const checked = qualifications.length
      ? qualifications
          .map((q) => {
            const detail = q.fieldOfStudy || q.subjects;
            return `${[q.levelOfStudy, q.qualification].filter(Boolean).join(" ")} (${detail ? `subjects or field: ${detail}` : "no subjects or field recorded"})`;
          })
          .join("; ")
      : "no qualification records";
    parts.push(`The student's previous education could not be matched to a subject area. Checked: ${checked}.`);
  }
  if (result?.targetField?.domain === "UNKNOWN") {
    parts.push(`The course "${course || "unknown"}" could not be matched to a subject area.`);
  }
  if (parts.length) {
    parts.push("Add the missing subjects or field of study to the qualification in the CRM, or confirm the change of field in the alignment banner.");
  }
  return parts.join(" ");
}

export interface ExportReadinessInput {
  /** Why the alignment is unknown, from describeAlignmentUnknown(). Shown with the generic message. */
  alignmentDetail?: string;
  ctx: StudentDocumentContext;
  sections: TemplateSection[];
  sectionContents: Record<string, string>;
  validation: ValidationIssue[];
  isAlignmentBlocked?: boolean;
  isAlignmentUnknown?: boolean;
  /**
   * The letter must be written by the AI from the student's data. Blocks export while the
   * generic template paragraphs are still unchanged.
   */
  requireAiLetter?: boolean;
}

/** The letter as printed: placeholders filled, optional clauses dropped, no bold markers. */
export function renderSopLetterText(
  ctx: StudentDocumentContext,
  sections: TemplateSection[],
  sectionContents: Record<string, string>
): string {
  return sections
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((s) =>
      polishSopText(interpolate(sectionContents[s.id] ?? s.content, ctx, { dropOptional: true }))
    )
    .filter((t) => t.trim())
    .join("\n\n");
}

/** True while any generic-wording section still holds the unchanged template paragraph. */
export function stillTemplateText(
  sections: TemplateSection[],
  sectionContents: Record<string, string>
): boolean {
  return sections.some((s) => {
    if (!s.genericWording) return false;
    const current = sectionContents[s.id];
    return current === undefined || current === s.content;
  });
}

export function getSopExportBlockers(input: ExportReadinessInput): string[] {
  const { ctx, sections, sectionContents, validation } = input;
  const list: string[] = [];

  if (input.requireAiLetter && stillTemplateText(sections, sectionContents)) {
    list.push(
      'The letter has not been written yet. Click "Generate All AI" to write it from the student\'s own details.'
    );
  }

  for (const issue of validation) if (issue.severity === "error") list.push(issue.message);
  // The validation list already reports an alignment problem when it has the alignment result.
  const alignmentAlreadyListed = validation.some(
    (i) => i.severity === "error" && /^academic-(?:mismatch|alignment)/.test(i.id)
  );
  if (!alignmentAlreadyListed) {
    if (input.isAlignmentBlocked) list.push("The academic mismatch has not been confirmed.");
    if (input.isAlignmentUnknown) {
      list.push("Academic alignment could not be determined. Review the previous education and target course.");
    }
  }
  if (input.alignmentDetail) list.push(input.alignmentDetail);

  // Essential facts that are still unresolved (optional clauses were dropped, not flagged).
  const missing = new Set<string>();
  for (const s of sections) {
    const rendered = interpolate(sectionContents[s.id] ?? s.content, ctx, { dropOptional: true });
    for (const field of findMissingMarkers(rendered)) missing.add(field);
  }
  for (const field of missing) {
    const leaf = field.split(".").pop() || field;
    list.push(`Missing detail: ${leaf.replace(/([A-Z])/g, " $1").toLowerCase().trim()}.`);
  }

  const issues = validateDocumentQuality(renderSopLetterText(ctx, sections, sectionContents), {
    universityName: ctx.destination.university,
    courseName: ctx.destination.course,
    universityCity: lookupUniversityCity(ctx.destination.university) || undefined,
    studentCities: [ctx.student.city, ctx.story?.hometown].filter((c): c is string => Boolean(c)),
    allowedFacts: [
      ...Object.values(ctx.story ?? {}),
      ctx.destination.university,
      ctx.destination.course,
      ctx.academics.institution,
    ].filter((v): v is string => Boolean(v)),
  });
  for (const i of blockingQualityIssues(issues)) list.push(i.message);

  return Array.from(new Set(list));
}
