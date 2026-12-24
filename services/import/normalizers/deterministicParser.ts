/**
 * services/import/normalizers/deterministicParser.ts
 *
 * Fast, 100% deterministic text extraction for resume documents.
 * Extracts contact information, links, dates, and splits text into
 * sections matching the 16 Resume Builder sections without using AI.
 *
 * Unknown headings are captured as customSections — never discarded.
 */

import type { DocumentData, PersonalDetails, SkillEntry, LanguageEntry, CustomSectionEntry } from "@/types";
import { generateId } from "@/lib/generateId";

const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,7}\b/g;
/**
 * Flattened PDF text can glue the next label onto an address ("a@b.comHome: …"). Cut at the first
 * well-known TLD that is directly followed by a capital letter.
 */
export function cleanEmail(raw: string | undefined): string | undefined {
  if (!raw) return raw;
  const m = raw.match(/^(.+?@[A-Za-z0-9-]+(?:\.[a-z0-9-]+)*?\.(?:com|org|net|edu|gov|info|biz|io|co|ac|in|uk|it|de|fr|us|ca|au))(?=[A-Z]|$)/);
  return m ? m[1] : raw;
}

const PHONE_REGEX = /(?:\(?\+?\d{1,3}\)?[-.\s]?)?(?:\(?\d{2,4}\)?[-.\s]?)?\d{3,5}[-.\s]?\d{4,6}/g;
const URL_REGEX = /\b(?:https?:\/\/|www\.)[^\s/$.?#].[^\s]*/gi;

const SECTION_PATTERNS: { key: keyof DocumentData; regex: RegExp }[] = [
  {
    key: "aboutMe",
    regex: /^(?:summary|professional summary|executive summary|profile|about me|academic profile|career objective|objective)\b/i,
  },
  {
    key: "education",
    regex: /^(?:education|academic background|academic qualifications|academics|education & training|qualifications|degrees)\b/i,
  },
  {
    key: "internships",
    regex: /^(?:experience|work experience|professional experience|employment history|internships|internships & work experience|career history|work history)\b/i,
  },
  {
    key: "academicProjects",
    regex: /^(?:academic projects|projects|key projects|capstone projects|personal projects|technical projects)\b/i,
  },
  {
    key: "skills",
    regex: /^(?:(?=[^•]{0,60}$)(?:digital|analytical|analytics|computer|it|professional|transferable|soft|personal)\b[\w &,/-]*\bskills|skills|technical skills|core competencies|key skills|academic & transferable skills|competencies|areas of expertise|technologies)\b/i,
  },
  {
    key: "languages",
    regex: /^(?:languages|language skills|language proficiency|languages known)\b/i,
  },
  {
    key: "certifications",
    regex: /^(?:certifications|courses & certifications|certificates|professional certifications|licenses & certifications|licenses)\b/i,
  },
  {
    key: "achievements",
    regex: /^(?:achievements|awards|achievements & awards|honors|honours & awards|key achievements)\b/i,
  },
  {
    key: "leadershipActivities",
    regex: /^(?:leadership|leadership activities|extracurricular activities|leadership & extracurricular|positions of responsibility)\b/i,
  },
  {
    key: "volunteering",
    regex: /^(?:volunteering|volunteer experience|community service|social work)\b/i,
  },
  {
    key: "academicInterests",
    regex: /^(?:academic interests|areas of interest|research interests|fields of interest)\b/i,
  },
  {
    key: "hobbies",
    regex: /^(?:hobbies|personal interests|hobbies & personal interests|interests|leisure activities)\b/i,
  },
  {
    key: "recommendations",
    regex: /^(?:recommendations|references|referees)\b/i,
  },
  {
    key: "declaration",
    regex: /^(?:declaration|statement of integrity)\b/i,
  },
];

export interface SectionChunk {
  key: keyof DocumentData;
  heading: string;
  lines: string[];
}

/** A content block whose heading was not matched by SECTION_PATTERNS. */
export interface UnknownSectionChunk {
  heading: string;
  lines: string[];
}

export interface DeterministicParseResult {
  personal: PersonalDetails;
  sectionChunks: SectionChunk[];
  unmappedLines: string[];
  unknownSectionChunks: UnknownSectionChunk[];
  candidateData: DocumentData;
}

export function parseDocumentDeterministically(rawText: string): DeterministicParseResult {
  const allLines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const personal: PersonalDetails = {};
  const unmappedLines: string[] = [];

  // 1. Extract contact details from first 30 lines
  const headerLines = allLines.slice(0, 30);
  const headerBlock = headerLines.join(" ");

  const emails = headerBlock.match(EMAIL_REGEX);
  if (emails && emails.length > 0) {
    personal.email = cleanEmail(emails[0]);
  }

  // Digits inside links (e.g. linkedin.com/in/name-960022205) are not phone numbers
  const phones = headerBlock.replace(URL_REGEX, " ").match(PHONE_REGEX);
  if (phones && phones.length > 0) {
    // Filter out strings that look like years (e.g. 2020-2024)
    const validPhones = phones.filter((p) => p.replace(/\D/g, "").length >= 7 && !p.includes("2020") && !p.includes("2024"));
    if (validPhones.length > 0) {
      personal.phone = validPhones[0].trim();
    }
  }

  // Name is typically in the first 3 lines, excluding emails/phones
  for (const line of allLines.slice(0, 5)) {
    if (
      line.length > 2 &&
      line.length < 50 &&
      !line.includes("@") &&
      !line.match(PHONE_REGEX) &&
      !line.match(URL_REGEX) &&
      !line.toLowerCase().includes("resume") &&
      !line.toLowerCase().includes("curriculum vitae")
    ) {
      personal.fullName = line;
      break;
    }
  }

  /**
   * Heuristic: a line that looks like a section heading is typically:
   * - ALL CAPS, or Title Case
   * - Short (< 60 chars)
   * - Not containing sentence-ending punctuation mid-line
   * - Stands alone on a line (which we cannot know in flat text, but we approximate)
   */
  function looksLikeUnknownHeading(line: string): boolean {
    if (line.length < 3 || line.length > 60) return false;
    // Bullet / list lines are content, never headings
    if (/^[▪•·●◦■□\-*–—]/.test(line)) return false;
    // Contains digits mixed with text (dates) → not a heading
    if (/\d{4}/.test(line)) return false;
    // Sentence that ends with punctuation → body text
    if (/[.?!,;]$/.test(line)) return false;
    // All uppercase → strong heading signal
    if (line === line.toUpperCase() && /[A-Z]/.test(line)) return true;
    // Title Case (first letter of each word capitalised, no lowercase-only words > 3 chars)
    const words = line.split(/\s+/);
    if (words.length <= 5 && words.every((w) => !w || /^[A-Z]/.test(w) || w.length <= 3)) return true;
    return false;
  }

  /** Uses the neighbouring lines to rule out field labels, field values and entry titles. */
  function isUnknownHeadingAt(index: number): boolean {
    const line = allLines[index];
    if (!looksLikeUnknownHeading(line)) return false;
    // "Website:" is a field label; an ALL CAPS "PUBLICATIONS:" can still be a heading
    if (line.endsWith(":") && line !== line.toUpperCase()) return false;
    const previous = allLines[index - 1] ?? "";
    // The value of the label above it ("Gender:" / "Male")
    if (previous.endsWith(":") && previous !== previous.toUpperCase()) return false;
    // The text of a list item whose bullet was extracted onto its own line
    if (/^[▪•·●◦■□]$/.test(previous)) return false;
    // An entry title directly above its "[ start – end ]" dates
    if (/^\[.*\d{4}.*\]$/.test(allLines[index + 1] ?? "")) return false;
    return true;
  }

  // 2. Segment lines by section headings (known + unknown)
  const sectionChunks: SectionChunk[] = [];
  const unknownSectionChunks: UnknownSectionChunk[] = [];
  let currentKnownChunk: SectionChunk | null = null;
  let currentUnknownChunk: UnknownSectionChunk | null = null;
  // Every chunk in the order it appears in the document (known and unknown interleaved).
  const sequence: Array<SectionChunk | UnknownSectionChunk> = [];

  for (const [index, line] of allLines.entries()) {
    // The candidate's name and contact lines (before any section starts) are header details, not sections
    if (!currentKnownChunk && !currentUnknownChunk) {
      if (line === personal.fullName || line.includes("@") || /https?:\/\/|www\./i.test(line)) {
        unmappedLines.push(line);
        continue;
      }
    }
    // A list item ("•" / "Leadership Potential") is content even when it starts like a heading
    const isListItem = /^[▪•·●◦■□]$/.test(allLines[index - 1] ?? "");
    const matched = isListItem ? undefined : SECTION_PATTERNS.find((pattern) => pattern.regex.test(line));

    if (matched) {
      // Close any open chunks
      if (currentKnownChunk) sectionChunks.push(currentKnownChunk);
      if (currentUnknownChunk) unknownSectionChunks.push(currentUnknownChunk);
      currentUnknownChunk = null;
      currentKnownChunk = {
        key: matched.key,
        heading: line,
        lines: [],
      };
      sequence.push(currentKnownChunk);
    } else if (!currentKnownChunk && !currentUnknownChunk && isUnknownHeadingAt(index)) {
      // Potential unknown section heading before any known section
      if (currentUnknownChunk) unknownSectionChunks.push(currentUnknownChunk);
      currentUnknownChunk = { heading: line, lines: [] };
      sequence.push(currentUnknownChunk);
    } else if (currentKnownChunk) {
      // Check if this line might be starting an unknown section within known content
      if (!SECTION_PATTERNS.find((p) => p.regex.test(line)) && isUnknownHeadingAt(index) && currentKnownChunk.lines.length > 0) {
        // Could be an unknown sub-section — treat as new unknown chunk
        sectionChunks.push(currentKnownChunk);
        currentKnownChunk = null;
        if (currentUnknownChunk) unknownSectionChunks.push(currentUnknownChunk);
        currentUnknownChunk = { heading: line, lines: [] };
        sequence.push(currentUnknownChunk);
      } else {
        currentKnownChunk.lines.push(line);
      }
    } else if (currentUnknownChunk) {
      if (isUnknownHeadingAt(index) && currentUnknownChunk.lines.length > 0) {
        // New unknown section heading
        unknownSectionChunks.push(currentUnknownChunk);
        currentUnknownChunk = { heading: line, lines: [] };
        sequence.push(currentUnknownChunk);
      } else {
        currentUnknownChunk.lines.push(line);
      }
    } else {
      unmappedLines.push(line);
    }
  }

  if (currentKnownChunk) sectionChunks.push(currentKnownChunk);
  if (currentUnknownChunk) unknownSectionChunks.push(currentUnknownChunk);

  // 3. Build candidate initial DocumentData for straightforward sections
  const candidateData: DocumentData = {
    personal,
  };

  for (const chunk of sectionChunks) {
    if (chunk.key === "aboutMe") {
      candidateData.aboutMe = chunk.lines.join(" ");
    } else if (chunk.key === "declaration") {
      candidateData.declaration = chunk.lines.join(" ");
    } else if (chunk.key === "hobbies") {
      const hobbyNames: string[] = [];
      for (const line of chunk.lines) {
        const parts = line.split(/[,•|·;]/).map((s) => s.trim()).filter(Boolean);
        hobbyNames.push(...parts);
      }
      if (hobbyNames.length > 0) {
        candidateData.hobbies = hobbyNames.map((name) => ({
          id: generateId(),
          name,
        }));
      }
    } else if (chunk.key === "skills") {
      const skillNames: string[] = [];
      for (const line of chunk.lines) {
        const parts = line.split(/[,•|·;]/).map((s) => s.trim()).filter(Boolean);
        skillNames.push(...parts);
      }
      if (skillNames.length > 0) {
        candidateData.skills = skillNames.map(
          (name): SkillEntry => ({
            id: generateId(),
            name,
          })
        );
      }
    } else if (chunk.key === "languages") {
      const langs: string[] = [];
      for (const line of chunk.lines) {
        const parts = line.split(/[,•|·;]/).map((s) => s.trim()).filter(Boolean);
        langs.push(...parts);
      }
      if (langs.length > 0) {
        candidateData.languages = langs.map(
          (lang): LanguageEntry => ({
            id: generateId(),
            language: lang,
          })
        );
      }
    }
  }

  // 4. Preserve unknown sections as customSections — never discard content
  if (unknownSectionChunks.length > 0) {
    candidateData.customSections = unknownSectionChunks.map((us) => ({
      id: generateId(),
      title: us.heading,
      content: us.lines.join("\n"),
    }));
  }

  // 5. Keep the uploaded CV's own heading for Skills, and its section order.
  const skillsChunk = sectionChunks.find((c) => c.key === "skills");
  if (
    skillsChunk &&
    skillsChunk.heading.length <= 60 &&
    !skillsChunk.heading.includes("•") &&
    !/^(?:skills|digital skills)$/i.test(skillsChunk.heading.trim())
  ) {
    candidateData.skillsTitle = skillsChunk.heading.trim();
  }
  const order: string[] = [];
  for (const chunk of sequence) {
    if ("key" in chunk) {
      if (!order.includes(chunk.key as string)) order.push(chunk.key as string);
    } else {
      const idx = unknownSectionChunks.indexOf(chunk);
      const custom = idx >= 0 ? candidateData.customSections?.[idx] : undefined;
      if (custom) order.push(`custom_${custom.id}`);
    }
  }
  if (order.length > 0) candidateData.sectionOrder = order;

  return {
    personal,
    sectionChunks,
    unknownSectionChunks,
    unmappedLines,
    candidateData,
  };
}
