/**
 * features/document-generator/lib/sectionStatus.ts
 *
 * Pure helpers for the three-panel editor: per-section source indicator
 * (CRM populated / manually edited / AI generated / missing), validation
 * (missing / invalid), and hiding sections from the preview and export.
 */

import type { DocumentData } from "@/types";
import { flattenCrmFields } from "./crmRefresh";
import { findCustomSection, customHiddenKey } from "./customSections";

export type SectionSource = "crm" | "edited" | "ai" | "manual" | "missing";
export type SectionValidity = "ok" | "missing" | "invalid";

export interface SectionStatus {
  source: SectionSource;
  validity: SectionValidity;
  messages: string[];
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[+()\-.\s\d]{6,20}$/;

/** Sections the CRM baseline tracks, keyed by the flattened path prefix. */
const BASELINE_PREFIX: Record<string, string> = {
  personalDetails: "personal.",
  education: "education.",
  employment: "employment.",
  internships: "internships.",
  achievements: "achievements.",
  certifications: "certifications.",
};

function isFilled(data: DocumentData, id: string): boolean {
  const custom = findCustomSection(data, id);
  if (custom) return custom.content.trim().length > 0;
  switch (id) {
    case "personalDetails":
      return Boolean(data.personal?.fullName?.trim());
    case "aboutMe":
      return Boolean(data.aboutMe?.trim());
    case "englishCertificate":
      return Boolean(data.englishCertificate?.examName || data.englishCertificate?.score);
    case "declaration":
      return Boolean(data.declaration?.trim());
    case "languages":
      return (
        Boolean(data.motherTongue?.trim()) ||
        (data.motherTongues ?? []).length > 0 ||
        (data.languages ?? []).some((l) => l.language?.trim())
      );
    default: {
      const v = (data as unknown as Record<string, unknown>)[id];
      return Array.isArray(v) ? v.length > 0 : Boolean(v);
    }
  }
}

function dateOrderIssues(
  list: Array<{ startDate?: string; endDate?: string }> | undefined,
  label: string
): string[] {
  const out: string[] = [];
  (list ?? []).forEach((e, i) => {
    if (e.startDate && e.endDate && e.startDate > e.endDate) {
      out.push(`${label} #${i + 1}: end date is before start date.`);
    }
  });
  return out;
}

function validate(data: DocumentData, id: string): { missing: string[]; invalid: string[] } {
  const missing: string[] = [];
  const invalid: string[] = [];
  if (id === "personalDetails") {
    const p = data.personal;
    if (!p?.fullName?.trim()) missing.push("Full name");
    if (!p?.email?.trim()) missing.push("Email");
    else if (!EMAIL_RE.test(p.email.trim())) invalid.push("Email address looks invalid.");
    if (!p?.phone?.trim()) missing.push("Phone");
    else if (!PHONE_RE.test(p.phone.trim())) invalid.push("Phone number looks invalid.");
    (p?.additionalEmails ?? []).filter(Boolean).forEach((e) => {
      if (!EMAIL_RE.test(e.trim())) invalid.push(`Additional email "${e}" looks invalid.`);
    });
    if (!p?.nationality?.trim()) missing.push("Nationality");
  } else if (id === "education") {
    invalid.push(...dateOrderIssues(data.education, "Education"));
    (data.education ?? []).forEach((e, i) => {
      if (!e.institution?.trim()) missing.push(`Education #${i + 1}: institution`);
    });
  } else if (id === "employment") {
    invalid.push(...dateOrderIssues(data.employment, "Employment"));
    (data.employment ?? []).forEach((e, i) => {
      if (!e.company?.trim()) missing.push(`Employment #${i + 1}: employer`);
    });
  } else if (id === "internships") {
    invalid.push(...dateOrderIssues(data.internships, "Internship"));
  } else if (id === "languages") {
    // Never invented: an empty language section is simply missing.
    if (!isFilled(data, id)) missing.push("Mother tongue / languages");
  }
  return { missing, invalid };
}

export function getSectionSource(data: DocumentData, id: string): SectionSource {
  if (!isFilled(data, id)) return "missing";
  if (data.meta?.fieldSource?.[id] === "ai") return "ai";
  const prefix = BASELINE_PREFIX[id];
  const baseline = data.meta?.crmBaseline;
  if (prefix && baseline) {
    const current = flattenCrmFields(data);
    const keys = new Set([
      ...Object.keys(baseline).filter((k) => k.startsWith(prefix)),
      ...Object.keys(current).filter((k) => k.startsWith(prefix)),
    ]);
    if (keys.size === 0) return "manual";
    for (const k of keys) {
      if ((baseline[k] ?? "") !== (current[k] ?? "")) return "edited";
    }
    return "crm";
  }
  return "manual";
}

export function getSectionStatus(data: DocumentData, id: string): SectionStatus {
  const { missing, invalid } = validate(data, id);
  const messages = [...invalid, ...missing.map((m) => `Missing: ${m}`)];
  const validity: SectionValidity = invalid.length ? "invalid" : missing.length ? "missing" : "ok";
  return { source: getSectionSource(data, id), validity, messages };
}

/** Profile completion: share of sections that have content, personal details counted as one. */
export function getProfileCompletion(data: DocumentData, ids: string[]): { filled: number; total: number; percent: number } {
  const hiddenIds = data.meta?.hiddenSections ?? [];
  const visible = ids.filter((id) => {
    const custom = findCustomSection(data, id);
    return !hiddenIds.includes(custom ? customHiddenKey(custom) : id);
  });
  const filled = visible.filter((id) => isFilled(data, id)).length;  const total = visible.length;
  return { filled, total, percent: total === 0 ? 0 : Math.round((filled / total) * 100) };
}

const HIDE_PATCH: Record<string, Partial<DocumentData>> = {
  aboutMe: { aboutMe: "" },
  education: { education: [] },
  employment: { employment: [] },
  internships: { internships: [] },
  academicProjects: { academicProjects: [] },
  certifications: { certifications: [] },
  academicInterests: { academicInterests: [] },
  achievements: { achievements: [] },
  leadershipActivities: { leadershipActivities: [] },
  volunteering: { volunteering: [] },
  languages: { languages: [], motherTongue: "", motherTongues: [] },
  englishCertificate: { englishCertificate: undefined, languageExams: [] },
  skills: { skills: [] },
  hobbies: { hobbies: [] },
  recommendations: { recommendations: [] },
  declaration: { declaration: "" },
};

/**
 * Returns a copy of the CV with hidden sections emptied, for the preview and
 * PDF. The stored document is never modified, so hiding is reversible.
 */
export function applyHiddenSections(data: DocumentData): DocumentData {
  const hidden = data.meta?.hiddenSections ?? [];
  if (hidden.length === 0) return data;
  const next = { ...data } as DocumentData;
  for (const id of hidden) {
    Object.assign(next, HIDE_PATCH[id] ?? {});
  }
  return next;
}
