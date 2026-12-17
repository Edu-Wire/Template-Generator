/**
 * services/ai/validators/masterQualityValidator.ts
 *
 * Quality checks for a finished document. Pure and free of server only imports, so the same
 * checks run on the server after generation and in the browser while a counsellor edits.
 *
 * "blocking" issues stop PDF and Word export until they are fixed. "warning" issues are shown
 * for counsellor review. Every check is skipped when the data it compares against is not given.
 */

import { KNOWN_UNIVERSITY_CITY_NAMES, isSameCity } from "@/services/normalization/universityCity";

export interface QualityContext {
  universityName?: string;
  courseName?: string;
  /** City of the university, when known. */
  universityCity?: string;
  /** The student's own cities (hometown, current city). They may be named freely. */
  studentCities?: string[];
  /** Score strings the document may state, e.g. "88.6%", "8.1 CGPA". Undefined skips the check. */
  allowedScores?: string[];
  /** Text the counsellor or the CRM supplied; named people, labs and rankings must come from it. */
  allowedFacts?: string[];
  wordLimit?: number;
}

export type QualityCode =
  | "PLACEHOLDER_OR_FIELD_NAME"
  | "WRONG_CITY"
  | "UNSUPPORTED_SCORE"
  | "UNSUPPORTED_CLAIM"
  | "INCOMPLETE_PARAGRAPH"
  | "WORD_COUNT"
  | "DUPLICATE_SENTENCE"
  | "REPEATED_NAME"
  | "REPEATED_SCORE"
  | "SPELLING_OR_GRAMMAR"
  | "UNIVERSITY_NOT_MENTIONED";

export interface QualityIssue {
  code: QualityCode;
  severity: "blocking" | "warning";
  message: string;
  excerpt?: string;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordsOf = (s: string) => s.split(/\s+/).filter(Boolean);
const normalise = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();

function numbersIn(text: string): number[] {
  return Array.from(text.matchAll(/\d+(?:\.\d+)?/g), (m) => parseFloat(m[0]));
}

function countOf(text: string, term: string): number {
  if (!term.trim()) return 0;
  return (text.match(new RegExp(escapeRe(term.trim()), "gi")) ?? []).length;
}

const INTERNAL_RE =
  /\b(?:undefined|null|NaN)\b|\[object|\[MISSING|\{\{|\}\}|NOT_PROVIDED|\bN\/A\b|\b(?:student|academics|destination|tests|career|sponsor|finance|story)\.[a-zA-Z]+\b|\b(?:intakeText|fullName|latestQualification|completionYear|degreeLevel|intakeMonth|universityHistory)\b/;

const CLAIM_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /\b(?:ranked|ranking|rankings)\b[^.]{0,60}/i, label: "a university ranking" },
  { re: /\btop[ -]?\d+\b[^.]{0,40}/i, label: "a ranking" },
  { re: /\b(?:QS|ARWU|Times Higher Education)\b/, label: "a ranking body" },
  { re: /\b\d{1,3}\s?%\s+(?:of\s+)?(?:its\s+)?(?:graduates|students|alumni)\b/i, label: "an employment statistic" },
  { re: /\bplacement (?:rate|record|statistics)\b/i, label: "an employment statistic" },
  { re: /\b(?:Prof(?:essor)?\.?|Dr\.)\s+[A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?/, label: "a faculty member" },
  { re: /\b[A-Z][A-Za-z]+(?:\s[A-Z][A-Za-z]+)?\s(?:Laboratory|Lab|Research Centre|Research Center)\b/, label: "a laboratory or research centre" },
];

export function validateDocumentQuality(text: string, qc: QualityContext = {}): QualityIssue[] {
  const issues: QualityIssue[] = [];
  const add = (i: QualityIssue) => issues.push(i);
  const lower = text.toLowerCase();
  const facts = (qc.allowedFacts ?? []).join("\n").toLowerCase();

  // Placeholders, "undefined", "null", "N/A" and internal field names.
  const internal = text.match(INTERNAL_RE);
  if (internal) {
    add({
      code: "PLACEHOLDER_OR_FIELD_NAME",
      severity: "blocking",
      message: `The text contains "${internal[0]}", which must never appear in a document.`,
      excerpt: internal[0],
    });
  }

  // A different city named for the university.
  if (qc.universityCity) {
    const own = [qc.universityCity, ...(qc.studentCities ?? [])].filter(Boolean);
    for (const city of KNOWN_UNIVERSITY_CITY_NAMES) {
      if (own.some((c) => isSameCity(c, city))) continue;
      if (new RegExp(`\\b${escapeRe(city)}\\b`, "i").test(text)) {
        add({
          code: "WRONG_CITY",
          severity: "blocking",
          message: `The text names ${city}, but ${qc.universityName || "the university"} is in ${qc.universityCity}.`,
          excerpt: city,
        });
        break;
      }
    }
  }

  // Scores and percentages must be the student's own.
  if (qc.allowedScores) {
    const allowed = qc.allowedScores.flatMap(numbersIn);
    const stated = Array.from(
      text.matchAll(/(\d{1,3}(?:\.\d+)?)\s?(?:%|percent\b|per cent\b)|\b(?:CGPA|GPA)\s+(?:of\s+)?(\d(?:\.\d+)?)|(\d(?:\.\d+)?)\s*(?:CGPA|GPA)\b/gi)
    );
    for (const m of stated) {
      const value = parseFloat(m[1] ?? m[2] ?? m[3]);
      if (!allowed.some((a) => Math.abs(a - value) < 0.001)) {
        add({
          code: "UNSUPPORTED_SCORE",
          severity: "blocking",
          message: `The score "${m[0].trim()}" does not match any score on the student's record.`,
          excerpt: m[0].trim(),
        });
        break;
      }
    }
    // The same score more than once.
    for (const score of new Set(allowed.map(String))) {
      const re = new RegExp(`(?<![\\d.])${escapeRe(score)}(?![\\d.])\\s?(?:%|percent|CGPA|GPA)`, "gi");
      if ((text.match(re) ?? []).length > 1) {
        add({ code: "REPEATED_SCORE", severity: "warning", message: `The score ${score} is stated more than once.`, excerpt: score });
        break;
      }
    }
  }

  // Claims that need a supplied source: rankings, statistics, faculty, laboratories.
  for (const { re, label } of CLAIM_PATTERNS) {
    const m = text.match(re);
    if (m && !facts.includes(m[0].trim().toLowerCase().slice(0, 40))) {
      const named = qc.universityName && m[0].toLowerCase().includes(qc.universityName.toLowerCase());
      if (!named) {
        add({
          code: "UNSUPPORTED_CLAIM",
          severity: "blocking",
          message: `The text mentions ${label} ("${m[0].trim().slice(0, 60)}") that is not in the verified details.`,
          excerpt: m[0].trim().slice(0, 60),
        });
      }
    }
  }

  // Paragraphs that stop mid sentence.
  const paragraphs = text.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  for (const p of paragraphs) {
    if (wordsOf(p).length >= 8 && !/[.!?"”’)]$/.test(p) && !/[:@]/.test(p.slice(-12))) {
      add({
        code: "INCOMPLETE_PARAGRAPH",
        severity: "blocking",
        message: "A paragraph ends without a full stop and may be cut off.",
        excerpt: p.slice(-60),
      });
      break;
    }
  }

  // Word count against the requested limit.
  if (qc.wordLimit && qc.wordLimit > 0) {
    const words = wordsOf(text).length;
    const ratio = words / qc.wordLimit;
    if (ratio > 1.2 || ratio < 0.7) {
      add({
        code: "WORD_COUNT",
        severity: "blocking",
        message: `The text has ${words} words against a limit of ${qc.wordLimit}. Bring it within about 20 percent.`,
      });
    } else if (ratio > 1.1 || ratio < 0.85) {
      add({ code: "WORD_COUNT", severity: "warning", message: `The text has ${words} words against a limit of ${qc.wordLimit}.` });
    }
  }

  // Duplicate sentences.
  const sentences = text.split(/(?<=[.!?])\s+/).map(normalise).filter((s) => wordsOf(s).length >= 6);
  const seen = new Set<string>();
  const dup = sentences.find((s) => (seen.has(s) ? true : (seen.add(s), false)));
  if (dup) add({ code: "DUPLICATE_SENTENCE", severity: "warning", message: "The same sentence appears more than once.", excerpt: dup.slice(0, 60) });

  // Names repeated too often.
  const perHundred = Math.max(1, Math.round(wordsOf(text).length / 400));
  const limit = 2 + perHundred;
  for (const [label, term] of [["university name", qc.universityName], ["programme name", qc.courseName]] as const) {
    if (term && countOf(text, term) > limit) {
      add({ code: "REPEATED_NAME", severity: "warning", message: `The ${label} "${term}" appears ${countOf(text, term)} times. Use short references after the first.`, excerpt: term });
    }
  }

  if (qc.universityName && countOf(text, qc.universityName) === 0 && wordsOf(text).length > 120) {
    add({ code: "UNIVERSITY_NOT_MENTIONED", severity: "warning", message: "The text never names the university." });
  }

  // Basic spelling and grammar slips.
  const repeated = text.match(/\b([A-Za-z]{2,})\s+\1\b/i);
  const spacing = text.match(/\s[,.;:!?]|,,|\.\./);
  const lowerStart = text.match(/[.!?]\s+[a-z]\w*/);
  if (repeated && !/^(?:had|that)$/i.test(repeated[1])) {
    add({ code: "SPELLING_OR_GRAMMAR", severity: "warning", message: `The word "${repeated[1]}" is repeated.`, excerpt: repeated[0] });
  } else if (spacing) {
    add({ code: "SPELLING_OR_GRAMMAR", severity: "warning", message: "There is a stray space or doubled punctuation.", excerpt: spacing[0].trim() });
  } else if (lowerStart && !/\b(?:e\.g|i\.e|etc|vs|dr|mr|mrs|ms)\.\s+[a-z]/i.test(lowerStart[0])) {
    add({ code: "SPELLING_OR_GRAMMAR", severity: "warning", message: "A sentence starts with a lowercase letter.", excerpt: lowerStart[0].trim() });
  }

  void lower;
  return issues;
}

export const blockingQualityIssues = (issues: QualityIssue[]) => issues.filter((i) => i.severity === "blocking");
