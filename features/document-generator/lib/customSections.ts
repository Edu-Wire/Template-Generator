/**
 * features/document-generator/lib/customSections.ts
 *
 * Helpers for user-defined ("custom") sections: a free-form title plus free
 * text, stored in `DocumentData.customSections`. A custom section is placed in
 * `sectionOrder` by its raw `id` (the same convention the Studio dashboard uses).
 */

import type { CustomSectionEntry, DocumentData } from "@/types";
import { ALL_MOVABLE_SECTION_IDS } from "@/types";

const CUSTOM_PREFIX = "custom_";

/** Finds the custom section a section id refers to (raw id or `custom_<id>`). */
export function findCustomSection(
  data: Pick<DocumentData, "customSections">,
  sectionId: string
): CustomSectionEntry | undefined {
  return (data.customSections ?? []).find(
    (c) => c.id === sectionId || `${CUSTOM_PREFIX}${c.id}` === sectionId
  );
}

export function isCustomSectionId(
  data: Pick<DocumentData, "customSections">,
  sectionId: string
): boolean {
  return findCustomSection(data, sectionId) !== undefined;
}

/**
 * The full movable order: the saved order (or the default), any built-in section it
 * is missing, then every custom section it does not mention yet. `custom_<id>`
 * entries are normalised to the raw id and duplicates dropped.
 */
export function getCompleteSectionOrder(
  data: Pick<DocumentData, "sectionOrder" | "customSections">
): string[] {
  const saved = data.sectionOrder ?? ALL_MOVABLE_SECTION_IDS;
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (rawId: string) => {
    const custom = findCustomSection(data, rawId);
    const id = custom ? custom.id : rawId;
    if (seen.has(id)) return;
    seen.add(id);
    out.push(id);
  };
  saved.forEach(push);
  ALL_MOVABLE_SECTION_IDS.forEach(push);
  (data.customSections ?? []).forEach((c) => push(c.id));
  return out;
}

/** URL-safe slug of a title, used as the base of a custom section id. */
function slug(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "custom"
  );
}

/** Builds an id from the title that collides with no built-in or existing custom section. */
export function makeCustomSectionId(
  data: Pick<DocumentData, "customSections">,
  title: string
): string {
  const taken = new Set<string>([
    ...ALL_MOVABLE_SECTION_IDS,
    "personalDetails",
    "portfolio",
    ...(data.customSections ?? []).map((c) => c.id),
  ]);
  const base = slug(title);
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

/** Key used in `meta.hiddenSections` for a custom section (matches the export filter). */
export function customHiddenKey(entry: CustomSectionEntry): string {
  return `custom:${entry.title}`;
}
