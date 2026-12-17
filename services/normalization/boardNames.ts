/**
 * Education boards are metadata about a school record, never an academic subject. Used to keep
 * a board name out of subject lists and to spot records that name two boards at once.
 */
export const BOARD_NAME_RE =
  /^(?:cbse|icse|isc|cisce|nios|ib|igcse|cambridge|state\s+board|[a-z .&]*\s+board(?:\s+of\s+[a-z .&]+)?|board\s+of\s+[a-z .&]+|[a-z .]*\s+(?:state\s+)?board)(?:\s+curriculum)?$/i;

const BOARD_TOKEN_RE = /\b(cbse|icse|isc|cisce|nios|igcse|state\s+board|ib)\b/gi;

/** Distinct board names mentioned in one text, lowercased ("CBSE / State Board" -> 2). */
export function boardsMentioned(text?: string | null): string[] {
  if (!text) return [];
  const found = new Set<string>();
  for (const m of text.matchAll(BOARD_TOKEN_RE)) found.add(m[1].toLowerCase().replace(/\s+/g, " "));
  return [...found];
}

/** Removes board names from a comma separated subject list ("State Board" -> ""). */
export function stripBoardNames(text?: string | null): string {
  if (!text) return "";
  return text
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s && !BOARD_NAME_RE.test(s) && boardsMentioned(s).length === 0)
    .join(", ");
}
