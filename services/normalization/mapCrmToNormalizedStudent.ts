/**
 * services/normalization/mapCrmToNormalizedStudent.ts
 *
 * Core Adapter: converts raw Senior CRM API response (CrmSnapshot)
 * into the Unified NormalizedStudentProfile.
 *
 * Rules:
 * 1. Safe parsing — zero undefined crashes.
 * 2. No data fabrication — missing fields remain undefined / empty.
 * 3. All applied programs are preserved in `applications.all[]`.
 */

import type {
  CrmSnapshot,
  CrmAcademicQualification,
  CrmWorkExperience,
  CrmAppliedProgram,
  CrmDocument,
  CrmTest,
} from "@/types/crmSnapshot";
import type {
  NormalizedStudentProfile,
  NormalizedQualification,
  NormalizedWorkExperience,
  NormalizedAppliedProgram,
  NormalizedEnglishTest,
  NormalizedAchievement,
} from "@/types/normalizedStudent";
import type { CourseCategory } from "@/features/document-generator/guidance/types";
import { looksLikeSubjectsList } from "./mapNormalizedToResume";
import { cleanIntakes } from "./programTiming";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Converts ISO-8601 string to "YYYY-MM-DD" */
export function toDateOnly(iso?: string | null): string {
  if (!iso) return "";
  return iso.split("T")[0] ?? "";
}

/** Joins non-empty string parts with a delimiter */
export function joinParts(parts: (string | undefined | null)[], sep = " "): string {
  return parts
    .map((p) => p?.trim())
    .filter((p): p is string => Boolean(p && p.length > 0))
    .join(sep);
}

/** Standard ISO-2 country code to full name mapping */
const COUNTRY_MAP: Record<string, { country: string; nationality: string }> = {
  IN: { country: "India", nationality: "Indian" },
  BT: { country: "Bhutan", nationality: "Bhutanese" },
  IT: { country: "Italy", nationality: "Italian" },
  GB: { country: "United Kingdom", nationality: "British" },
  UK: { country: "United Kingdom", nationality: "British" },
  US: { country: "United States", nationality: "American" },
  CA: { country: "Canada", nationality: "Canadian" },
  FR: { country: "France", nationality: "French" },
  DE: { country: "Germany", nationality: "German" },
  IE: { country: "Ireland", nationality: "Irish" },
  AU: { country: "Australia", nationality: "Australian" },
  PL: { country: "Poland", nationality: "Polish" },
  GE: { country: "Georgia", nationality: "Georgian" },
  KZ: { country: "Kazakhstan", nationality: "Kazakhstani" },
};

export function resolveCountryAndNationality(raw?: string): { country?: string; nationality?: string } {
  if (!raw) return {};
  const upper = raw.trim().toUpperCase();
  if (COUNTRY_MAP[upper]) {
    return COUNTRY_MAP[upper];
  }
  // If already a full name like "India" or "Italy"
  return { country: raw.trim(), nationality: raw.trim() };
}

/** Finds S3 document URL from documents array by title */
export function findDocumentUrl(docs: CrmDocument[] | undefined, docName: string): string | undefined {
  if (!docs) return undefined;
  const target = docName.toLowerCase();
  const found = docs.find((d) => d.name?.toLowerCase() === target);
  return found?.files?.[0]?.url;
}

/** Derives Degree Level from Course Title */
export function deriveDegreeLevel(courseTitle?: string): string {
  if (!courseTitle) return "Master's";
  if (/\bphd\b|doctorate/i.test(courseTitle)) return "PhD";
  if (/\bbachelor|\bba\b|\bbsc\b|\bb\.tech\b|\blaur(?:ea)? triennale\b/i.test(courseTitle)) {
    return "Bachelor's";
  }
  return "Master's";
}

/** Derives Course Category for admissions guidance */
export function deriveCourseCategory(courseTitle?: string): CourseCategory {
  if (!courseTitle) return "Other";
  if (/business|management|analytics|finance|economics|mba/i.test(courseTitle)) {
    return "Business / Management";
  }
  if (/computer|software|data science|machine learning|artificial intelligence|ai\b/i.test(courseTitle)) {
    return "Computer Science / IT";
  }
  if (/engineering/i.test(courseTitle)) {
    return "Engineering";
  }
  if (/law|legal|llb|llm/i.test(courseTitle)) {
    return "Law";
  }
  if (/humanities|arts|media|design/i.test(courseTitle)) {
    return "Arts / Media / Design";
  }
  if (/political|international relations/i.test(courseTitle)) {
    return "Political Science / International Relations";
  }
  return "Other";
}

// ---------------------------------------------------------------------------
// Section Mappers
// ---------------------------------------------------------------------------

/** Status words the CRM may send where a date or score is expected. */
const ONGOING_TEXT_RE = /^\s*(pursuing|present|ongoing|on[\s-]going|in[\s-]progress|appearing|(currently\s+)?(studying|pursuing))\s*$/i;

function isOngoingValue(value: unknown): boolean {
  if (value === true) return true;
  return typeof value === "string" && (ONGOING_TEXT_RE.test(value) || /^\s*(true|yes)\s*$/i.test(value));
}

function isOngoingText(value: unknown): boolean {
  return typeof value === "string" && ONGOING_TEXT_RE.test(value);
}

function mapQualification(q: CrmAcademicQualification, idx: number): NormalizedQualification {
  const qualTitle = q.qualification?.trim() || q.levelOfStudy?.trim() || `Qualification ${idx + 1}`;
  const currentlyStudying =
    [q.currentlyStudying, q.currentlyPursuing, q.isPursuing, q.pursuing].some(isOngoingValue) ||
    [q.status, q.endDate, q.score, q.duration].some(isOngoingText);
  // A status word is not a date or a grade, so it must not be printed as one
  const endDate = isOngoingText(q.endDate) ? "" : toDateOnly(q.endDate);
  const completionYear = endDate ? endDate.split("-")[0] : undefined;

  const rawQual = q.qualification?.trim();
  // Capture subjects from either CRM field variant, or if qualification looks like a subjects list
  const subjects =
    q.subjects?.trim() ||
    q.subjectsCombination?.trim() ||
    (rawQual && looksLikeSubjectsList(rawQual) ? rawQual : undefined);

  return {
    id: q._id ?? `norm-qual-${idx}`,
    levelOfStudy: q.levelOfStudy?.trim(),
    qualification: qualTitle,
    institution: q.institution?.trim(),
    boardOrUniversity: q.boardOrUniversity?.trim(),
    subjects,
    city: q.cityOfStudy?.trim(),
    state: q.stateOfStudy?.trim(),
    country: resolveCountryAndNationality(q.countryOfStudy).country,
    address: q.address?.trim() || q.institutionAddress?.trim() || q.schoolAddress?.trim(),
    website: q.website?.trim() || q.websiteUrl?.trim() || q.url?.trim(),
    score: isOngoingText(q.score) ? undefined : q.score?.trim(),
    gradingSystem: q.gradingSystem?.trim(),
    startDate: toDateOnly(q.startDate),
    endDate: endDate,
    completionYear,
    ...(currentlyStudying ? { currentlyStudying: true } : {}),
    primaryLanguage: q.primaryLanguage?.trim(),
    backlogs: q.backlogs?.trim(),
  };
}

function mapWorkEntry(w: CrmWorkExperience, idx: number): NormalizedWorkExperience {
  return {
    id: w._id ?? `norm-work-${idx}`,
    position: w.position?.trim(),
    organisation: w.organisation?.trim(),
    location: w.location?.trim(),
    workingFrom: toDateOnly(w.workingFrom),
    workingUpto: toDateOnly(w.workingUpto),
    currentlyWorking: Boolean(w.currentlyWorking),
    jobProfile: w.jobProfile?.trim(),
    modeOfSalary: w.modeOfSalary?.trim(),
  };
}

function toScoreString(val: unknown): string | undefined {
  if (val === undefined || val === null) return undefined;
  const s = String(val).trim();
  return s.length > 0 ? s : undefined;
}

function mapEnglishTest(tests: CrmTest[] | undefined): NormalizedEnglishTest | undefined {
  if (!tests || tests.length === 0) return undefined;
  
  // Find test that matches IELTS / English or has an overallScore or subscores, fallback to first
  const targetTest =
    tests.find((t) => {
      const anyT: CrmTest = t;
      const name = (
        (t as { type?: string }).type ||
        (t as { testName?: string }).testName ||
        (t as { name?: string }).name ||
        anyT.test ||
        ""
      ).toLowerCase();
      return name.includes("ielts") || name.includes("english") || name.includes("toefl") || name.includes("pte");
    }) ||
    tests.find((t) => {
      const anyT: CrmTest = t;
      return Boolean(
        t.overallScore ||
        t.listening ||
        anyT.listeningScore ||
        anyT.overall ||
        anyT.score ||
        anyT.scores ||
        anyT.subscores ||
        anyT.subScores ||
        anyT.components
      );
    }) ||
    tests[0];

  if (!targetTest) return undefined;
  const anyT: CrmTest = targetTest;

  const listening =
    toScoreString(targetTest.listening) ||
    toScoreString(anyT.listeningScore) ||
    toScoreString(targetTest.scores?.listening) ||
    toScoreString(targetTest.subscores?.listening) ||
    toScoreString(anyT.subScores?.listening) ||
    toScoreString(anyT.components?.listening);

  const reading =
    toScoreString(targetTest.reading) ||
    toScoreString(anyT.readingScore) ||
    toScoreString(targetTest.scores?.reading) ||
    toScoreString(targetTest.subscores?.reading) ||
    toScoreString(anyT.subScores?.reading) ||
    toScoreString(anyT.components?.reading);

  const writing =
    toScoreString(targetTest.writing) ||
    toScoreString(anyT.writingScore) ||
    toScoreString(targetTest.scores?.writing) ||
    toScoreString(targetTest.subscores?.writing) ||
    toScoreString(anyT.subScores?.writing) ||
    toScoreString(anyT.components?.writing);

  const speaking =
    toScoreString(targetTest.speaking) ||
    toScoreString(anyT.speakingScore) ||
    toScoreString(targetTest.scores?.speaking) ||
    toScoreString(targetTest.subscores?.speaking) ||
    toScoreString(anyT.subScores?.speaking) ||
    toScoreString(anyT.components?.speaking);

  const trfNumber =
    toScoreString(targetTest.trfNumber) ||
    toScoreString(targetTest.testReportNumber) ||
    toScoreString(targetTest.testReportFormNumber) ||
    toScoreString(anyT.trf) ||
    toScoreString(anyT.trfNo) ||
    toScoreString(anyT.trfNumber) ||
    toScoreString(anyT.testReportFormNo) ||
    toScoreString(anyT.testReportFormNumber) ||
    toScoreString(anyT.test_report_form_number) ||
    toScoreString(anyT.trf_number) ||
    toScoreString(anyT.candidateNumber) ||
    toScoreString(anyT.candidateNo) ||
    toScoreString(anyT.testReportForm) ||
    toScoreString(targetTest.subscores?.trfNumber) ||
    toScoreString(anyT.subScores?.trfNumber);

  const overallScore =
    toScoreString(targetTest.overallScore) ||
    toScoreString(anyT.overall) ||
    toScoreString(anyT.score);

  const subscores =
    listening || reading || writing || speaking
      ? {
          listening,
          reading,
          writing,
          speaking,
        }
      : undefined;

  return {
    type: (targetTest as { type?: string }).type || (targetTest as { testName?: string }).testName || (targetTest as { name?: string }).name || "IELTS",
    overallScore,
    testDate: toDateOnly(
      targetTest.testDate ||
      anyT.dateTaken ||
      anyT.dateOfExam ||
      anyT.examDate ||
      anyT.issueDate ||
      anyT.dateOfIssue
    ),
    subscores,
    trfNumber,
    waiver: targetTest.waiver,
    waiver12thEnglishMark: toScoreString(targetTest.waiver12thEnglishMark),
  };
}

/** A 24-character hex string is a database id, never a display name. */
const OBJECT_ID_RE = /^[0-9a-f]{24}$/i;

/**
 * Display name from a CRM reference. Accepts `{ name }`, `{ title }`, a plain string, or a flat
 * fallback field. A bare database id is rejected so it can never end up in a document.
 */
export function resolveRefName(ref: unknown, ...flatFallbacks: unknown[]): string {
  const candidates: unknown[] = [];
  if (typeof ref === "string") {
    candidates.push(ref);
  } else if (ref && typeof ref === "object") {
    const r = ref as Record<string, unknown>;
    candidates.push(
      r.name,
      r.title,
      r.institutionName, // live CRM: university = { _id, institutionName }
      r.officialName,
      r.universityName,
      r.collegeName,
      r.courseName
    );
  }
  candidates.push(...flatFallbacks);
  for (const c of candidates) {
    if (typeof c !== "string") continue;
    const v = c.trim();
    if (v && !OBJECT_ID_RE.test(v)) return v;
  }
  return "";
}

/**
 * Degree level from the CRM's explicit `level` ("PG", "UG", "Postgraduate", …). Null when the
 * CRM leaves it empty or sends something unrecognised, so the course title is used instead.
 */
export function levelFromCrm(level?: string | null): string | null {
  const v = (level || "").trim().toLowerCase();
  if (!v) return null;
  if (/^(pg|post[\s-]?graduate|master)/.test(v)) return "Master's";
  if (/^(ug|under[\s-]?graduate|bachelor)/.test(v)) return "Bachelor's";
  if (/^(phd|ph\.d|doctor)/.test(v)) return "PhD";
  return null;
}

function mapAppliedProgram(p: CrmAppliedProgram, idx: number): NormalizedAppliedProgram {
  const courseTitle = resolveRefName(p.course, p.courseTitle, p.courseName);
  const countryName = resolveRefName(p.country, p.countryName);
  const uniName = resolveRefName(p.university, p.universityName, p.institutionName);

  return {
    id: p._id ?? `app-prog-${idx}`,
    country: countryName,
    university: uniName,
    course: courseTitle,
    degreeLevel: levelFromCrm(p.level) ?? deriveDegreeLevel(courseTitle),
    courseCategory: deriveCourseCategory(courseTitle),
    referenceNo: p.referenceNo?.trim(),
    createdAt: p.createdAt,
    ...(toPositiveInt(p.durationYear) ? { durationYears: toPositiveInt(p.durationYear) } : {}),
    ...(toPositiveInt(p.durationMonth) ? { durationMonths: toPositiveInt(p.durationMonth) } : {}),
    ...(cleanIntakes(p.intakes).length > 0 ? { intakes: cleanIntakes(p.intakes) } : {}),
  };
}

function toPositiveInt(value: unknown): number | undefined {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
}

// ---------------------------------------------------------------------------
// Academic Achievements Parser
// ---------------------------------------------------------------------------

export function parseSingleAchievementString(
  raw: string,
  index: number,
  category?: string
): NormalizedAchievement {
  let cleaned = raw.replace(/^\s*(?:(?:\d+[\.\)])|[-*•])\s*/, "").trim();

  // Extract date / year if enclosed in parentheses
  let dateYear: string | undefined;
  const dateMatch =
    cleaned.match(
      /\(((?:(?:academic\s+year\s+)?(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+)?(?:19|20)\d{2}(?:[–-]\d{2,4})?)\)/i
    ) || cleaned.match(/\(((?:academic\s+year\s+)?(?:19|20)\d{2}(?:[–-]\d{2,4})?)\)/i);

  if (dateMatch && dateMatch[1]) {
    dateYear = dateMatch[1].replace(/^academic\s+year\s+/i, "").trim();
    cleaned = cleaned.replace(dateMatch[0], "").replace(/\s{2,}/g, " ").trim();
  }

  if (!dateYear) {
    const endYearMatch = cleaned.match(
      /\(((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(?:19|20)\d{2})\)\.?$/i
    );
    if (endYearMatch && endYearMatch[1]) {
      dateYear = endYearMatch[1].trim();
      cleaned = cleaned.replace(endYearMatch[0], "").trim();
    }
  }

  // Check for description split via semicolon or colon separator
  let title = cleaned;
  let description: string | undefined;

  if (cleaned.includes(";")) {
    const parts = cleaned.split(";");
    title = parts[0].trim();
    description = parts.slice(1).join(";").trim();
  } else if (/:\s+/.test(cleaned) && !/^(?:Awards|Certifications|Note):\s+/i.test(cleaned)) {
    const colonIdx = cleaned.indexOf(":");
    const left = cleaned.slice(0, colonIdx).trim();
    const right = cleaned.slice(colonIdx + 1).trim();
    if (left.length >= 15) {
      title = left;
      description = right;
    }
  }

  // Extract organisation from title if pattern " at <School/Org>" exists
  let organisation: string | undefined;
  const atMatch = title.match(
    /\s+at\s+([A-Z][A-Za-z0-9\s.&'-]+(?:School|University|College|Institute|Collaboration|Olympiad|Internship|Organization|Foundation|Forum|League|Club|Championship|Carnival|Stadium|Tournament|GeniusHub|Prabhav)[A-Za-z0-9\s.&'-]*)/
  );
  if (atMatch && atMatch[1]) {
    organisation = atMatch[1].replace(/[.,]+$/, "").trim();
  }

  // If title has commas, check if organisation is present as a segment
  if (!organisation && title.includes(",")) {
    const commaParts = title.split(",").map((p) => p.trim());
    for (const part of commaParts) {
      if (
        /\b(School|University|College|Institute|Collaboration|Club|Stadium|GeniusHub|Project Prabhav|Byju's)\b/i.test(
          part
        )
      ) {
        organisation = part.replace(/[.,]+$/, "").trim();
        break;
      }
    }
  }

  title = title.replace(/[.,;]+$/, "").trim();
  if (description) {
    description = description.replace(/[;]+$/, "").trim();
  }

  return {
    id: `ach-${index + 1}`,
    title: title || raw.trim(),
    organisation,
    dateYear,
    description: description || undefined,
    category,
  };
}

export function parseMultilineAchievementsText(text: string): NormalizedAchievement[] {
  const lines = text.split(/\r?\n/);
  const rawItems: { text: string; category?: string }[] = [];
  let currentCategory: string | undefined;
  let currentItemText = "";

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (currentItemText) {
        rawItems.push({ text: currentItemText, category: currentCategory });
        currentItemText = "";
      }
      continue;
    }

    const isCategory =
      trimmed.endsWith(":") &&
      !/^\d+[\.\)]/.test(trimmed) &&
      !/^Awards:/i.test(trimmed) &&
      !/^Certifications:/i.test(trimmed) &&
      !/^Role/i.test(trimmed);

    if (isCategory) {
      if (currentItemText) {
        rawItems.push({ text: currentItemText, category: currentCategory });
        currentItemText = "";
      }
      currentCategory = trimmed.replace(/:\s*$/, "").trim();
      continue;
    }

    const isListItem = /^(?:\d+[\.\)]|[-*•])\s+/.test(trimmed);

    if (isListItem) {
      if (currentItemText) {
        rawItems.push({ text: currentItemText, category: currentCategory });
      }
      currentItemText = trimmed;
    } else {
      if (currentItemText) {
        currentItemText += " " + trimmed;
      } else {
        currentItemText = trimmed;
      }
    }
  }

  if (currentItemText) {
    rawItems.push({ text: currentItemText, category: currentCategory });
  }

  return rawItems
    .map((item, idx) => parseSingleAchievementString(item.text, idx, item.category))
    .filter((a) => Boolean(a.title || a.description));
}

export function parseCrmAchievements(raw: unknown): NormalizedAchievement[] {
  if (!raw) return [];

  if (Array.isArray(raw)) {
    return raw
      .map((item, index): NormalizedAchievement | null => {
        if (!item) return null;
        if (typeof item === "string") {
          return parseSingleAchievementString(item, index);
        }
        if (typeof item === "object") {
          const obj = item as Record<string, unknown>;
          return {
            id: typeof obj.id === "string" ? obj.id : `ach-${index + 1}`,
            title:
              typeof obj.title === "string"
                ? obj.title.trim()
                : typeof obj.name === "string"
                ? obj.name.trim()
                : undefined,
            organisation:
              typeof obj.organisation === "string"
                ? obj.organisation.trim()
                : typeof obj.institution === "string"
                ? obj.institution.trim()
                : undefined,
            dateYear:
              typeof obj.dateYear === "string"
                ? obj.dateYear.trim()
                : typeof obj.year === "string"
                ? obj.year.trim()
                : undefined,
            description:
              typeof obj.description === "string"
                ? obj.description.trim()
                : typeof obj.details === "string"
                ? obj.details.trim()
                : undefined,
            category: typeof obj.category === "string" ? obj.category.trim() : undefined,
          };
        }
        return null;
      })
      .filter((a): a is NormalizedAchievement => Boolean(a && (a.title || a.description)));
  }

  if (typeof raw !== "string") return [];
  const text = raw.trim();
  if (!text) return [];

  return parseMultilineAchievementsText(text);
}

// ---------------------------------------------------------------------------
// Main Adapter: CrmSnapshot → NormalizedStudentProfile
// ---------------------------------------------------------------------------

export interface MapCrmOptions {
  source?: "senior-crm-api" | "cached-snapshot" | "static-mock";
  activeProgramId?: string;
}

export function mapCrmToNormalizedStudent(
  snapshot: CrmSnapshot,
  options: MapCrmOptions = {}
): NormalizedStudentProfile {
  const s = snapshot.student ?? {};
  const pd = s.personalDetails ?? {};
  const nat = s.nationality ?? {};
  const passport = s.passportInfo ?? {};
  const mailing = s.mailingAddress ?? {};
  const permanent = s.permanentAddress ?? {};
  const effectiveAddr = mailing.address1 ? mailing : permanent;

  // 1. Personal Names
  const firstName = pd.firstName?.trim() || "";
  const middleName = pd.middleName?.trim() || undefined;
  const rawLastName = pd.lastName?.trim() || "";
  const lastName =
    rawLastName === "-" ||
    rawLastName === "--" ||
    rawLastName.toUpperCase() === "NA" ||
    rawLastName.toUpperCase() === "N/A"
      ? undefined
      : rawLastName.replace(/[\s\-_]+$/, "").trim();
  const cleanFirstName = firstName.replace(/[\s\-_]+$/, "").trim();
  const rawFullName = joinParts([cleanFirstName, middleName, lastName]) || "Student";
  const nameTokens = rawFullName.replace(/[\s\-_]+$/, "").trim().split(/\s+/);
  const dedupedTokens = nameTokens.filter((token, idx, arr) => idx === 0 || token.toLowerCase() !== arr[idx - 1].toLowerCase());
  const fullName = dedupedTokens.join(" ") || "Student";

  // 2. Personal Nationality & Countries
  const natInfo = resolveCountryAndNationality(nat.nationality);
  const passportCountryInfo = resolveCountryAndNationality(passport.countryOfBirth);
  const addressCountryInfo = resolveCountryAndNationality(effectiveAddr.country);

  // 3. Residential Address
  const fullAddress = joinParts(
    [
      effectiveAddr.address1,
      effectiveAddr.address2,
      effectiveAddr.city,
      effectiveAddr.state,
      addressCountryInfo.country || effectiveAddr.country,
      effectiveAddr.pincode,
    ],
    ", "
  );

  // 4. Place of birth
  const placeOfBirth = joinParts(
    [passport.cityOfBirth, passportCountryInfo.country || passport.countryOfBirth],
    ", "
  );

  // 5. Photo URL
  const photoUrl =
    findDocumentUrl(s.documents, "Passport Size Photo") ??
    findDocumentUrl(snapshot.documents, "Passport Size Photo") ??
    findDocumentUrl(s.documents, "passport size photo") ??
    findDocumentUrl(snapshot.documents, "passport size photo") ??
    undefined;

  // 6. Academics
  const qualifications = (s.academicQualifications ?? []).map((q, i) => mapQualification(q, i));
  const latestQual = qualifications[0];
  const latest = latestQual
    ? {
        qualification: latestQual.qualification || "",
        institution: latestQual.institution || "",
        board: latestQual.boardOrUniversity || "",
        completionYear: latestQual.completionYear || "",
        score: latestQual.score,
        subjects: undefined,
      }
    : undefined;

  // 6b. Academic Achievements
  const anyMasterInfo: Record<string, unknown> = s.masterInfo ?? {};
  const anyRawSubmission = (anyMasterInfo.rawSubmission ?? {}) as Record<string, unknown>;
  const anyRawAcademicDetails = (anyRawSubmission.academicDetails ?? {}) as Record<string, unknown>;

  const rawAchievements =
    anyMasterInfo.academicAchievements ||
    anyRawAcademicDetails.academicAchievements ||
    s.academicAchievements ||
    s.achievements ||
    snapshot.academicAchievements;

  const achievements = parseCrmAchievements(rawAchievements);

  // 7. Work experience
  const workExperience = (s.workExperience ?? []).map((w, i) => mapWorkEntry(w, i));

  // 8. Standardized tests
  const anyS = s;
  const anySnap = snapshot;
  const rawTests: CrmTest[] | undefined =
    (s.tests && s.tests.length > 0)
      ? s.tests
      : (snapshot.tests && snapshot.tests.length > 0)
      ? snapshot.tests
      : (Array.isArray(anyS.testScores) && anyS.testScores.length > 0)
      ? anyS.testScores
      : (Array.isArray(anySnap.testScores) && anySnap.testScores.length > 0)
      ? anySnap.testScores
      : s.tests ?? snapshot.tests;

  const englishTest = mapEnglishTest(rawTests);
  // Every other language test in the CRM (the chosen one is kept as `english`).
  const isLanguageTestName = (t: CrmTest): boolean => {
    const name = ((t as { type?: string }).type || (t as { testName?: string }).testName || (t as { name?: string }).name || t.test || "").toLowerCase();
    return /ielts|toefl|pte|duolingo|english|cambridge|oet|celpip/.test(name);
  };
  const otherLanguageTests = (rawTests ?? [])
    .filter(isLanguageTestName)
    .map((t) => mapEnglishTest([t]))
    .filter((t): t is NormalizedEnglishTest => Boolean(t && (t.overallScore || t.subscores || t.trfNumber)))
    .filter((t) => !(englishTest && t.type === englishTest.type && t.overallScore === englishTest.overallScore && t.testDate === englishTest.testDate));

  // 9. Programs: applied first, then shortlisted. A shortlisted entry that is also applied
  // (same id, or same university + course) is listed once, as applied.
  const appliedPrograms = (snapshot.appliedPrograms ?? []).map((p, i) => ({
    ...mapAppliedProgram(p, i),
    status: "applied" as const,
  }));
  const programKey = (p: { university: string; course: string }) =>
    `${p.university.trim().toLowerCase()}||${p.course.trim().toLowerCase()}`;
  const seenIds = new Set(appliedPrograms.map((p) => p.id));
  const seenKeys = new Set(appliedPrograms.map(programKey));
  const shortlistedPrograms = (snapshot.shortlistedPrograms ?? [])
    .map((p, i) => ({
      ...mapAppliedProgram(p, i),
      id: p._id ?? `short-prog-${i}`,
      status: "shortlisted" as const,
    }))
    .filter((p) => {
      if (seenIds.has(p.id) || seenKeys.has(programKey(p))) return false;
      seenIds.add(p.id);
      seenKeys.add(programKey(p));
      return true;
    });
  const allPrograms = [...appliedPrograms, ...shortlistedPrograms];

  // Active program selection:
  // options.activeProgramId if passed, else the first applied program (with a country),
  // else the first shortlisted program.
  let activeProgram = options.activeProgramId
    ? allPrograms.find((p) => p.id === options.activeProgramId)
    : undefined;

  if (!activeProgram) {
    activeProgram =
      appliedPrograms.find((p) => Boolean(p.country && p.country.length > 0)) ??
      appliedPrograms[0] ??
      shortlistedPrograms.find((p) => Boolean(p.country && p.country.length > 0)) ??
      shortlistedPrograms[0];
  }

  // 10. Family & Parents
  const parents = s.parents;
  const fatherName = parents?.father?.name?.trim();
  const motherName = parents?.mother?.name?.trim();
  const family =
    fatherName || motherName
      ? {
          father: fatherName
            ? {
                name: fatherName,
                phone: parents?.father?.phone?.trim() || undefined,
                email: parents?.father?.email?.trim() || undefined,
              }
            : undefined,
          mother: motherName
            ? {
                name: motherName,
                phone: parents?.mother?.phone?.trim() || undefined,
                email: parents?.mother?.email?.trim() || undefined,
              }
            : undefined,
        }
      : undefined;

  // 11. Finance & Loan
  const loanOverview = s.loan?.overview as Record<string, unknown> | undefined;
  const bankName = typeof loanOverview?.bankName === "string" ? loanOverview.bankName.trim() : undefined;
  const loanStatus = typeof loanOverview?.status === "string" ? loanOverview.status.trim() : undefined;
  const loanAmountSanctioned =
    typeof loanOverview?.amountSanctioned === "string" ? loanOverview.amountSanctioned.trim() : undefined;

  const finance = bankName
    ? {
        bankName,
        loanStatus,
        loanAmountSanctioned: loanAmountSanctioned || undefined,
      }
    : undefined;

  // Assemble Normalized Profile
  return {
    meta: {
      studentId: s._id || "",
      source: options.source ?? "senior-crm-api",
      fetchedAt: new Date().toISOString(),
      rawSnapshot: snapshot,
    },
    personal: {
      fullName,
      firstName,
      middleName,
      lastName: lastName || "",
      dateOfBirth: toDateOnly(pd.dob) || undefined,
      gender: pd.gender?.trim() || undefined,
      email: pd.email?.trim() || pd.personalEmail?.trim() || undefined,
      phone: pd.mobile?.trim() || undefined,
      address: fullAddress || undefined,
      city: effectiveAddr.city?.trim() || undefined,
      state: effectiveAddr.state?.trim() || undefined,
      country: addressCountryInfo.country || effectiveAddr.country?.trim() || undefined,
      pincode: effectiveAddr.pincode?.trim() || undefined,
      nationality: natInfo.nationality || nat.nationality?.trim() || undefined,
      passportNumber: passport.passportNumber?.trim() || undefined,
      passportIssueDate: toDateOnly(passport.issueDate) || undefined,
      passportExpiryDate: toDateOnly(passport.expiryDate) || undefined,
      placeOfBirth: placeOfBirth || undefined,
      cityOfBirth: passport.cityOfBirth?.trim() || undefined,
      countryOfBirth: passportCountryInfo.country || passport.countryOfBirth?.trim() || undefined,
      addressLine1: effectiveAddr.address1?.trim() || undefined,
      addressLine2: effectiveAddr.address2?.trim() || undefined,
      extraNationalities:
        nat.extraCitizenships && nat.extraCitizenships.length > 0
          ? nat.extraCitizenships
              .map((c) => resolveCountryAndNationality(c).nationality || c.trim())
              .filter((c) => Boolean(c) && c !== (natInfo.nationality || nat.nationality?.trim()))
          : undefined,
      alternateEmail: pd.alternateEmail?.trim() || undefined,
      photoUrl,
      portfolioUrl:
        s.portfolioUrl?.trim() ||
        s.portfolio?.trim() ||
        s.website?.trim() ||
        pd.portfolioUrl?.trim() ||
        pd.website?.trim() ||
        undefined,
    },
    academics: {
      qualifications,
      latest,
      achievements: achievements.length > 0 ? achievements : undefined,
    },
    workExperience,
    tests: {
      english: englishTest,
      otherLanguageTests: otherLanguageTests.length > 0 ? otherLanguageTests : undefined,
    },
    applications: {
      all: allPrograms,
      activeProgramId: activeProgram?.id,
      activeProgram,
    },
    family,
    finance,
    visaLogistics: snapshot.visaLogistics || snapshot.student?.visaLogistics || undefined,
  };
}
