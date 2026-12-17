/**
 * services/ai/prompts/fillMasterPrompt.ts
 *
 * Fills the master prompt from CanonicalDocumentData.
 *
 *  - Every {{placeholder}} is replaced; an empty or unknown one becomes NOT_PROVIDED.
 *  - No raw {{ }} text is ever left in the prompt.
 *  - Data the document type must never use (passport, date of birth, parent contacts, finance in
 *    a university SOP, and so on) is not sent to the model at all. The prompt rules forbid it as
 *    well, but leaving it out is the safer layer.
 */

import { DOCUMENT_TYPES } from "../config/documentTypes";
import type {
  CanonicalAcademicRecord,
  CanonicalDocumentData,
} from "../documents/canonicalDocument";
import { isBachelorRecord } from "@/services/normalization/selectRelevantQualification";
import { buildProfileGuidance } from "./masterProfileGuidance";
import { is10thLevel, is12thLevel } from "@/services/normalization/mapNormalizedToResume";
import {
  COUNSELLOR_NOTES_MARKER,
  MASTER_PLACEHOLDERS,
  MASTER_PROMPT_TEMPLATE,
  NOT_PROVIDED,
} from "./masterPrompt";

export type MasterPlaceholderValues = Record<string, string>;

type RecordLevel = "X" | "XI" | "XII" | "UG" | "PG" | "OTHER";

function classifyRecord(r: CanonicalAcademicRecord): RecordLevel {
  const level = r.levelOfStudy;
  const text = `${r.levelOfStudy} ${r.qualification}`;
  if (/\b(11th|xi|eleventh|grade\s*11|class\s*11)\b/i.test(level)) return "XI";
  if (is12thLevel(level) || is12thLevel(r.qualification)) return "XII";
  if (is10thLevel(level)) return "X";
  if (/\b(ph\.?d|doctorate|master|postgraduate|m\.?tech|m\.?sc|m\.?com|mba|mca|llm)\b/i.test(text)) {
    return "PG";
  }
  if (isBachelorRecord({ id: "", levelOfStudy: r.levelOfStudy, qualification: r.qualification })) {
    return "UG";
  }
  return "OTHER";
}

/** Latest record of a level (by year), or undefined. */
function latest(records: CanonicalAcademicRecord[], level: RecordLevel) {
  return records
    .filter((r) => classifyRecord(r) === level)
    .sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0))[0];
}

function clean(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).replace(/\s+/g, " ").trim();
}

function formatJobs(data: CanonicalDocumentData): string {
  const lines = data.workExperience
    .filter((w) => clean(w.organisation) || clean(w.position))
    .map((w) => {
      const dates = [clean(w.startDate), clean(w.endDate)].filter(Boolean).join(" to ");
      return [
        clean(w.organisation),
        clean(w.position),
        dates,
        clean(w.description),
      ]
        .filter(Boolean)
        .join(", ");
    });
  return lines.join("\n");
}

function highestEducation(records: CanonicalAcademicRecord[], data: CanonicalDocumentData): string {
  const pg = latest(records, "PG");
  const ug = latest(records, "UG");
  const best = pg || ug || latest(records, "XII");
  if (best) {
    return [best.qualification, best.fieldOfStudy, best.institution]
      .filter(Boolean)
      .join(", ");
  }
  return clean(data.education.qualification);
}

/**
 * Builds the raw placeholder values (before NOT_PROVIDED substitution). Empty string means
 * "not provided".
 */
export function buildMasterPromptValues(data: CanonicalDocumentData): MasterPlaceholderValues {
  const extras = data.masterExtras ?? {};
  const type = data.documentType;
  const isVisaSop = type === DOCUMENT_TYPES.VISA_SOP;
  const isCover = type === DOCUMENT_TYPES.COVER_LETTER;
  // A visa cover letter may carry one line on funding; an admission cover letter may not.
  const allowFinance = isVisaSop || (isCover && extras.audience === "visa");
  const records = data.academicHistory ?? [];

  const x = latest(records, "X");
  const xi = latest(records, "XI");
  const xii = latest(records, "XII");
  const ug = latest(records, "UG");
  const pg = latest(records, "PG");

  const nameParts = clean(data.applicant.name).split(" ");
  const firstName = clean(data.applicant.firstName) || nameParts[0] || "";
  const lastName =
    clean(data.applicant.lastName) || (nameParts.length > 1 ? nameParts.slice(1).join(" ") : "");

  // A test block with no score (an empty IELTS form, for example) counts as no test.
  const language = data.languageTests.find((t) => clean(t.overall));
  const comps = (language?.components ?? {}) as Record<string, string>;

  const v: MasterPlaceholderValues = {
    // Control
    doc_type: type,
    intended_country: extras.intended_country || data.university.country,
    target_university: data.university.officialName,
    university_address: isCover ? extras.university_address : "",
    target_program: data.course.officialName,
    word_limit: extras.word_limit,
    letter_date: isCover ? extras.letter_date : "",

    // Personal. Passport and date of birth are never sent.
    first_name: firstName,
    last_name: lastName,
    nationality: data.applicant.nationality,
    birth_city: extras.birth_city,
    birth_country: extras.birth_country,
    current_city: data.applicant.city,
    current_country: data.applicant.country,
    student_address: isCover ? extras.student_address || data.applicant.address || "" : "",
    marital_status: isVisaSop ? extras.marital_status : "",
    travel_history: isVisaSop ? extras.travel_history : "",
    phone: isCover ? data.applicant.phone || "" : "",
    email: isCover ? data.applicant.email || "" : "",

    // Academics
    highest_education: highestEducation(records, data),
    x_board: x?.boardOrUniversity ?? "",
    x_school: x?.institution ?? "",
    x_score: x?.score ?? "",
    x_year: x?.year ?? "",
    xi_board: xi?.boardOrUniversity ?? "",
    xi_school: xi?.institution ?? "",
    xi_stream: xi?.subjects ?? "",
    xi_score: xi?.score ?? "",
    xi_year: xi?.year ?? "",
    xii_board: xii?.boardOrUniversity ?? "",
    xii_school: xii?.institution ?? "",
    xii_stream: xii?.subjects || xii?.fieldOfStudy || "",
    xii_score: xii?.score ?? "",
    xii_year: xii?.year ?? "",
    ug_degree: ug?.qualification ?? "",
    ug_major: ug?.fieldOfStudy ?? "",
    ug_college: ug?.institution ?? "",
    ug_university: ug?.boardOrUniversity ?? "",
    ug_score: ug?.score ?? "",
    ug_years: ug?.years || ug?.year || "",
    ug_backlogs: ug?.backlogs ?? "",
    pg_degree: pg?.qualification ?? "",
    pg_major: pg?.fieldOfStudy ?? "",
    pg_university: pg?.boardOrUniversity || pg?.institution || "",
    pg_score: pg?.score ?? "",
    pg_years: pg?.years || pg?.year || "",
    pg_thesis: extras.pg_thesis,
    achievements: data.achievements.join("; "),
    extracurriculars: extras.extracurriculars,

    // Language test. Scores are shown for a visa SOP only; the rules cover the rest.
    lang_test_taken: language ? "Yes" : "",
    lang_test_type: language?.name ?? "",
    lang_test_date: language?.dateTaken ?? "",
    lang_overall: language?.overall ?? "",
    lang_listening: comps.listening ?? "",
    lang_reading: comps.reading ?? "",
    lang_writing: comps.writing ?? "",
    lang_speaking: comps.speaking ?? "",

    // Work
    jobs: formatJobs(data),
    internships: extras.internships,

    // Family and finance. Only for a visa document, and only as context.
    family_members: isVisaSop ? extras.family_members : "",
    father_employment: isVisaSop ? data.family.father?.occupation ?? "" : "",
    father_fin_doc: isVisaSop ? extras.father_fin_doc : "",
    mother_employment: isVisaSop ? data.family.mother?.occupation ?? "" : "",
    mother_fin_doc: isVisaSop ? extras.mother_fin_doc : "",
    family_income: isVisaSop ? extras.family_income || data.financials.sponsor?.annualIncome || "" : "",
    has_sponsor: isVisaSop ? extras.has_sponsor || data.financials.sponsor?.name || "" : "",
    sibling_abroad: isVisaSop ? extras.sibling_abroad : "",
    needs_loan: allowFinance
      ? extras.needs_loan || (data.financials.educationLoan?.amount ? "Yes" : "")
      : "",
    loan_amount: allowFinance ? extras.loan_amount || data.financials.educationLoan?.amount || "" : "",
    loan_provider: allowFinance ? extras.loan_provider || data.financials.educationLoan?.bank || "" : "",
    coapplicant_employment: allowFinance ? extras.coapplicant_employment : "",
    gic_amount: allowFinance ? extras.gic_amount : "",
    savings: allowFinance ? extras.savings || data.financials.bankFunds?.balance || "" : "",
    other_funds: allowFinance ? extras.other_funds : "",

    // Study plan and motivation
    profile_guidance: buildProfileGuidance(data),
    degree_level: extras.degree_level || data.course.level,
    intended_universities: extras.intended_universities || data.university.officialName,
    intended_programs: extras.intended_programs || data.course.officialName,
    why_field: extras.why_field || data.motivation.academicInterests.join("; "),
    why_program: extras.why_program || data.motivation.courseReasons.join("; "),
    professor_or_module: extras.professor_or_module,
    projects_certs:
      extras.projects_certs ||
      data.projects
        .map((p) => [p.title, p.technologies, p.description].map(clean).filter(Boolean).join(", "))
        .filter(Boolean)
        .join("\n"),
    challenges: extras.challenges,
    career_goals:
      extras.career_goals ||
      [data.career.shortTermPlan, data.career.longTermPlan].map(clean).filter(Boolean).join("; "),
    why_country: extras.why_country || data.motivation.countryReasons.join("; "),
    gap_explanation: isCover ? "" : extras.gap_explanation,
    home_ties: isVisaSop ? extras.home_ties || data.family.homeTies?.join("; ") || "" : "",
  };

  return v;
}

/**
 * Replaces every {{placeholder}} in the template. Empty, unknown or whitespace-only values
 * become NOT_PROVIDED, so no raw {{ }} text can reach the model.
 */
export function fillMasterPrompt(
  values: MasterPlaceholderValues,
  template: string = MASTER_PROMPT_TEMPLATE
): string {
  return template.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_m, key: string) => {
    // Multi line values (jobs, projects) keep one entry per line; every line is trimmed.
    const value = String(values[key.toLowerCase()] ?? "")
      .split("\n")
      .map((l) => clean(l))
      .filter(Boolean)
      .join("\n");
    return value || NOT_PROVIDED;
  });
}

export function buildMasterPrompt(data: CanonicalDocumentData): string {
  return fillMasterPrompt(buildMasterPromptValues(data));
}

/** Placeholders in the template that this module never fills (should always be empty). */
export function findUnmappedPlaceholders(): string[] {
  const probe = buildMasterPromptValues({
    documentType: DOCUMENT_TYPES.VISA_SOP,
    applicant: { name: "A B", nationality: "", city: "", country: "", passportNumber: "" },
    education: { qualification: "", institution: "", boardOrUniversity: "", year: "", subjects: [] },
    languageTests: [],
    otherTests: [],
    family: {},
    university: { name: "", officialName: "", country: "", city: "" },
    course: { officialName: "", level: "", duration: "", subjectsOrAreas: [] },
    motivation: { academicInterests: [], courseReasons: [], universityReasons: [], countryReasons: [] },
    career: {},
    financials: {},
    projects: [],
    workExperience: [],
    achievements: [],
    additionalFacts: [],
  });
  return MASTER_PLACEHOLDERS.filter((p) => !(p in probe));
}

export interface SplitMasterOutput {
  document: string;
  counsellorNotes: string[];
}

/**
 * Splits the model output at the "Counsellor notes" line. Part 1 is the document; Part 2 is shown
 * only inside the CRM and is never exported.
 */
export function splitCounsellorNotes(text: string): SplitMasterOutput {
  const re = new RegExp(`^[\\s*#_>\\-]*${COUNSELLOR_NOTES_MARKER}\\s*:?[\\s*_]*$`, "im");
  const match = re.exec(text);
  if (!match) return { document: text.trim(), counsellorNotes: [] };

  const document = text.slice(0, match.index).replace(/^\s*Part 1:?\s*/i, "").trim();
  const notes = text
    .slice(match.index + match[0].length)
    .split("\n")
    .map((l) => l.replace(/^[\s*\-•\d.)]+/, "").trim())
    .filter(Boolean)
    .slice(0, 5);
  return { document, counsellorNotes: notes };
}
