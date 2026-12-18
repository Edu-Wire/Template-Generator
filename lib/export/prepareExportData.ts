/**
 * lib/export/prepareExportData.ts
 *
 * Single transformation applied to a CV before it is shown in the live preview
 * or written to any export (PDF, DOCX, dashboard flat sections, embedded data).
 * Keeping it in one place guarantees every format agrees on:
 *   - hidden sections (removed, never merely collapsed)
 *   - sensitive field visibility (passport number)
 *   - what editor-only bookkeeping may leave the app (CRM baseline, field sources…)
 *
 * The stored document is never mutated; a transformed copy is returned.
 */

import type { DocumentData } from "@/types";
import { applyHiddenSections } from "@/features/document-generator/lib/sectionStatus";

/** Printed when the user has not written their own declaration. */
export const DEFAULT_DECLARATION =
  "I hereby declare that all the information provided above is true and accurate to the best of my knowledge.";

/** "inline" is the on-canvas editing view: hidden sections are removed but editable fields stay editable. */
export type ExportPurpose = "preview" | "inline" | "pdf" | "docx" | "flat" | "embed";

/**
 * The passport/ID number is printed for legacy documents (previous behaviour)
 * and for v2 documents only when the counsellor opted in.
 */
export function isIdentityDocumentVisible(data: DocumentData): boolean {
  if ((data.meta?.schemaVersion ?? 1) < 2) return true;
  return Boolean(data.personal?.includeIdentityDocumentInExport);
}

/** Meta keys that are editor bookkeeping and must never leave the app. */
const EDITOR_ONLY_META = ["crmBaseline", "crmSyncedAt", "fieldSource", "hiddenSections", "studentId", "applicationId"] as const;

export function prepareExportData(data: DocumentData, purpose: ExportPurpose = "pdf"): DocumentData {
  const out: DocumentData = { ...applyHiddenSections(data) };

  if (out.personal) {
    out.personal = { ...out.personal };
    if (purpose !== "inline" && !isIdentityDocumentVisible(data)) out.personal.passportNumber = "";
  }

  // Hidden sections are removed from the order too, so no format re-adds them.
  // The declaration is the exception: it is always part of the CV.
  const hidden = data.meta?.hiddenSections ?? [];
  if (hidden.length > 0 && out.sectionOrder) {
    out.sectionOrder = out.sectionOrder.filter((id) => id === "declaration" || !hidden.includes(id));
  }

  // The declaration is always printed: the user's own text, else the standard statement.
  // (Not applied to "flat"/"embed", which round-trip the stored data as it is.)
  if (purpose !== "flat" && purpose !== "embed") {
    out.declaration = data.declaration?.trim() ? data.declaration : DEFAULT_DECLARATION;
    if (out.sectionOrder && !out.sectionOrder.includes("declaration")) {
      out.sectionOrder = [...out.sectionOrder, "declaration"];
    }
  }

  // Hidden free-text custom sections (matched by title) are dropped as well.
  if (hidden.length > 0 && out.customSections) {
    out.customSections = out.customSections.filter((c) => !hidden.includes(`custom:${c.title}`));
  }

  if (out.meta) {
    const meta = { ...out.meta };
    if (purpose === "embed" || purpose === "docx" || purpose === "pdf") {
      for (const k of EDITOR_ONLY_META) delete (meta as Record<string, unknown>)[k];
    }
    out.meta = meta;
  }
  return out;
}

/** True when a heading in a flat section list belongs to a hidden section. */
export function isHeadingHidden(
  headingToId: (heading: string) => string | null,
  heading: string,
  hidden: readonly string[] | undefined
): boolean {
  if (!hidden || hidden.length === 0) return false;
  const id = headingToId(heading);
  return id !== null && hidden.includes(id);
}
