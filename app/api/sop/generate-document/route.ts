/**
 * app/api/sop/generate-document/route.ts
 *
 * Generates one complete document (University SOP, Visa SOP or Cover Letter) from the master
 * prompt. Unlike /api/sop/generate, which writes a single section, this returns the whole letter
 * plus the "Counsellor notes" (missing details), which are for the CRM only.
 *
 * Request:  { studentId?, programId?, context, documentType, wordLimit? }
 * Response: GenerateMasterDocumentResponse (see features/sop-generator/lib/masterDocumentOptions.ts)
 *
 * Trust boundary: when the CRM snapshot is available, the qualification list, work history and
 * applied program come from it, not from the client. Student data is only read inside the
 * authenticated session.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { readJsonBody, RequestTooLargeError } from "@/lib/http/requestLimits";
import { generateDocument } from "@/services/ai/generation/generateDocument";
import { CrmApiStudentDataProvider } from "@/services/webhook/studentDataProvider";
import { mapCrmToNormalizedStudent } from "@/services/normalization";
import type { StudentDocumentContext } from "@/features/sop-generator/types/sop-generator";
import { evaluateGenerationGuard } from "@/services/academicAlignment/generationGuard";
import { validateDocumentContext } from "@/features/sop-generator/lib/validateDocumentContext";
import { connectToDatabase } from "@/lib/db";
import { AcademicAlignmentResolutionModel, type AcademicAlignmentResolutionRecord } from "@/models/AcademicAlignmentResolution";
import { ResumeDraftModel } from "@/models/ResumeDraft";
import { buildMasterInputsFromStory } from "@/features/sop-generator/lib/counsellorInputs";
import type {
  NormalizedQualification,
  NormalizedWorkExperience,
  NormalizedAppliedProgram,
} from "@/types/normalizedStudent";
import {
  isMasterDocumentType,
  parseWordLimit,
  type GenerateMasterDocumentResponse,
  type MasterDocumentType,
} from "@/features/sop-generator/lib/masterDocumentOptions";

export interface GenerateMasterDocumentRequest {
  studentId?: string;
  programId?: string;
  context: StudentDocumentContext;
  documentType: MasterDocumentType;
  /** Blank or missing means "use the default length". */
  wordLimit?: number | string | null;
}

const MAX_BODY_BYTES = 256 * 1024;

function fail(
  status: number,
  code: string,
  message: string,
  conflicts?: Array<{ field: string; values: string[]; message: string }>
) {
  return NextResponse.json<GenerateMasterDocumentResponse>(
    { success: false, error: { code, message, ...(conflicts ? { conflicts } : {}) } },
    { status }
  );
}

function joinNonEmpty(parts: Array<string | undefined>, separator: string): string {
  return parts.map((p) => (p ?? "").trim()).filter(Boolean).join(separator);
}

export async function POST(req: NextRequest) {
  const auth0 = await requireSession(req);
  if (auth0.response) return auth0.response;

  let body: GenerateMasterDocumentRequest;
  try {
    body = await readJsonBody<GenerateMasterDocumentRequest>(req, MAX_BODY_BYTES);
  } catch (err) {
    const tooLarge = err instanceof RequestTooLargeError;
    return fail(
      tooLarge ? 413 : 400,
      tooLarge ? "PAYLOAD_TOO_LARGE" : "INVALID_REQUEST",
      tooLarge ? err.message : "Invalid JSON request body."
    );
  }

  // Re-check access once the student is known (same pattern as /api/sop/generate).
  const auth = await requireSession(req, { studentId: body?.studentId ?? null });
  if (auth.response) return auth.response;

  const { studentId, programId, context, documentType } = body ?? {};

  if (!isMasterDocumentType(documentType)) {
    return fail(
      400,
      "INVALID_DOCUMENT_TYPE",
      "documentType must be UNIVERSITY_SOP, VISA_SOP or COVER_LETTER."
    );
  }
  if (!context || typeof context !== "object") {
    return fail(400, "MISSING_REQUIRED_FIELDS", "Missing required field: context.");
  }
  const limit = parseWordLimit(body.wordLimit);
  if (!limit.ok) return fail(400, "INVALID_WORD_LIMIT", limit.message);

  // ── Authoritative CRM data (qualifications, work history, applied program) ──
  let qualifications: NormalizedQualification[] | undefined;
  let workExperience: NormalizedWorkExperience[] | undefined;
  let program: NormalizedAppliedProgram | null = null;

  if (studentId) {
    try {
      const snapshot = await new CrmApiStudentDataProvider().getStudent(studentId);
      if (snapshot) {
        const profile = mapCrmToNormalizedStudent(snapshot, { source: "senior-crm-api" });
        qualifications = profile.academics?.qualifications;
        workExperience = profile.workExperience;
        if (programId && profile.applications?.all) {
          program = profile.applications.all.find((p) => p.id === programId) ?? null;
        }
      }
    } catch {
      // No CRM record: fall back to what the client context carries.
    }
  }

  const destination = {
    ...context.destination,
    ...(program
      ? {
          university: program.university || context.destination?.university,
          course: program.course || context.destination?.course,
          country: program.country || context.destination?.country,
          degreeLevel: program.degreeLevel || context.destination?.degreeLevel,
        }
      : {}),
  };

  // ── Readiness gate: blocking data errors stop generation before any AI call ──
  const CORE_ERROR_IDS = new Set([
    "student-name-missing",
    "destination-country-missing",
    "destination-university-missing",
    "destination-course-missing",
    "university-country-mismatch",
  ]);
  const readinessErrors = validateDocumentContext(
    { ...(context as StudentDocumentContext), destination },
    "UNIVERSITY_SOP"
  ).filter((i) => i.severity === "error" && (documentType === "UNIVERSITY_SOP" || CORE_ERROR_IDS.has(i.id)));
  if (readinessErrors.length > 0) {
    return fail(
      422,
      "NOT_READY",
      "Fix these details before generating the document.",
      readinessErrors.map((i) => ({ field: i.field ?? "", values: [], message: i.message }))
    );
  }

  // ── Academic alignment guard, recomputed from authoritative records (never the client) ──
  const effectiveProgramId = programId?.trim() || program?.id || "target-program";
  let storedResolution: AcademicAlignmentResolutionRecord | null = null;
  let evidence: Parameters<typeof evaluateGenerationGuard>[0]["evidence"];
  if (studentId) {
    try {
      await connectToDatabase();
      const found = await AcademicAlignmentResolutionModel.findOne({ studentId, programId: effectiveProgramId }).lean();
      if (found) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const obj = (found as any).toObject ? (found as any).toObject() : found;
        delete obj._id;
        storedResolution = obj as AcademicAlignmentResolutionRecord;
      }
      const draft =
        (await ResumeDraftModel.findOne({ studentId, programId: effectiveProgramId }).sort({ savedAt: -1 }).lean()) ??
        (await ResumeDraftModel.findOne({ studentId, programId: { $exists: false } }).sort({ savedAt: -1 }).lean());
      const data = (draft as { data?: Record<string, unknown> } | null)?.data;
      type Item = Record<string, string | undefined>;
      const list = (k: string) => ((data?.[k] as Item[]) || []);
      evidence = {
        certifications: list("certifications").map((c, i) => ({ id: c.id || `cert-${i}`, name: c.name || c.title || "", issuer: c.issuer || c.organisation || c.provider || "" })),
        academicProjects: list("academicProjects").map((p, i) => ({ id: p.id || `proj-${i}`, title: p.title || "", description: p.description || "" })),
        skills: list("skills").map((s, i) => ({ id: s.id || `skill-${i}`, name: s.name || s.skill || "" })),
        internships: list("internships").map((n, i) => ({ id: n.id || `intern-${i}`, role: n.role || "", organization: n.company || n.organisation || "", description: n.description || "" })),
      };
    } catch {
      // No stored resolution or evidence: the guard then decides from the records alone.
    }
  }
  const guard = evaluateGenerationGuard({
    qualifications:
      qualifications && qualifications.length > 0
        ? qualifications
        : [
            {
              id: "client-qual",
              levelOfStudy: "Undergraduate",
              qualification: context.academics?.latestQualification || "Undergraduate",
              fieldOfStudy: context.academics?.subjects || context.academics?.latestQualification || "",
              institution: context.academics?.institution || "",
              score: context.academics?.percentage || "",
            },
          ],
    workExperience,
    targetProgram: program ?? {
      id: effectiveProgramId,
      university: destination.university || "Target University",
      course: destination.course || "",
      country: destination.country || "Target Country",
      degreeLevel: destination.degreeLevel || "Master's",
      courseCategory: "Other",
    },
    storedResolution,
    evidence,
  });
  if (!guard.allowed) {
    return fail(403, "ACADEMIC_MISMATCH_UNRESOLVED", guard.reason || "Academic alignment is unresolved.");
  }

  const letterDate =
    documentType === "COVER_LETTER"
      ? new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })
      : undefined;

  const result = await generateDocument({
    documentType,
    studentId: studentId || undefined,
    student: context.student,
    destination,
    academics: { ...context.academics, ...(qualifications ? { qualifications } : {}) },
    tests: context.tests,
    career: context.career,
    sponsor: context.sponsor,
    finance: context.finance,
    family: {
      father: { occupation: context.family?.fatherOccupation },
      mother: { occupation: context.family?.motherOccupation },
    },
    workExperience,
    wordLimit: limit.value,
    letterDate,
    masterInputs: {
      ...buildMasterInputsFromStory(context.story),
      intended_country: destination.country,
      family_members: joinNonEmpty(
        [
          context.family?.fatherOccupation ? `Father: ${context.family.fatherOccupation}` : "",
          context.family?.motherOccupation ? `Mother: ${context.family.motherOccupation}` : "",
          context.family?.siblingText,
        ],
        "; "
      ),
    },
  });

  if (result.status === "SUCCESS") {
    return NextResponse.json<GenerateMasterDocumentResponse>(
      {
        success: true,
        documentType,
        document: result.document,
        counsellorNotes: result.counsellorNotes ?? [],
        warnings: result.warnings,
        qualityIssues: result.qualityIssues ?? [],
        qualityContext: result.qualityContext,
        model: result.metadata.modelUsed,
        wordCount: result.document.split(/\s+/).filter(Boolean).length,
      },
      { status: 200 }
    );
  }

  if (result.status === "NEEDS_REVIEW") {
    return fail(422, "NEEDS_REVIEW", result.message, result.conflicts);
  }

  return fail(result.error.statusCode || 502, result.error.code, result.error.message);
}
