import type { QualityContext, QualityIssue } from "@/services/ai/validators/masterQualityValidator";
/**
 * features/sop-generator/lib/masterDocumentOptions.ts
 *
 * Document type and word limit choices for the full document (master prompt) generator.
 * Shared by the modal (client) and /api/sop/generate-document (server) so both apply the
 * same rules.
 */

export type MasterDocumentType = "UNIVERSITY_SOP" | "VISA_SOP" | "COVER_LETTER";

export interface MasterDocumentOption {
  value: MasterDocumentType;
  label: string;
  description: string;
}

export const MASTER_DOCUMENT_OPTIONS: readonly MasterDocumentOption[] = [
  {
    value: "UNIVERSITY_SOP",
    label: "University SOP",
    description: "Statement of purpose for admission. No finance or family data.",
  },
  {
    value: "VISA_SOP",
    label: "Visa SOP",
    description: "Study permit or visa statement with funding, home ties and return plan.",
  },
  {
    value: "COVER_LETTER",
    label: "Cover Letter",
    description: "Formal letter to the admissions office, with a signature block.",
  },
];

export const MIN_WORD_LIMIT = 50;
export const MAX_WORD_LIMIT = 3000;

/** Quick picks. 250 is the short motivation letter many Italian portals ask for. */
export const WORD_LIMIT_PRESETS: readonly number[] = [250, 500, 1000, 1500];

export function isMasterDocumentType(value: unknown): value is MasterDocumentType {
  return MASTER_DOCUMENT_OPTIONS.some((o) => o.value === value);
}

/** Length the master prompt writes when no word limit is given. */
export function defaultWordLimitLabel(type: MasterDocumentType, country?: string): string {
  if (type === "COVER_LETTER") return "about 600 words";
  if (type === "VISA_SOP") {
    return /canada/i.test(country ?? "") ? "about 1400 words (Canada)" : "about 1000 words";
  }
  return "about 1000 words";
}

export type WordLimitResult =
  | { ok: true; value: number | undefined }
  | { ok: false; message: string };

/**
 * Parses the word limit field. Blank means "use the default" (value undefined).
 * Accepts whole numbers from MIN_WORD_LIMIT to MAX_WORD_LIMIT.
 */
export function parseWordLimit(input: unknown): WordLimitResult {
  if (input === undefined || input === null) return { ok: true, value: undefined };
  const raw = typeof input === "number" ? String(input) : String(input).trim();
  if (raw === "") return { ok: true, value: undefined };
  if (!/^\d+$/.test(raw)) {
    return { ok: false, message: "Enter the word limit as a whole number, for example 250." };
  }
  const value = Number(raw);
  if (value < MIN_WORD_LIMIT || value > MAX_WORD_LIMIT) {
    return {
      ok: false,
      message: `Word limit must be between ${MIN_WORD_LIMIT} and ${MAX_WORD_LIMIT}.`,
    };
  }
  return { ok: true, value };
}

export interface GenerateMasterDocumentSuccess {
  success: true;
  documentType: MasterDocumentType;
  document: string;
  /** Part 2 of the model output. Show it in the CRM only; never export it. */
  counsellorNotes: string[];
  warnings: string[];
  /** Output quality checks; blocking ones stop export until the text is fixed. */
  qualityIssues?: QualityIssue[];
  /** What those checks compared against, so edited text can be re-checked in the browser. */
  qualityContext?: QualityContext;
  model: string;
  wordCount: number;
}

export interface GenerateMasterDocumentFailure {
  success: false;
  error: {
    code: string;
    message: string;
    conflicts?: Array<{ field: string; values: string[]; message: string }>;
  };
}

export type GenerateMasterDocumentResponse =
  | GenerateMasterDocumentSuccess
  | GenerateMasterDocumentFailure;
