/**
 * features/sop-generator/lib/formatSopLetter.ts
 *
 * Puts a University SOP written by the master prompt into the approved SOP letter layout
 * (the same one the PDF and Word exports use):
 *
 *   STATEMENT OF PURPOSE            (centred, bold, underlined)
 *   Dear Admissions Committee,
 *   plain justified paragraphs
 *   Yours sincerely,
 *   <Student name>                  (bold)
 *
 * The model is asked for the body only, but it sometimes adds its own title, greeting or
 * sign off. Those are removed here so the layout is always the same.
 */

export const SOP_LETTER_TITLE = "STATEMENT OF PURPOSE";
export const SOP_LETTER_SALUTATION = "Dear Admissions Committee,";
export const SOP_LETTER_CLOSING = "Yours sincerely,";

export interface SopLetter {
  title: string;
  salutation: string;
  /** Body paragraphs, one string each, no line breaks inside. */
  paragraphs: string[];
  closing: string;
  signerName: string;
}

const TITLE_LINE = /^\W*statement\s+of\s+purpose\W*$/i;
const SALUTATION_LINE = /^dear\b[^\n]{0,80}$/i;
const CLOSING_LINE =
  /^(yours\s+(sincerely|faithfully|truly)|sincerely(\s+yours)?|(kind|best|warm)\s+regards|regards|respectfully(\s+yours)?|thank\s+you)\s*[,.!]?$/i;

export function buildSopLetter(text: string, studentName: string): SopLetter {
  const name = (studentName || "").trim();
  const lines = (text || "").replace(/\r\n?/g, "\n").split("\n").map((l) => l.trim());

  // Drop a leading title and greeting the model may have written.
  let start = 0;
  while (start < lines.length) {
    const line = lines[start];
    if (line === "" || TITLE_LINE.test(line) || SALUTATION_LINE.test(line)) start += 1;
    else break;
  }

  // Drop a trailing sign off: a closing phrase near the end, and everything after it.
  let end = lines.length;
  while (end > start && lines[end - 1] === "") end -= 1;
  for (let i = end - 1; i >= Math.max(start, end - 4); i -= 1) {
    if (CLOSING_LINE.test(lines[i])) {
      end = i;
      break;
    }
  }
  while (end > start && lines[end - 1] === "") end -= 1;
  // A bare signer name left at the end (no closing phrase) is removed too.
  if (name && end > start && lines[end - 1].toLowerCase() === name.toLowerCase()) end -= 1;

  const body = lines.slice(start, end).join("\n").trim();
  const blocks = body.includes("\n\n") ? body.split(/\n\s*\n/) : body.split("\n");
  const paragraphs = blocks.map((b) => b.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean);

  return {
    title: SOP_LETTER_TITLE,
    salutation: SOP_LETTER_SALUTATION,
    paragraphs,
    closing: SOP_LETTER_CLOSING,
    signerName: name,
  };
}

/** The whole letter as plain text, for copying. */
export function sopLetterToText(letter: SopLetter): string {
  return [
    letter.title,
    letter.salutation,
    ...letter.paragraphs,
    [letter.closing, letter.signerName].filter(Boolean).join("\n"),
  ].join("\n\n");
}

/**
 * Spreads the paragraphs over the workspace's SOP sections, in order. Sections with no
 * paragraph get an empty string (they are left out of the letter). If there are more
 * paragraphs than sections, the last section takes all the remaining ones.
 */
export function distributeParagraphsToSections(
  paragraphs: string[],
  sectionIds: string[]
): Record<string, string> {
  const out: Record<string, string> = {};
  const lastIndex = sectionIds.length - 1;
  sectionIds.forEach((id, i) => {
    if (i < lastIndex) out[id] = paragraphs[i] ?? "";
    else out[id] = paragraphs.slice(i).join("\n\n");
  });
  return out;
}

/**
 * Sections for /api/export/pdf and /api/export/docx. Both add the title, greeting and sign off
 * themselves, so only the paragraphs go in (one section, paragraphs separated by blank lines).
 */
export function sopLetterToExportSections(letter: SopLetter) {
  return [
    {
      id: "sop-body",
      title: "Statement of Purpose",
      content: letter.paragraphs.join("\n\n"),
    },
  ];
}
