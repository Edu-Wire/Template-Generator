/**
 * validateDocumentContext
 *
 * Validates the StudentDocumentContext for completeness and consistency.
 *
 * Returns a list of ValidationIssues. The severity levels are:
 *   error   — must be resolved before the document can be approved
 *   warning — counsellor should review but not necessarily blocking
 *   info    — informational note
 *
 * Phase 1 validates:
 *   - Required factual fields present
 *   - University-country consistency (cross-check against verified database)
 *   - Accommodation dates present
 *   - Travel information completeness
 */

import type {
  StudentDocumentContext,
  ValidationIssue,
  SopDocumentType,
} from "../types/sop-generator";
import { lookupUniversity } from "../data/mock-verified-destination";
import { hasUnverifiedScale, intakeBeforeGraduation } from "./academicStatement";
import { lookupUniversityCity, isSameCity } from "@/services/normalization/universityCity";
import { boardsMentioned } from "@/services/normalization/boardNames";
import type { AcademicAlignmentResult } from "@/services/academicAlignment/types";

export interface ValidateContextOptions {
  isImported?: boolean;
  alignmentResult?: AcademicAlignmentResult;
}

/**
 * Validate a StudentDocumentContext.
 * Respects documentType:
 *  - VISA_COVER_LETTER validates embassy requirements (sponsor, finance, travel, accommodation, insurance).
 *  - UNIVERSITY_SOP validates academic qualifications and destination without blocking on visa logistics.
 *
 * Returns an array of issues (empty array means all checks passed).
 */
export function validateDocumentContext(
  ctx: StudentDocumentContext,
  documentType: SopDocumentType = "VISA_COVER_LETTER",
  options?: ValidateContextOptions
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  // ── Student ──────────────────────────────────────────────────────────────
  if (!ctx.student.fullName?.trim()) {
    issues.push({
      id: "student-name-missing",
      field: "student.fullName",
      severity: "error",
      message: "Student full name is missing.",
    });
  }

  if (!ctx.student.dateOfBirth?.trim()) {
    issues.push({
      id: "student-dob-missing",
      field: "student.dateOfBirth",
      severity: "warning",
      message: "Student date of birth is missing.",
    });
  }

  if (!ctx.student.passportNumber?.trim()) {
    issues.push({
      id: "student-passport-missing",
      field: "student.passportNumber",
      severity: "warning",
      message: "Passport number is missing.",
    });
  }

  // ── Destination ──────────────────────────────────────────────────────────
  if (!ctx.destination.country?.trim()) {
    issues.push({
      id: "destination-country-missing",
      field: "destination.country",
      severity: "error",
      message: "Destination country is missing.",
    });
  }

  if (!ctx.destination.university?.trim()) {
    issues.push({
      id: "destination-university-missing",
      field: "destination.university",
      severity: "error",
      message: "Destination university is missing.",
    });
  }

  if (!ctx.destination.course?.trim()) {
    issues.push({
      id: "destination-course-missing",
      field: "destination.course",
      severity: "error",
      message: "Intended course is missing.",
    });
  }

  // ── University-country cross-check ───────────────────────────────────────
  if (ctx.destination.university?.trim() && ctx.destination.country?.trim()) {
    const verified = lookupUniversity(ctx.destination.university);

    if (verified) {
      const countryMatches =
        verified.country.toLowerCase() ===
        ctx.destination.country.toLowerCase();

      if (!countryMatches) {
        issues.push({
          id: "university-country-mismatch",
          field: "destination.university",
          severity: "error",
          message: `University-country mismatch: "${ctx.destination.university}" is in ${verified.country}, but destination country is set to "${ctx.destination.country}".`,
        });
      } else {
        issues.push({
          id: "university-country-verified",
          field: "destination.university",
          severity: "info",
          message: `University verified: ${verified.canonicalName} is in ${verified.country}. ✓`,
        });
      }
    } else {
      issues.push({
        id: "university-not-in-verified-db",
        field: "destination.university",
        severity: "warning",
        message: `"${ctx.destination.university}" was not found in the verified university database. Please manually confirm the country.`,
      });
    }
  }

  // ── Academics ───────────────────────────────────────────────────────────
  if (!ctx.academics.latestQualification?.trim()) {
    issues.push({
      id: "academic-qualification-missing",
      field: "academics.latestQualification",
      severity: documentType === "UNIVERSITY_SOP" ? "error" : "warning",
      message: "Latest academic qualification is missing.",
    });
  }

  if (documentType === "UNIVERSITY_SOP") {
    if (!ctx.academics.institution?.trim()) {
      issues.push({
        id: "academic-institution-missing",
        field: "academics.institution",
        severity: "warning",
        message: "Previous academic institution is missing.",
      });
    }

    if (!ctx.academics.subjects?.trim()) {
      issues.push({
        id: "academic-subjects-missing",
        field: "academics.subjects",
        severity: "warning",
        message: "Core academic subjects are missing; needed to contextualize course motivation and academic fit.",
      });
    }

    // ── Consistency checks: contradictory or mis-mapped facts must be fixed, not printed ──
    if (boardsMentioned(ctx.academics.board).length > 1) {
      issues.push({
        id: "academic-board-conflict",
        field: "academics.board",
        severity: "error",
        message: `The education board lists more than one board ("${ctx.academics.board}"). Keep the one for this qualification.`,
      });
    }

    if (boardsMentioned(ctx.academics.subjects).length > 0) {
      issues.push({
        id: "academic-board-as-subject",
        field: "academics.subjects",
        severity: "error",
        message: `An education board appears in the subjects ("${ctx.academics.subjects}"). Boards are not subjects; enter the real subjects.`,
      });
    }

    const scoreText = ctx.academics.percentage?.trim() ?? "";
    const percentValue = /%/.test(scoreText) ? parseFloat(scoreText) : NaN;
    if (!Number.isNaN(percentValue) && (percentValue > 100 || percentValue < 0)) {
      issues.push({
        id: "academic-score-invalid",
        field: "academics.percentage",
        severity: "error",
        message: `The academic percentage "${scoreText}" is not a valid percentage.`,
      });
    }

    if (intakeBeforeGraduation(ctx)) {
      issues.push({
        id: "intake-before-graduation",
        field: "destination.intakeYear",
        severity: "warning",
        message: `The intake year ${ctx.destination.intakeYear} is earlier than the graduation year ${ctx.academics.completionYear}. Check the dates.`,
      });
    }

    if (hasUnverifiedScale(ctx)) {
      issues.push({
        id: "academic-score-scale-unknown",
        field: "academics.percentage",
        severity: "warning",
        message: `The score "${scoreText}" has no verified scale (percentage, CGPA out of 10, GPA out of 4), so it is left out of the letter. Enter it with its scale, for example 6.65/10 CGPA.`,
      });
    }

    const cgpaMatch = scoreText.match(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/);
    if (cgpaMatch && parseFloat(cgpaMatch[1]) > parseFloat(cgpaMatch[2])) {
      issues.push({
        id: "academic-score-invalid",
        field: "academics.percentage",
        severity: "error",
        message: `The score "${scoreText}" is higher than its own scale.`,
      });
    }

    const knownCity = lookupUniversityCity(ctx.destination.university);
    if (knownCity && ctx.destination.city?.trim() && !isSameCity(knownCity, ctx.destination.city)) {
      issues.push({
        id: "destination-city-mismatch",
        field: "destination.city",
        severity: "error",
        message: `"${ctx.destination.university}" is in ${knownCity}, but the university city is set to "${ctx.destination.city}".`,
      });
    }

    if (!ctx.academics.percentage?.trim()) {
      issues.push({
        id: "academic-score-missing",
        field: "academics.percentage",
        severity: "warning",
        message: "Academic aggregate score or percentage is missing.",
      });
    }
  }

  // ── Visa-Specific Logistics (Strictly skipped for UNIVERSITY_SOP) ─────────
  if (documentType === "VISA_COVER_LETTER") {
    // ── Sponsor ────────────────────────────────────────────────────────────
    if (!ctx.sponsor.name?.trim()) {
      issues.push({
        id: "sponsor-name-missing",
        field: "sponsor.name",
        severity: options?.isImported ? "warning" : "error",
        message: options?.isImported
          ? "Sponsor name was not detected in imported SOP. Please confirm sponsor before embassy submission."
          : "Sponsor name is missing.",
      });
    }

    // ── Finance ────────────────────────────────────────────────────────────
    if (!ctx.finance.totalFundsAvailable?.trim()) {
      issues.push({
        id: "finance-total-missing",
        field: "finance.totalFundsAvailable",
        severity: options?.isImported ? "warning" : "error",
        message: options?.isImported
          ? "Available funds amount was not detected in imported SOP. Please confirm financial balance before embassy submission."
          : "Total available funds amount is missing.",
      });
    }

    if (!ctx.finance.bankName?.trim()) {
      issues.push({
        id: "finance-bank-missing",
        field: "finance.bankName",
        severity: "warning",
        message: "Bank name for financial statement is missing.",
      });
    }

    // ── Accommodation ──────────────────────────────────────────────────────
    if (!ctx.accommodation.name?.trim()) {
      issues.push({
        id: "accommodation-name-missing",
        field: "accommodation.name",
        severity: "warning",
        message: "Accommodation name requires confirmation.",
      });
    }

    if (!ctx.accommodation.fromDate?.trim() || !ctx.accommodation.toDate?.trim()) {
      issues.push({
        id: "accommodation-dates-missing",
        field: "accommodation.fromDate",
        severity: "warning",
        message: "Accommodation booking dates are incomplete.",
      });
    }

    // ── Insurance ──────────────────────────────────────────────────────────
    if (!ctx.insurance.provider?.trim()) {
      issues.push({
        id: "insurance-provider-missing",
        field: "insurance.provider",
        severity: "warning",
        message: "Travel insurance provider is missing.",
      });
    }

    if (!ctx.insurance.policyNumber?.trim()) {
      issues.push({
        id: "insurance-policy-missing",
        field: "insurance.policyNumber",
        severity: "warning",
        message: "Insurance policy number is missing.",
      });
    }

    // ── Travel ─────────────────────────────────────────────────────────────
    const travelIncomplete =
      !ctx.travel.airline?.trim() ||
      !ctx.travel.travelDate?.trim() ||
      !ctx.travel.pnr?.trim();

    if (travelIncomplete) {
      issues.push({
        id: "travel-incomplete",
        field: "travel.pnr",
        severity: "warning",
        message:
          "Travel information is incomplete. Airline, travel date, or PNR reference is missing.",
      });
    }
  }

  // ── Academic Alignment & Mismatch Evaluation ────────────────────────────
  if (options?.alignmentResult) {
    const { status, evidenceSufficient, blockingReason, isStale, staleReason } =
      options.alignmentResult;

    if (isStale) {
      issues.push({
        id: "academic-alignment-stale",
        field: "destination.course",
        severity: "warning",
        message:
          staleReason ||
          "Academic alignment confirmation is outdated because the target course or qualification changed. Please re-confirm.",
      });
    }

    if (status === "ACADEMIC_MISMATCH" && !evidenceSufficient) {
      issues.push({
        id: "academic-mismatch-unresolved",
        field: "academics.latestQualification",
        severity: "error",
        message:
          blockingReason ||
          "Academic mismatch detected. Transition confirmation required.",
      });
    } else if (status === "UNKNOWN") {
      issues.push({
        id: "academic-alignment-unknown",
        field: "academics.latestQualification",
        severity: "error",
        message:
          blockingReason ||
          "Academic alignment could not be determined from the available data. Please review previous education or target course details.",
      });
    }
  }

  return issues;
}

/** Returns true if the context has any blocking errors. */
export function hasErrors(issues: ValidationIssue[]): boolean {
  return issues.some((i) => i.severity === "error");
}
