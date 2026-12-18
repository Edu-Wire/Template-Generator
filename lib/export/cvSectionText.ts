/**
 * lib/export/cvSectionText.ts
 *
 * Shared text formatting/parsing for CV facts that the flat "studio section"
 * text (dashboard editor, DOCX) must carry in addition to the structured model.
 * One definition is used for both directions, so formatting then parsing is lossless.
 */

import type { EducationEntry, EnglishCertificate, LanguageExam, WorkExperienceEntry } from "@/types";

const clean = (v?: string) => v?.trim() ?? "";

// ── Education extras ────────────────────────────────────────────────────────

/** "Label: value" tokens for additional education information. */
export function formatEducationExtras(e: EducationEntry): string[] {
  const out: string[] = [];
  const add = (label: string, v?: string) => clean(v) && out.push(`${label}: ${clean(v)}`);
  add("Specialisation", e.specialisation);
  add("Level", e.educationLevel);
  add("Main subjects", e.mainSubjects);
  add("Thesis", e.thesisTitle);
  if (clean(e.cgpa)) out.push(`CGPA: ${clean(e.cgpa)}${clean(e.cgpaScale) ? ` / ${clean(e.cgpaScale)}` : ""}`);
  add("Percentage", e.percentage);
  add("EQF level", e.eqfLevel);
  if (clean(e.credits)) out.push(`Credits: ${clean(e.credits)}${clean(e.creditType) ? ` ${clean(e.creditType)}` : ""}`);
  add("Supporting link", e.supportingLink);
  return out;
}

export function parseEducationExtraToken(token: string): Partial<EducationEntry> | null {
  const m = token.match(/^(Specialisation|Level|Main subjects|Thesis|CGPA|Percentage|EQF level|Credits|Supporting link)\s*:\s*(.+)$/i);
  if (!m) return null;
  const v = m[2].trim();
  switch (m[1].toLowerCase()) {
    case "specialisation": return { specialisation: v };
    case "level": return { educationLevel: v };
    case "main subjects": return { mainSubjects: v };
    case "thesis": return { thesisTitle: v };
    case "cgpa": {
      const [g, scale] = v.split(/\s*\/\s*/);
      return { cgpa: g, ...(scale ? { cgpaScale: scale } : {}) };
    }
    case "percentage": return { percentage: v };
    case "eqf level": return { eqfLevel: v };
    case "credits": {
      const cm = v.match(/^(\S+)(?:\s+(.+))?$/);
      return { credits: cm?.[1] ?? v, ...(cm?.[2] ? { creditType: cm[2] } : {}) };
    }
    case "supporting link": return { supportingLink: v };
  }
  return null;
}

// ── Employment extras ───────────────────────────────────────────────────────

export function formatEmploymentExtras(e: WorkExperienceEntry): string[] {
  const out: string[] = [];
  const add = (label: string, v?: string) => clean(v) && out.push(`${label}: ${clean(v)}`);
  add("Employment type", e.employmentType);
  add("Department", e.department);
  add("Sector", e.sector);
  add("Employer website", e.website);
  add("City", e.city);
  add("Country", e.country);
  return out;
}

export function parseEmploymentExtraToken(token: string): Partial<WorkExperienceEntry> | null {
  const m = token.match(/^(Employment type|Department|Sector|Employer website|City|Country)\s*:\s*(.+)$/i);
  if (!m) return null;
  const v = m[2].trim();
  switch (m[1].toLowerCase()) {
    case "employment type": return { employmentType: v };
    case "department": return { department: v };
    case "sector": return { sector: v };
    case "employer website": return { website: v };
    case "city": return { city: v };
    case "country": return { country: v };
  }
  return null;
}

// ── Language examinations ───────────────────────────────────────────────────

export const OTHER_EXAMS_HEADING = "Other language examinations:";

export function formatLanguageExamLine(x: LanguageExam): string {
  const parts: string[] = [];
  if (clean(x.overallScore)) parts.push(`Overall ${clean(x.overallScore)}`);
  if (clean(x.listening)) parts.push(`Listening ${clean(x.listening)}`);
  if (clean(x.reading)) parts.push(`Reading ${clean(x.reading)}`);
  if (clean(x.writing)) parts.push(`Writing ${clean(x.writing)}`);
  if (clean(x.speaking)) parts.push(`Speaking ${clean(x.speaking)}`);
  if (clean(x.issuingOrganisation)) parts.push(`Issuer: ${clean(x.issuingOrganisation)}`);
  if (clean(x.certificateReference)) parts.push(`Ref: ${clean(x.certificateReference)}`);
  if (clean(x.examDate)) parts.push(`Date: ${clean(x.examDate)}`);
  return `• ${clean(x.examName) || "Language examination"}${parts.length ? ` - ${parts.join("; ")}` : ""}`;
}

export function parseLanguageExamLine(line: string, id: string): LanguageExam | null {
  const m = line.match(/^[•\-*]\s*(.+?)(?:\s+-\s+(.*))?$/);
  if (!m) return null;
  const exam: LanguageExam = { id, examName: m[1].trim() };
  for (const tok of (m[2] ?? "").split(";").map((t) => t.trim()).filter(Boolean)) {
    const t = tok.match(/^(Overall|Listening|Reading|Writing|Speaking|Issuer|Ref|Date)\s*:?\s+(.+)$/i);
    if (!t) continue;
    const v = t[2].trim();
    switch (t[1].toLowerCase()) {
      case "overall": exam.overallScore = v; break;
      case "listening": exam.listening = v; break;
      case "reading": exam.reading = v; break;
      case "writing": exam.writing = v; break;
      case "speaking": exam.speaking = v; break;
      case "issuer": exam.issuingOrganisation = v; break;
      case "ref": exam.certificateReference = v; break;
      case "date": exam.examDate = v; break;
    }
  }
  return exam;
}

/** Splits the text of the certificate section into the primary part and the "other examinations" lines. */
export function splitCertificateText(content: string): { primary: string; exams: LanguageExam[] } {
  const idx = content.toLowerCase().indexOf(OTHER_EXAMS_HEADING.toLowerCase());
  if (idx < 0) return { primary: content, exams: [] };
  const exams = content
    .slice(idx + OTHER_EXAMS_HEADING.length)
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l, i) => parseLanguageExamLine(l, `exam-${i}`))
    .filter((x): x is LanguageExam => x !== null);
  return { primary: content.slice(0, idx).trim(), exams };
}

/** Full text of the certificate section: the primary test (never defaulting values) plus other exams. */
export function formatCertificateSectionText(cert: EnglishCertificate | undefined, exams: LanguageExam[] | undefined): string {
  const lines: string[] = [];
  if (cert && (cert.examName || cert.score || cert.listening || cert.trfNumber)) {
    const exam = cert.examName?.trim();
    const isIelts = !!exam && /ielts/i.test(exam);
    lines.push(isIelts ? "International English Language Testing System" : exam || "English language test");
    if (isIelts) lines.push("Test Report Form");
    const add = (label: string, v?: string) => clean(v) && lines.push(`• ${label} - ${clean(v)}`);
    add("Listening", cert.listening);
    add("Reading", cert.reading);
    add("Writing", cert.writing);
    add("Speaking", cert.speaking);
    add(isIelts ? "Overall Band Score" : "Overall Score", cert.score);
    if (clean(cert.dateTaken)) {
      const d = cert.dateTaken!.includes("-") ? cert.dateTaken!.split("-").reverse().join("/") : cert.dateTaken!;
      lines.push(`• Issue Date - ${d}`);
    }
    add("Test Report Form Number", cert.trfNumber);
  }
  const extra = (exams ?? []).filter((x) => clean(x.examName) || clean(x.overallScore));
  if (extra.length) {
    if (lines.length) lines.push("");
    lines.push(OTHER_EXAMS_HEADING, ...extra.map(formatLanguageExamLine));
  }
  return lines.join("\n");
}
