/**
 * types/crmSnapshot.ts
 *
 * TypeScript interfaces that exactly match the shape of the CRM student
 * data-snapshot API response.
 *
 * Endpoint: GET /api/students/{studentId}/data-snapshot?key={apiKey}
 *
 * These types are used ONLY in the backend adapter layer
 * (app/api/mock-student-webhook/route.ts and utils/mapCrmSnapshot.ts).
 * They are NEVER used in the frontend or PDF template.
 */

// ---------------------------------------------------------------------------
// Sub-objects inside student
// ---------------------------------------------------------------------------

export interface CrmPersonalDetails {
  firstName?: string;
  middleName?: string;
  lastName?: string;
  email?: string;
  personalEmail?: string;
  alternateEmail?: string;
  mobile?: string;
  dob?: string;           // ISO-8601, e.g. "2018-05-24T00:00:00.000Z"
  gender?: string;
  maritalStatus?: string;
  portfolioUrl?: string;
  website?: string;
}

export interface CrmNationality {
  nationality?: string;
  citizenship?: string;
  dualCitizenship?: boolean;
  extraCitizenships?: string[];
  livingInOtherCountry?: boolean;
  livingCountry?: string;
}

export interface CrmPassportInfo {
  passportNumber?: string;
  issueDate?: string | null;
  expiryDate?: string | null;
  issueCountry?: string;
  cityOfBirth?: string;
  countryOfBirth?: string;
}

export interface CrmAddress {
  address1?: string;
  address2?: string;
  country?: string;
  state?: string;
  city?: string;
  pincode?: string;
}

export interface CrmAcademicQualification {
  _id?: string;
  levelOfStudy?: string;      // e.g. "10th", "12th", "Undergraduate", "Postgraduate"
  countryOfStudy?: string;
  stateOfStudy?: string;
  boardOrUniversity?: string;
  qualification?: string;     // e.g. "B.Com", "B.Tech"
  fieldOfStudy?: string;      // e.g. "Computer Science"
  stream?: string;            // e.g. "Science", "Commerce"
  branch?: string;            // e.g. "Computer Science & Engineering"
  specialization?: string;    // e.g. "Artificial Intelligence"
  major?: string;             // e.g. "Computer Science"
  discipline?: string;
  course?: string;
  institution?: string;
  cityOfStudy?: string;
  gradingSystem?: string;
  score?: string;
  primaryLanguage?: string;
  backlogs?: string;
  startDate?: string;         // ISO-8601
  endDate?: string;           // ISO-8601
  duration?: string;
  /** "Still studying" markers. Not confirmed in the live CRM schema, so all are accepted. */
  currentlyStudying?: boolean | string;
  currentlyPursuing?: boolean | string;
  isPursuing?: boolean | string;
  pursuing?: boolean | string;
  status?: string;
  /** Subjects studied — populated by some CRM versions for 10th / 12th entries */
  subjects?: string;
  /** Alternative key used by other CRM versions for the same subjects list */
  subjectsCombination?: string;
  website?: string;
  websiteUrl?: string;
  url?: string;
  address?: string;
  institutionAddress?: string;
  schoolAddress?: string;
}

export interface CrmWorkExperience {
  _id?: string;
  /** Job title / role. CRM field: "position" */
  position?: string;
  /** Company / employer. CRM field: "organisation" */
  organisation?: string;
  location?: string;
  /** Start date. CRM field: "workingFrom" */
  workingFrom?: string;       // ISO-8601
  /** End date. CRM field: "workingUpto" */
  workingUpto?: string;       // ISO-8601
  currentlyWorking?: boolean;
  /** Job description. CRM field: "jobProfile" */
  jobProfile?: string;
  modeOfSalary?: string;
}

export interface CrmDocumentFile {
  url?: string;
  fileUrl?: string;
  status?: string;
  approvalStatus?: string;
}

export interface CrmDocument {
  name?: string;
  category?: string;
  files?: CrmDocumentFile[];
  uploadedOn?: string;
  approvalStatus?: string;
  required?: boolean;
}

/** A CRM reference that is normally `{ _id, name }` but some records send plain text instead. */
export type CrmNamedRef<K extends string> = ({ _id?: string } & { [P in K]?: string } & {
  name?: string;
  title?: string;
  /** The live CRM sends universities as `{ _id, institutionName }`. */
  institutionName?: string;
}) | string;

export interface CrmAppliedProgram {
  _id?: string;
  course?: CrmNamedRef<"title">;
  university?: CrmNamedRef<"name">;
  country?: CrmNamedRef<"name">;
  /** Flat alternatives some CRM versions send next to (or instead of) the nested objects. */
  courseTitle?: string;
  courseName?: string;
  universityName?: string;
  institutionName?: string;
  countryName?: string;
  /** Explicit degree level from the CRM: "PG" (Master's), "UG" (Bachelor's), … */
  level?: string;
  durationYear?: number | string | null;
  durationMonth?: number | string | null;
  intakes?: string[];
  referenceNo?: string;
  createdAt?: string;
}

export interface CrmTest {
  _id?: string;
  testName?: string;
  name?: string;
  type?: string;
  /** Overall band/score. CRM field: "overallScore" */
  overallScore?: string | number;
  overall?: string | number;
  score?: string | number;
  /** Date the test was taken. CRM field: "testDate" */
  testDate?: string;          // ISO-8601
  dateTaken?: string;
  dateOfExam?: string;
  examDate?: string;
  issueDate?: string;
  dateOfIssue?: string;
  /** Alternative test-name key used by some CRM versions */
  test?: string;
  listening?: string | number;
  reading?: string | number;
  writing?: string | number;
  speaking?: string | number;
  listeningScore?: string | number;
  readingScore?: string | number;
  writingScore?: string | number;
  speakingScore?: string | number;
  subscores?: {
    listening?: string | number;
    reading?: string | number;
    writing?: string | number;
    speaking?: string | number;
    trfNumber?: string | number;
  };
  subScores?: {
    listening?: string | number;
    reading?: string | number;
    writing?: string | number;
    speaking?: string | number;
    trfNumber?: string | number;
  };
  components?: {
    listening?: string | number;
    reading?: string | number;
    writing?: string | number;
    speaking?: string | number;
  };
  scores?: {
    listening?: string | number;
    reading?: string | number;
    writing?: string | number;
    speaking?: string | number;
  };
  trfNumber?: string;
  testReportNumber?: string;
  testReportFormNumber?: string;
  trf?: string;
  trfNo?: string;
  testReportFormNo?: string;
  test_report_form_number?: string;
  trf_number?: string;
  candidateNumber?: string;
  candidateNo?: string;
  testReportForm?: string;
  yetToReceive?: boolean;
  yetToReceiveDate?: string;
  waiver?: boolean;
  waiver12thEnglishMarkCheck?: boolean;
  waiver12thEnglishMark?: string | number;
}

/** Visa logistics (accommodation / insurance / travel) — present on some CRM records */
export type CrmVisaLogistics = {
  accommodation?: {
    name?: string;
    type?: string;
    address?: string;
    city?: string;
    country?: string;
    fromDate?: string;
    toDate?: string;
    bookingReference?: string;
  };
  insurance?: {
    provider?: string;
    type?: string;
    policyNumber?: string;
    coverageAmount?: string;
    fromDate?: string;
    toDate?: string;
  };
  travel?: {
    airline?: string;
    flightNumber?: string;
    origin?: string;
    destination?: string;
    transit?: string;
    travelDate?: string;
    pnr?: string;
    returnDate?: string;
  };
  consulate?: {
    name?: string;
    city?: string;
    address?: string;
  };
};

/** Family details used for visa cover letters — present on some CRM records */
export interface CrmFamily {
  count?: string;
  father?: { name?: string; occupation?: string; annualIncome?: string };
  mother?: { name?: string; occupation?: string };
  sibling?: string;
  returnReason?: string;
}

// ---------------------------------------------------------------------------
// Top-level student object
// ---------------------------------------------------------------------------

export interface CrmStudent {
  _id?: string;
  personalDetails?: CrmPersonalDetails;
  nationality?: CrmNationality;
  passportInfo?: CrmPassportInfo;
  mailingAddress?: CrmAddress;
  permanentAddress?: CrmAddress;
  academicQualifications?: CrmAcademicQualification[];
  workExperience?: CrmWorkExperience[];
  tests?: CrmTest[];
  documents?: CrmDocument[];
  appliedCourses?: unknown[];
  interestedPrograms?: unknown[];
  /** Background / immigration info */
  backgroundInfo?: Record<string, unknown>;
  /** Parents contact info */
  parents?: {
    father?: Record<string, string>;
    mother?: Record<string, string>;
  };
  /** Emergency contact */
  emergencyContact?: Record<string, string>;
  /** Consultancy fee details */
  consultancyFee?: Record<string, unknown>;
  /** Loan details (nested) */
  loan?: { overview?: Record<string, unknown> };
  /** Payment plan */
  paymentPlan?: Record<string, unknown>;
  /** Course details */
  courseDetails?: Record<string, unknown>;
  /** Family profile */
  familyProfile?: Record<string, unknown>;
  /** Master info for SOP */
  masterInfo?: Record<string, unknown>;
  /** Alternative test-array key used by some CRM versions */
  testScores?: CrmTest[];
  academicAchievements?: unknown;
  achievements?: unknown;
  portfolioUrl?: string;
  portfolio?: string;
  website?: string;
  family?: CrmFamily;
  finance?: Record<string, unknown>;
  visaLogistics?: CrmVisaLogistics;
}

// ---------------------------------------------------------------------------
// Full API response envelope
// ---------------------------------------------------------------------------

export interface CrmSnapshot {
  student?: CrmStudent;
  tests?: CrmTest[];
  documents?: CrmDocument[];
  documentExtractions?: unknown[];
  shortlistedPrograms?: CrmAppliedProgram[];
  appliedPrograms?: CrmAppliedProgram[];
  /** Alternative test-array key used by some CRM versions */
  testScores?: CrmTest[];
  academicAchievements?: unknown;
  finance?: Record<string, unknown>;
  visaLogistics?: CrmVisaLogistics;
}
