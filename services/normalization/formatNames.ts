/**
 * Display formatting for names the CRM stores in whatever case the intake form had.
 * Pure and deterministic; never invents text, only changes case, spacing and punctuation.
 */

const LOWER_WORDS = new Set(["of", "the", "and", "in", "for", "de", "di", "da", "del", "van", "von", "bin", "al", "der", "den", "ten", "ter", "la", "le"]);

const DEGREE_ABBREVIATIONS: Array<[RegExp, string]> = [
  [/\bph\.?\s?d\b\.?/gi, "Ph.D"],
  [/\bb\.?\s?arch\b\.?/gi, "B.Arch"],
  [/\bb\.?\s?com\b\.?/gi, "B.Com"],
  [/\bb\.?\s?sc\b\.?/gi, "B.Sc"],
  [/\bb\.?\s?tech\b\.?/gi, "B.Tech"],
  [/\bb\.?\s?ed\b\.?/gi, "B.Ed"],
  [/\bb\.?\s?e\b\.(?!\w)/gi, "B.E."],
  [/\bb\.?\s?a\b\.(?!\w)/gi, "B.A."],
  [/\bm\.?\s?com\b\.?/gi, "M.Com"],
  [/\bm\.?\s?sc\b\.?/gi, "M.Sc"],
  [/\bm\.?\s?tech\b\.?/gi, "M.Tech"],
  [/\bm\.?\s?a\b\.(?!\w)/gi, "M.A."],
  [/\b(bba|bca|mba|mca|llb|llm|bhm|bfa)\b/gi, "$1"],
];

function titleWord(word: string, index: number): string {
  const lower = word.toLowerCase();
  if (index > 0 && LOWER_WORDS.has(lower)) return lower;
  return lower.replace(/(^|['’-])([a-z])/g, (_m, p: string, c: string) => p + c.toUpperCase());
}

function isSingleCase(text: string): boolean {
  const letters = text.replace(/[^A-Za-z]/g, "");
  return letters.length > 1 && (letters === letters.toUpperCase() || letters === letters.toLowerCase());
}

/** "RATNIKA SHAHARE" -> "Ratnika Shahare". Names that already mix case are left alone. */
export function toDisplayName(name?: string | null): string {
  const clean = (name ?? "").replace(/\s+/g, " ").trim();
  if (!clean || !isSingleCase(clean)) return clean;
  return clean.split(" ").map(titleWord).join(" ");
}

/** Title case for an institution typed in capitals; mixed case input is left alone. */
export function toDisplayInstitution(name?: string | null): string {
  return toDisplayName(name);
}

/** Tidies spacing around brackets and fixes the case of known degree abbreviations. */
export function formatQualificationText(text: string): string {
  let out = text.replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").replace(/(\S)\(/g, "$1 (");
  for (const [re, replacement] of DEGREE_ABBREVIATIONS) {
    out = out.replace(re, replacement);
  }
  return out.replace(/[ \t]{2,}/g, " ");
}

/** "B.com ( Economics )" -> "B.Com (Economics)". */
export function formatQualification(value?: string | null): string {
  const clean = (value ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  // Short all-capital words are acronyms (BBA, MBA): only longer single-case text is title cased.
  const needsCase = isSingleCase(clean) && /[A-Za-z]{6,}/.test(clean) && !/\b[A-Z]\.[A-Za-z]/.test(clean);
  let out = needsCase ? clean.split(" ").map(titleWord).join(" ") : clean;
  out = formatQualificationText(out);
  // Words inside brackets are field names: capitalise them when typed in lower case.
  out = out.replace(/\(([^)]+)\)/g, (_m, inner: string) =>
    `(${inner === inner.toLowerCase() ? inner.split(" ").map(titleWord).join(" ") : inner})`
  );
  return out.trim();
}
