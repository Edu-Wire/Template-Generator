import type { DocumentData } from "@/types";

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Heading patterns per section id (matched in UPPERCASE first, then case-insensitively at a line start). */
const HEADINGS: Record<string, string> = {
  aboutMe: "ABOUT\\s*ME|PROFILE|PROFESSIONAL SUMMARY|SUMMARY|CAREER OBJECTIVE",
  education: "EDUCATION(?: AND TRAINING| & TRAINING)?|ACADEMIC BACKGROUND|QUALIFICATIONS",
  internships: "WORK EXPERIENCE|PROFESSIONAL EXPERIENCE|INTERNSHIPS?|EMPLOYMENT HISTORY|EXPERIENCE",
  academicProjects: "ACADEMIC PROJECTS|PROJECTS",
  certifications: "CERTIFICATIONS|CERTIFICATES",
  achievements: "ACHIEVEMENTS(?: ?(?:&|AND) ?AWARDS)?|AWARDS|HONOU?RS",
  leadershipActivities: "LEADERSHIP[A-Z &]*|EXTRACURRICULAR ACTIVITIES",
  volunteering: "VOLUNTEER(?:ING| EXPERIENCE)|COMMUNITY SERVICE",
  languages: "LANGUAGE SKILLS|LANGUAGES",
  englishCertificate: "IELTS|TOEFL|PTE|ENGLISH LANGUAGE (?:TEST|CERTIFICATE)[A-Z ]*|INTERNATIONAL ENGLISH LANGUAGE TESTING SYSTEM",
  skills: "(?<!LANGUAGE\\s)(?:SKILLS|KEY SKILLS|TECHNICAL SKILLS)",
  hobbies: "HOBBIES[A-Z &]*|INTERESTS",
  academicInterests: "ACADEMIC INTERESTS|RESEARCH INTERESTS",
  recommendations: "RECOMMENDATIONS|REFERENCES",
  declaration: "DECLARATION",
};

const DEFAULT_ORDER = [
  "aboutMe", "education", "internships", "academicProjects", "certifications", "achievements",
  "leadershipActivities", "volunteering", "languages", "englishCertificate", "skills", "hobbies", "declaration",
];

function firstIndex(text: string, pattern: string): number {
  const upper = new RegExp(`(?<![A-Z])(?:${pattern})(?![a-z])`);
  const m = upper.exec(text);
  if (m) return m.index;
  const line = new RegExp(`(?:^|\\n)[ \\t]*(?:${pattern})[ \\t]*:?[ \\t]*(?:\\n|$)`, "i").exec(text);
  return line ? line.index : -1;
}

/**
 * Orders the sections that have content by where their heading first appears in the uploaded
 * document's text. Headings that cannot be found keep their place from `fallback`, after the found ones.
 */
export function deriveOrderFromText(rawText: string, data: DocumentData, fallback: string[] = []): string[] | undefined {
  const present: Array<{ id: string; pattern: string }> = [];
  const has = (v: unknown) => (Array.isArray(v) ? v.length > 0 : Boolean(v));
  const add = (id: string, ok: boolean, pattern = HEADINGS[id]) => ok && pattern && present.push({ id, pattern });
  add("aboutMe", has(data.aboutMe));
  add("education", has(data.education));
  add("internships", has(data.internships));
  add("academicProjects", has(data.academicProjects));
  add("certifications", has(data.certifications));
  add("achievements", has(data.achievements));
  add("leadershipActivities", has(data.leadershipActivities));
  add("volunteering", has(data.volunteering));
  add("languages", has(data.languages) || has(data.motherTongue));
  add("englishCertificate", has(data.englishCertificate));
  add("skills", has(data.skills), data.skillsTitle ? `(?<!LANGUAGE\\s)(?:${esc(data.skillsTitle)})|${HEADINGS.skills}` : HEADINGS.skills);
  add("hobbies", has(data.hobbies));
  add("recommendations", has(data.recommendations));
  add("declaration", has(data.declaration));
  for (const c of data.customSections ?? []) add(`custom_${c.id}`, true, esc(c.title.trim()));

  const located = present
    .map((p) => ({ id: p.id, at: firstIndex(rawText, p.pattern) }))
    .filter((p) => p.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map((p) => p.id);
  if (located.length < 2) return undefined;

  // Headings the text layer lost (cut off or glued) are slotted in next to their usual neighbours.
  const result = [...located];
  const rank = (id: string) => {
    const i = DEFAULT_ORDER.indexOf(id);
    return i >= 0 ? i : DEFAULT_ORDER.indexOf("skills") + 0.5; // custom sections: after skills
  };
  for (const { id } of present) {
    if (result.includes(id)) continue;
    let at = 0;
    result.forEach((other, i) => {
      if (rank(other) <= rank(id)) at = i + 1;
    });
    result.splice(at, 0, id);
  }
  return [...result, ...fallback.filter((id) => !result.includes(id))];
}
