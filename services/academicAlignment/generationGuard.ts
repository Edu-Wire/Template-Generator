/**
 * services/academicAlignment/generationGuard.ts
 *
 * The server-side academic alignment decision for whole-document generation. Pure: callers
 * load the CRM records and any stored counsellor resolution, this decides whether the AI may
 * write. It mirrors the checks of /api/sop/generate (mismatch, unknown, stale confirmation) so a
 * client cannot bypass them by calling the whole-document route directly.
 */

import {
  computeAcademicAlignment,
  isGenerationAllowed,
} from "./academicAlignmentEngine";
import type { AcademicAlignmentResolutionRecord } from "@/models/AcademicAlignmentResolution";
import type {
  NormalizedAppliedProgram,
  NormalizedQualification,
  NormalizedWorkExperience,
} from "@/types";

export interface GenerationGuardInput {
  qualifications: NormalizedQualification[];
  workExperience?: NormalizedWorkExperience[];
  targetProgram: NormalizedAppliedProgram;
  storedResolution?: AcademicAlignmentResolutionRecord | null;
  /** Verified evidence from the program scoped resume draft. */
  evidence?: {
    certifications?: Array<{ id: string; name: string; issuer: string }>;
    academicProjects?: Array<{ id: string; title: string; description: string }>;
    skills?: Array<{ id: string; name: string }>;
    internships?: Array<{ id: string; role: string; organization: string; description: string }>;
  };
}

export interface GenerationGuardResult {
  allowed: boolean;
  reason?: string;
  isStale: boolean;
}

export function evaluateGenerationGuard(input: GenerationGuardInput): GenerationGuardResult {
  const { targetProgram, storedResolution } = input;

  let isStale = false;
  let staleReason: string | undefined;
  if (storedResolution?.resolution === "INTENTIONAL_CONFIRMED") {
    const current = (targetProgram.course || "").trim().toLowerCase();
    const stored = (storedResolution.targetCourseSnapshot || "").trim().toLowerCase();
    if (current && current !== "unknown target course" && stored && stored !== current) {
      isStale = true;
      staleReason = `Resolution was confirmed for "${storedResolution.targetCourseSnapshot}", but the target course is now "${targetProgram.course}". Please re-confirm.`;
    }
  }

  const result = computeAcademicAlignment({
    qualifications: input.qualifications,
    workExperience: input.workExperience,
    targetProgram,
    transitionContext:
      storedResolution?.resolution === "INTENTIONAL_CONFIRMED" && !isStale
        ? storedResolution.transitionContext
        : null,
    certifications: input.evidence?.certifications ?? [],
    academicProjects: input.evidence?.academicProjects ?? [],
    skills: input.evidence?.skills ?? [],
    internships: input.evidence?.internships ?? [],
  });

  if (isStale) return { allowed: false, isStale: true, reason: staleReason };
  if (!isGenerationAllowed(result)) {
    return {
      allowed: false,
      isStale: false,
      reason:
        result.blockingReason ||
        "AI generation is blocked until the academic mismatch is confirmed by a counsellor.",
    };
  }
  return { allowed: true, isStale: false };
}
