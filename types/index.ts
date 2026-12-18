/**
 * Public API surface for all shared domain types.
 *
 * Import from "@/types" instead of individual type files to keep
 * import paths short and allow internal reorganisation without
 * updating every consumer.
 *
 * Example:
 *   import type { DocumentData, TemplateDefinition } from "@/types";
 */

export type {
  DocumentId,
  DocumentStatus,
  PhotoCrop,
  PersonalDetails,
  EducationEntry,
  InternshipEntry,
  RecommendationEntry,
  LanguageEntry,
  SkillEntry,
  HobbyEntry,
  VolunteeringEntry,
  EnglishCertificate,
  DocumentData,
  Document,
  // University-admissions sections
  AcademicInterest,
  AcademicProject,
  Achievement,
  LeadershipActivity,
  Certification,
  CustomSectionEntry,
  WorkExperienceEntry,
  LanguageExam,
  FieldSource,
  DocumentMeta,
  CvTemplateId,
  CvThemeId,
} from "./document";

export { DEFAULT_MOVABLE_SECTION_ORDER, ALL_MOVABLE_SECTION_IDS } from "./document";


export type {
  TemplateId,
  TemplateVersion,
  TemplateDefinition,
} from "./template";

export type {
  NormalizedStudentProfile,
  NormalizedQualification,
  NormalizedWorkExperience,
  NormalizedEnglishTest,
  NormalizedAppliedProgram,
} from "./normalizedStudent";
