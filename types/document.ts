/**
 * Document domain types.
 *
 * These interfaces describe the shape of document data as understood by
 * the frontend. They are intentionally minimal and extensible — new fields
 * should be added when the corresponding UI section is implemented.
 *
 * The backend will validate and persist a compatible structure. These types
 * are NOT database schemas — do not add persistence concerns here.
 */

// ---------------------------------------------------------------------------
// Primitive identifiers
// ---------------------------------------------------------------------------

/** Unique identifier for a persisted document. Opaque string (e.g. UUID). */
export type DocumentId = string;

/** Status of a document within its lifecycle. */
export type DocumentStatus = "draft" | "complete" | "archived";

// ---------------------------------------------------------------------------
// Personal details
// ---------------------------------------------------------------------------

/**
 * The personal / contact information block that appears at the top of the
 * first page. All fields are optional so the form can be partially saved.
 */
export interface PhotoCrop {
  /** Normalized pan offset X in percent (-50 to 50). Default 0 (centered). */
  x: number;
  /** Normalized pan offset Y in percent (-50 to 50). Default 0 (centered). */
  y: number;
  /** Zoom scale multiplier (1 to 2.5). Default 1. */
  zoom: number;
}

export interface PersonalDetails {
  /** Full name of the document subject. */
  fullName?: string;
  /** Passport number or national ID reference. */
  passportNumber?: string;
  nationality?: string;
  dateOfBirth?: string; // ISO-8601 date string, e.g. "1998-05-12"
  placeOfBirth?: string;
  gender?: string;
  phone?: string;
  email?: string;
  address?: string;
  /**
   * Relative or absolute URL / data-URI for the profile photograph.
   * Asset upload is handled separately by the Assets domain.
   */
  photoUrl?: string;
  /** Original uncropped photo URL/data-URI preserved for non-destructive repositioning. */
  photoSourceUrl?: string;
  /** Saved non-destructive photo framing (pan & zoom). */
  photoCrop?: PhotoCrop;
  /** Link to student's portfolio, website, or projects. */
  portfolioUrl?: string;
  /** Link to student's LinkedIn profile. */
  linkedinUrl?: string;
  /** Link to student's GitHub profile. */
  githubUrl?: string;
  /** Driving licence categories, e.g. "B", "A, B". */
  drivingLicence?: string;
  // --- Europass extensions (all optional; the single-value fields above stay authoritative
  // for rendering until the multi-value editors land) ---
  firstName?: string;
  lastName?: string;
  cityOfBirth?: string;
  countryOfBirth?: string;
  /** Additional nationalities beyond `nationality`. */
  extraNationalities?: string[];
  additionalEmails?: string[];
  additionalPhones?: string[];
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  websites?: Array<{ label?: string; url: string }>;
  /** Passport/ID number is only exported when the user explicitly opts in. */
  includeIdentityDocumentInExport?: boolean;
}

// ---------------------------------------------------------------------------
// Repeatable section entries
// ---------------------------------------------------------------------------

export interface EducationEntry {
  id: string; // client-generated stable key for list reconciliation
  institution?: string;
  qualification?: string;
  fieldOfStudy?: string;
  startDate?: string; // ISO-8601 date string
  endDate?: string; // ISO-8601 date string, or empty if ongoing
  description?: string;
  address?: string;
  website?: string;
  finalGrade?: string;
  // --- Additional Europass education information (all optional, never auto-invented) ---
  specialisation?: string;
  educationLevel?: string;
  mainSubjects?: string;
  thesisTitle?: string;
  percentage?: string;
  cgpa?: string;
  cgpaScale?: string;
  /** European Qualifications Framework level, entered by the counsellor only. */
  eqfLevel?: string;
  credits?: string;
  creditType?: string; // e.g. "ECTS"
  supportingLink?: string;
  currentlyStudying?: boolean;
  city?: string;
  country?: string;
}

export interface RecommendationEntry {
  id: string;
  recommenderName?: string;
  recommenderTitle?: string;
  organization?: string;
  text?: string;
}

export interface LanguageEntry {
  id: string;
  language?: string;
  /** Self-assessed level, e.g. "Native", "B2", "Intermediate". */
  level?: string;
  listening?: string;
  reading?: string;
  writing?: string;
  spokenProduction?: string;
  spokenInteraction?: string;
}

export interface SkillEntry {
  id: string;
  name?: string;
  /** Optional proficiency descriptor. */
  proficiency?: string;
}

export interface HobbyEntry {
  id: string;
  name?: string;
  /** Optional one-sentence context, e.g. "Creates short films and enjoys visual storytelling." */
  description?: string;
}

// ---------------------------------------------------------------------------
// University-admissions sections
// ---------------------------------------------------------------------------

export interface AcademicInterest {
  id: string;
  /** The subject or field, e.g. "International Relations", "Molecular Biology". */
  name?: string;
}

export interface AcademicProject {
  id: string;
  title?: string;
  description?: string;
  /** e.g. "Lead researcher", "Team member". */
  role?: string;
  /** Year or date range, e.g. "2024" or "Jan 2024". */
  dateYear?: string;
  /** Technologies / skills / learning outcomes. */
  skills?: string;
  /** Optional URL to project, report, or repository. */
  link?: string;
}

export interface Achievement {
  id: string;
  title?: string;
  /** Awarding body or institution. */
  organisation?: string;
  /** Year or date, e.g. "2023". */
  dateYear?: string;
  description?: string;
}

export interface LeadershipActivity {
  id: string;
  /** Role or activity title, e.g. "Debate Club President". */
  activity?: string;
  /** Club, school, or organisation name. */
  organisation?: string;
  /** Duration or date range, e.g. "2022–2024". */
  duration?: string;
  description?: string;
  /** Key responsibility or measurable impact (optional). */
  impact?: string;
}

export interface Certification {
  id: string;
  /** Certificate or course name. */
  name?: string;
  /** Issuing body, e.g. "Coursera", "Google", "edX". */
  provider?: string;
  /** Month/year of completion, e.g. "March 2024". */
  completionDate?: string;
  /** URL to credential or verification link. */
  credentialLink?: string;
  description?: string;
}

export interface VolunteeringEntry {
  id: string;
  organization?: string;
  role?: string;
  startDate?: string;
  endDate?: string;
  description?: string;
}

export interface InternshipEntry {
  id: string;
  role?: string;
  company?: string;
  location?: string;
  startDate?: string;
  endDate?: string;
  description?: string;
  /** Whether to suppress role/company header when continuing split bullets onto the next page */
  hideHeader?: boolean;
}

// ---------------------------------------------------------------------------
// Professional employment (separate from internships)
// ---------------------------------------------------------------------------

/**
 * A professional employment entry (Europass "Work experience").
 *
 * Shares the role/company/location/description field names with InternshipEntry so both
 * sections render through the same card, while the extra Europass fields stay optional.
 * `role` = position held, `company` = employer.
 */
export interface WorkExperienceEntry extends InternshipEntry {
  employmentType?: string; // e.g. "Full-time", "Part-time", "Freelance"
  department?: string;
  sector?: string; // business sector
  city?: string;
  country?: string;
  website?: string;
  currentlyWorking?: boolean;
  /** Free-text responsibilities (bullet lines). `description` remains the rendered body. */
  responsibilities?: string;
  achievements?: string;
  skillsAcquired?: string;
}

/** A language examination result, kept separate from CEFR self-assessment. */
export interface LanguageExam {
  id: string;
  /** "IELTS", "TOEFL", "PTE", or any other examination name. */
  examName?: string;
  language?: string;
  overallScore?: string;
  listening?: string;
  reading?: string;
  writing?: string;
  speaking?: string;
  examDate?: string;
  issuingOrganisation?: string;
  certificateReference?: string;
}

/** Where a field's current value came from. */
export type FieldSource = "crm" | "manual" | "ai";

/**
 * Versioned bookkeeping stored alongside the CV content. Absent on legacy drafts
 * (treated as schemaVersion 1) — never required to render a document.
 */
/** Which CV layout renders the data. Absent = "europass" (every CV saved before this existed). */
export type CvTemplateId = "europass" | "simple";

/** Visual theme of the Simple CV layout. Absent/unknown = "classic". */
export type CvThemeId = "classic" | "modern" | "elegant" | "minimal" | "compact";

export interface DocumentMeta {
  /** CV layout. Presentation only: the content is identical for every template. */
  template?: CvTemplateId;
  /** Simple CV theme (colours, type, heading style). Presentation only. */
  theme?: CvThemeId;
  /**
   * 1 (or absent) = legacy: CRM work history lives in `internships` and the section heading
   * reads "WORK EXPERIENCE / INTERNSHIPS". 2 = `employment` and `internships` are separate.
   */
  schemaVersion?: number;
  /** CRM student id this CV was generated for. Never derived from names. */
  studentId?: string;
  /** Application/programme id this CV targets. */
  applicationId?: string;
  /** Section ids hidden from the CV. Their data is preserved. */
  hiddenSections?: string[];
  /** Dot-path -> source, e.g. "personal.email": "crm". Missing = unknown/manual. */
  fieldSource?: Record<string, FieldSource>;
  /** CRM values captured at generation/refresh time, keyed by dot-path (string values). */
  crmBaseline?: Record<string, string>;
  /** ISO timestamp of the last CRM sync. */
  crmSyncedAt?: string;
}

// ---------------------------------------------------------------------------
export interface CustomSectionEntry {
  id: string;
  title: string;
  content: string;
}

// Singleton section blocks
// ---------------------------------------------------------------------------

export interface EnglishCertificate {
  examName?: string; // e.g. "IELTS", "TOEFL"
  score?: string;
  dateTaken?: string; // ISO-8601 date string
  issuingBody?: string;
  listening?: string; // e.g. "8.5"
  reading?: string;   // e.g. "6.5"
  writing?: string;   // e.g. "7.5"
  speaking?: string;  // e.g. "7.0"
  cefrLevel?: string; // e.g. "C1", "B2"
  trfNumber?: string; // Test Report Form / candidate registration number
}

// ---------------------------------------------------------------------------
// Top-level document data
// ---------------------------------------------------------------------------

/**
 * The complete structured content of one document.
 *
 * This maps to the `data` field of the persisted Document entity.
 * It is intentionally kept flat at the top level so sections can be
 * conditionally included or excluded by the renderer.
 */
export interface DocumentData {
  personal?: PersonalDetails;
  aboutMe?: string;
  education?: EducationEntry[];
  /** Professional employment. Separate from `internships`. */
  employment?: WorkExperienceEntry[];
  internships?: InternshipEntry[];
  recommendations?: RecommendationEntry[];
  motherTongue?: string; // e.g. "Hindi", "Punjabi"
  /** Multiple mother tongues. When present it supersedes the legacy `motherTongue` string. */
  motherTongues?: string[];
  /** Language examinations (IELTS, TOEFL, PTE, other). */
  languageExams?: LanguageExam[];
  /** Versioned bookkeeping (CRM baseline, field sources, hidden sections). */
  meta?: DocumentMeta;
  languages?: LanguageEntry[];
  englishCertificate?: EnglishCertificate;
  skills?: SkillEntry[];
  hobbies?: HobbyEntry[];
  volunteering?: VolunteeringEntry[];
  declaration?: string;
  /** Link to student's portfolio, website, or projects (also accessible via personal.portfolioUrl) */
  portfolioUrl?: string;
  /** Link to student's LinkedIn profile. */
  linkedinUrl?: string;
  /** Link to student's GitHub profile. */
  githubUrl?: string;
  /** Driving licence categories, e.g. "B", "A, B". */
  drivingLicence?: string;
  // University-admissions sections (all optional)
  academicInterests?: AcademicInterest[];
  academicProjects?: AcademicProject[];
  achievements?: Achievement[];
  leadershipActivities?: LeadershipActivity[];
  certifications?: Certification[];
  /** Dynamically created custom sections (e.g. Publications, Projects, etc.) */
  customSections?: CustomSectionEntry[];
  /** User-chosen heading for the skills section (e.g. "Technical Skills"). Defaults to "SKILLS". */
  skillsTitle?: string;
  /** Custom section order chosen by counselor (excluding pinned personalDetails) */
  sectionOrder?: string[];
  /**
   * Section ids the counselor has just created but not filled yet. The
   * interactive canvas shows an empty placeholder for them so they are visible
   * straight away; exports ignore them.
   */
  pendingSections?: string[];
}

export const DEFAULT_MOVABLE_SECTION_ORDER: string[] = [
  "aboutMe",
  "education",
  "internships",
  "academicProjects",
  "certifications",
  "academicInterests",
  "achievements",
  "leadershipActivities",
  "volunteering",
  "languages",
  "englishCertificate",
  "skills",
  "hobbies",
  "recommendations",
  "declaration",
];

/**
 * Every movable section id the editor knows about, including sections added after the
 * original 15. DEFAULT_MOVABLE_SECTION_ORDER is kept as-is so saved orders can still be
 * recognised as "the default"; UIs use this list to make sure newer sections stay reachable.
 */
export const ALL_MOVABLE_SECTION_IDS: string[] = DEFAULT_MOVABLE_SECTION_ORDER.flatMap((id) =>
  id === "internships" ? ["employment", id] : [id]
);

// ---------------------------------------------------------------------------
// Document envelope (for use before persistence layer is wired up)
// ---------------------------------------------------------------------------

/**
 * A complete document record as the frontend understands it.
 * Once the backend exists, this will be derived from the API response shape.
 */
export interface Document {
  id: DocumentId;
  templateId: string;
  templateVersion: string;
  status: DocumentStatus;
  data: DocumentData;
  createdAt: string; // ISO-8601
  updatedAt: string; // ISO-8601
}
