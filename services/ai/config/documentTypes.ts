/**
 * services/ai/config/documentTypes.ts
 *
 * Supported document types for the AI Document Generation Architecture.
 */

export const DOCUMENT_TYPES = {
  VISA_COVER_LETTER: "VISA_COVER_LETTER",
  SOP: "SOP",
  LOR: "LOR",
  /** Master prompt types (see services/ai/prompts/masterPrompt.ts). */
  UNIVERSITY_SOP: "UNIVERSITY_SOP",
  VISA_SOP: "VISA_SOP",
  COVER_LETTER: "COVER_LETTER",
} as const;

export type DocumentType = (typeof DOCUMENT_TYPES)[keyof typeof DOCUMENT_TYPES];

export const SUPPORTED_DOCUMENT_TYPES: DocumentType[] = [
  DOCUMENT_TYPES.VISA_COVER_LETTER,
  DOCUMENT_TYPES.SOP,
  DOCUMENT_TYPES.LOR,
  DOCUMENT_TYPES.UNIVERSITY_SOP,
  DOCUMENT_TYPES.VISA_SOP,
  DOCUMENT_TYPES.COVER_LETTER,
];

/** Types written from the single master prompt instead of the per-section pipeline prompts. */
export const MASTER_PROMPT_DOCUMENT_TYPES: DocumentType[] = [
  DOCUMENT_TYPES.UNIVERSITY_SOP,
  DOCUMENT_TYPES.VISA_SOP,
  DOCUMENT_TYPES.COVER_LETTER,
];

export function isMasterPromptDocumentType(type: unknown): boolean {
  return MASTER_PROMPT_DOCUMENT_TYPES.includes(type as DocumentType);
}

export function isValidDocumentType(type: unknown): type is DocumentType {
  return (
    typeof type === "string" &&
    SUPPORTED_DOCUMENT_TYPES.includes(type as DocumentType)
  );
}
