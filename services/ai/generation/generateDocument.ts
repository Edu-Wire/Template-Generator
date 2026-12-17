/**
 * services/ai/generation/generateDocument.ts
 *
 * Master Document Generation Engine.
 *
 * Implements the full pipeline:
 * 1. Document Routing & Unsupported Type Rejection
 * 2. Canonical Data Normalization
 * 3. Pre-generation Conflict Detection (returns NEEDS_REVIEW on contradictions)
 * 4. Fact Lock Layer Extraction
 * 5. Document Planning (Blueprint)
 * 6. Priority Example Retrieval (max 2-3 examples)
 * 7. the AI model Writer Pass (Call #1)
 * 8. Deterministic Local Validators (Locked Facts, Repetition, Sentence Length, Clichés, Density, Fillers)
 * 9. Conditional Auditor / Rewriter Pass (Call #2 triggered on density, clichés, missing facts, long sentences)
 * 10. Blocking Validator (blocks final output on [Placeholders], TBD, example.com, missing locked facts)
 * 11. Multi-dimensional Writing Quality Report
 */

import { routeDocumentRequest } from "../documents/documentRouter";
import { NormalizationInput } from "../documents/normalizeDocumentData";
import { detectDataConflicts, ConflictItem } from "../validators/conflictDetector";
import { extractLockedFacts } from "../validators/lockedFactExtractor";
import { validateLockedFacts } from "../validators/lockedFactValidator";
import { validateRepetition } from "../validators/repetitionValidator";
import { validateSentenceLengths } from "../validators/sentenceValidator";
import { validateGenericPhrases } from "../validators/genericPhraseValidator";
import { validateLanguageDensity } from "../validators/languageDensityValidator";
import { validateBlockingPlaceholders, BlockingValidationIssue } from "../validators/blockingValidator";
import { computeWritingQualityReport, WritingQualityReport } from "../validators/qualityScorer";
import { retrieveRelevantExamples } from "../examples/exampleRetriever";
import { exampleRepository } from "../examples/exampleRepository";
import { buildWriterPrompt, buildAuditorPromptPayload } from "./promptBuilder";
import { aiService } from "../openaiClient";
import { AuditorIssue } from "../prompts/auditorPrompt";
import { DOCUMENT_LENGTH_TARGETS } from "../config/writingRules";
import { isMasterPromptDocumentType } from "../config/documentTypes";
import { splitCounsellorNotes } from "../prompts/fillMasterPrompt";
import { buildMasterRepairPrompt } from "../prompts/auditorPrompt";
import type { CanonicalDocumentData } from "../documents/canonicalDocument";
import {
  removeDashes,
  repairableIssues,
  validateMasterOutput,
} from "../validators/masterOutputValidator";

import {
  blockingQualityIssues,
  validateDocumentQuality,
  type QualityContext,
  type QualityIssue,
} from "../validators/masterQualityValidator";
import { lookupUniversityCity } from "@/services/normalization/universityCity";

/** The facts a finished document may state, gathered from the canonical data. */
export function buildQualityContext(data: CanonicalDocumentData): QualityContext {
  const extras = data.masterExtras ?? {};
  const history = data.academicHistory ?? [];
  const scoreTexts = [
    ...history.map((r) => r.score),
    data.education.percentage,
    data.education.gpa,
    ...Object.values(extras),
    ...data.achievements,
    ...data.projects.map((p) => [p.title, p.description].filter(Boolean).join(" ")),
  ].filter((s): s is string => Boolean(s));
  const factTexts = [
    ...Object.values(extras),
    ...data.achievements,
    ...data.additionalFacts,
    ...data.projects.map((p) => [p.title, p.technologies, p.description].filter(Boolean).join(" ")),
    ...data.workExperience.map((w) => [w.organisation, w.position].filter(Boolean).join(" ")),
    ...history.flatMap((r) => [r.institution, r.boardOrUniversity, r.qualification]),
    data.university.officialName,
    data.university.department ?? "",
    data.course.officialName,
  ].filter(Boolean);
  const limit = Number.parseInt(extras.word_limit ?? "", 10);
  return {
    universityName: data.university.officialName || undefined,
    courseName: data.course.officialName || undefined,
    universityCity: data.university.city || lookupUniversityCity(data.university.officialName) || undefined,
    studentCities: [data.applicant.city, extras.birth_city].filter((c): c is string => Boolean(c)),
    allowedScores: scoreTexts,
    allowedFacts: factTexts,
    wordLimit: Number.isFinite(limit) && limit > 0 ? limit : undefined,
  };
}

export interface GenerateDocumentSuccessResponse {
  status: "SUCCESS";
  document: string;
  /** Part 2 of a master prompt document. Show it in the CRM only; never export it. */
  counsellorNotes?: string[];
  /** Output quality checks. Blocking ones stop export until the text is fixed. */
  qualityIssues?: QualityIssue[];
  /** What those checks compared against, so an edited text can be re-checked in the browser. */
  qualityContext?: QualityContext;
  warnings: string[];
  quality: WritingQualityReport;
  metadata: {
    documentType: string;
    studentName: string;
    targetUniversity: string;
    targetCourse: string;
    usedExampleIds: string[];
    passesUsed: 1 | 2;
    modelUsed: string;
    validation: {
      lockedFactsTotal: number;
      lockedFactsMatched: number;
      lockedFactsValid: boolean;
      clichesFound: number;
      evaluativeWordsFound: number;
      abstractWordsFound: number;
      repetitionIssues: number;
      longSentencesFound: number;
      isExportBlocked: boolean;
    };
  };
}

export interface GenerateDocumentConflictResponse {
  status: "NEEDS_REVIEW";
  document: null;
  conflicts: ConflictItem[];
  blockingIssues?: BlockingValidationIssue[];
  message: string;
}

export interface GenerateDocumentErrorResponse {
  status: "ERROR";
  document: null;
  error: {
    code: string;
    message: string;
    statusCode: number;
  };
}

export type GenerateDocumentResult =
  | GenerateDocumentSuccessResponse
  | GenerateDocumentConflictResponse
  | GenerateDocumentErrorResponse;

/** Longest wait for a master prompt document (a 1400 word visa SOP plus notes is a long answer). */
const MASTER_PROMPT_TIMEOUT_MS = 60000;

/**
 * Master prompt pipeline:
 *  1. fill the master prompt (empty fields become NOT_PROVIDED)
 *  2. one writer call at the profile temperature (about 0.7)
 *  3. remove hyphens and dashes in code, split off the "Counsellor notes"
 *  4. check the document against the hard rules; one repair call if a blocking rule is broken
 *  5. return NEEDS_REVIEW if a blocking rule is still broken, otherwise the document
 */
async function generateFromMasterPrompt(
  routed: ReturnType<typeof routeDocumentRequest>
): Promise<GenerateDocumentResult> {
  const { documentType, profile, canonicalData, plan } = routed;

  const payload = buildWriterPrompt({ documentType, canonicalData, plan, examples: [] });
  const writerResult = await aiService.generate({
    systemInstruction: payload.systemInstruction,
    prompt: payload.userPrompt,
    temperature: profile.temperature,
    timeoutMs: MASTER_PROMPT_TIMEOUT_MS,
  });
  if (!writerResult.success) {
    return { status: "ERROR", document: null, error: writerResult.error };
  }

  let modelUsed = writerResult.model;
  let passesUsed: 1 | 2 = 1;
  let split = splitCounsellorNotes(removeDashes(writerResult.text));
  let issues = validateMasterOutput(split.document, canonicalData);
  const qualityContext = buildQualityContext(canonicalData);
  let qualityIssues = validateDocumentQuality(split.document, qualityContext);

  const toRepair = [
    ...repairableIssues(issues).map((i) => i.message),
    ...blockingQualityIssues(qualityIssues).map((i) => i.message),
  ];
  if (toRepair.length > 0) {
    const repairResult = await aiService.generate({
      systemInstruction: payload.systemInstruction,
      prompt: buildMasterRepairPrompt({
        fullOutput: removeDashes(writerResult.text),
        problems: toRepair,
      }),
      temperature: 0.2,
      timeoutMs: MASTER_PROMPT_TIMEOUT_MS,
    });
    if (repairResult.success && repairResult.text.length > 50) {
      split = splitCounsellorNotes(removeDashes(repairResult.text));
      issues = validateMasterOutput(split.document, canonicalData);
      qualityIssues = validateDocumentQuality(split.document, qualityContext);
      modelUsed = repairResult.model;
      passesUsed = 2;
    }
  }

  const blockingResult = validateBlockingPlaceholders(split.document);
  const stillBlocking = issues.filter((i) => i.blocking);
  if (stillBlocking.length > 0 || blockingResult.isBlocked) {
    return {
      status: "NEEDS_REVIEW",
      document: null,
      conflicts: [
        ...stillBlocking.map((i) => ({
          field: i.type,
          values: [i.matchedText],
          message: i.message,
        })),
        ...blockingResult.issues.map((i) => ({
          field: i.field || i.type,
          values: [i.matchedText],
          message: i.message,
        })),
      ],
      message: "The generated document broke a hard rule and needs review before export.",
    };
  }

  // Informational quality report. Locked facts are not enforced here: the content matrix decides
  // which facts a document may carry, so a fact that is left out on purpose is not an error.
  const document = split.document;
  const lockedResult = validateLockedFacts(document, []);
  const repetitionResult = validateRepetition(document, {
    universityName: canonicalData.university.officialName,
    courseName: canonicalData.course.officialName,
  });
  const sentenceResult = validateSentenceLengths(document, documentType);
  const clicheResult = validateGenericPhrases(document);
  const densityResult = validateLanguageDensity(document);
  const paragraphs = document.split(/\n\s*\n/).filter((p) => p.trim().length > 0);

  const quality = computeWritingQualityReport({
    text: document,
    lockedResult,
    repetitionResult,
    sentenceResult,
    clicheResult,
    densityResult,
    blockingResult,
    paragraphCount: paragraphs.length,
    expectedParagraphCount: profile.expectedParagraphCount,
  });

  const warnings = [
    ...issues.map((i) => i.message),
  ];

  const wordLimit = Number.parseInt(canonicalData.masterExtras?.word_limit ?? "", 10);
  const words = document.split(/\s+/).filter(Boolean).length;
  if (Number.isFinite(wordLimit) && wordLimit > 0 && words > wordLimit * 1.15) {
    warnings.push(`The document has ${words} words, above the ${wordLimit} word limit.`);
  }

  return {
    status: "SUCCESS",
    document,
    counsellorNotes: split.counsellorNotes,
    qualityIssues,
    qualityContext,
    warnings,
    quality,
    metadata: {
      documentType,
      studentName: canonicalData.applicant.name,
      targetUniversity: canonicalData.university.officialName,
      targetCourse: canonicalData.course.officialName,
      usedExampleIds: [],
      passesUsed,
      modelUsed,
      validation: {
        lockedFactsTotal: 0,
        lockedFactsMatched: 0,
        lockedFactsValid: true,
        clichesFound: clicheResult.totalClichesFound,
        evaluativeWordsFound: densityResult.totalEvaluativeWords,
        abstractWordsFound: densityResult.totalAbstractWords,
        repetitionIssues: repetitionResult.issues.length,
        longSentencesFound: sentenceResult.issues.length,
        isExportBlocked: false,
      },
    },
  };
}

export async function generateDocument(
  input: NormalizationInput
): Promise<GenerateDocumentResult> {
  // ── Step 1: Document Router & Type Validation ────────────────────────────
  let routed;
  try {
    routed = routeDocumentRequest(input);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unsupported document type.";
    return {
      status: "ERROR",
      document: null,
      error: {
        code: "UNSUPPORTED_DOCUMENT_TYPE",
        message,
        statusCode: 400,
      },
    };
  }

  const { documentType, profile, canonicalData, plan } = routed;

  // ── Step 2: Pre-generation Conflict Detection ────────────────────────────
  const conflictReport = detectDataConflicts(canonicalData);
  if (conflictReport.hasConflicts) {
    return {
      status: "NEEDS_REVIEW",
      document: null,
      conflicts: conflictReport.conflicts,
      message: `Pre-generation conflict check failed: ${conflictReport.conflicts.map((c) => c.message).join("; ")}`,
    };
  }

  // Master prompt types (UNIVERSITY_SOP, VISA_SOP, COVER_LETTER) use their own pipeline.
  if (isMasterPromptDocumentType(documentType)) {
    return generateFromMasterPrompt(routed);
  }

  // ── Step 3: Extract Locked Facts ─────────────────────────────────────────
  const lockedFacts = extractLockedFacts(canonicalData);

  // ── Step 4: Retrieve Priority Examples (Max 2-3) ─────────────────────────
  const relevantExamples = await retrieveRelevantExamples({
    documentType,
    destinationCountry: canonicalData.university.country,
    studyArea: canonicalData.course.officialName,
    educationLevel: canonicalData.course.level,
    limit: 2,
  });

  // ── Step 5: the AI model Writer Pass (Call #1) ──────────────────────────────────
  const writerPayload = buildWriterPrompt({
    documentType,
    canonicalData,
    plan,
    examples: relevantExamples,
  });


  const writerResult = await aiService.generate({
    systemInstruction: writerPayload.systemInstruction,
    prompt: writerPayload.userPrompt,
    temperature: profile.temperature,
    timeoutMs: 25000,
  });

  if (!writerResult.success) {
    return {
      status: "ERROR",
      document: null,
      error: writerResult.error,
    };
  }

  let activeDraft = writerResult.text;
  let modelUsed = writerResult.model;
  let passesUsed: 1 | 2 = 1;

  // Save AI Draft for revision learning loop
  await exampleRepository.saveAIDraft({
    documentType,
    destinationCountry: canonicalData.university.country,
    studyArea: canonicalData.course.officialName,
    educationLevel: canonicalData.course.level,
    title: `Draft for ${canonicalData.applicant.name} (${documentType})`,
    inputSnapshot: canonicalData as unknown as Record<string, unknown>,
    aiDraft: activeDraft,
  });

  // ── Step 6: Deterministic Local Validators ────────────────────────────────
  let lockedResult = validateLockedFacts(activeDraft, lockedFacts);
  let repetitionResult = validateRepetition(activeDraft, {
    universityName: canonicalData.university.officialName,
    courseName: canonicalData.course.officialName,
  });
  let sentenceResult = validateSentenceLengths(activeDraft, documentType);
  let clicheResult = validateGenericPhrases(activeDraft);
  let densityResult = validateLanguageDensity(activeDraft);

  // ── Step 7: Evaluate Need for Second-Pass Auditor (Call #2) ───────────────
  const auditorIssues: AuditorIssue[] = [];

  // 1. Missing or altered locked facts
  if (!lockedResult.valid) {
    for (const mf of lockedResult.missingFacts) {
      if (mf.severity === "error") {
        auditorIssues.push({
          type: "LOCKED_FACT_MISSING",
          description: `Required locked fact for field "${mf.field}" was altered or omitted.`,
          expected: mf.expectedValue,
        });
      }
    }
  }

  // 2. Generic Clichés (Trigger on any exact match)
  if (clicheResult.matches.length > 0) {
    for (const match of clicheResult.matches) {
      auditorIssues.push({
        type: "AI_CLICHE_DETECTED",
        description: `Generic marketing phrase "${match.phrase}" was detected. Replace with direct, factual prose.`,
        found: match.count,
      });
    }
  }

  // 3. Promotional-Language Density
  if (densityResult.paragraphsNeedingRewrite.length > 0) {
    for (const pIssue of densityResult.paragraphIssues) {
      if (pIssue.needsRewrite) {
        auditorIssues.push({
          type: "PROMOTIONAL_DENSITY",
          paragraphIndex: pIssue.paragraphIndex,
          description: pIssue.reason,
          found: pIssue.evaluativeWords.join(", "),
        });
      }
    }
  }

  // 4. Abstract Language Density
  const abstractSentenceIssues = densityResult.sentenceIssues.filter(
    (s) => s.severity === "critical" && s.abstractWords.length >= 2
  );
  for (const absIssue of abstractSentenceIssues) {
    auditorIssues.push({
      type: "ABSTRACT_LANGUAGE",
      paragraphIndex: absIssue.paragraphIndex,
      description: `Overly abstract sentence found: "${absIssue.textSnippet}". Replace abstract nouns with concrete skills or actions.`,
      found: absIssue.abstractWords.join(", "),
    });
  }

  // 5. Zero-Information Filler Sentences
  if (densityResult.fillerSentences.length > 0) {
    for (const filler of densityResult.fillerSentences) {
      auditorIssues.push({
        type: "ZERO_INFORMATION_FILLER",
        description: `Unanchored promotional filler sentence with zero concrete facts: "${filler.slice(
          0,
          80
        )}...". Remove or replace with concrete facts.`,
      });
    }
  }

  // 6. Plain-Language Transformation Matches
  if (densityResult.plainLanguageSuggestions.length > 0) {
    for (const sug of densityResult.plainLanguageSuggestions) {
      auditorIssues.push({
        type: "PLAIN_LANGUAGE_REQUIRED",
        description: `Replace inflated expression "${sug.found}" with plain student language: "${sug.suggested}".`,
        expected: sug.suggested,
        found: sug.found,
      });
    }
  }

  // 6b. Career Realism Buzzwords
  if (densityResult.careerBuzzwordsFound.length > 0) {
    for (const buzz of densityResult.careerBuzzwordsFound) {
      auditorIssues.push({
        type: "PLAIN_LANGUAGE_REQUIRED",
        description: `Disallowed corporate career buzzword "${buzz}" found. Replace with realistic early-career language like "begin my career" or "develop my practical skills".`,
        found: buzz,
      });
    }
  }

  // 6c. Destination Tourism Fluff
  if (densityResult.tourismFluffFound.length > 0) {
    for (const tour of densityResult.tourismFluffFound) {
      auditorIssues.push({
        type: "COUNTRY_TOURISM_FLUFF",
        description: `Tourism fluff word "${tour}" found in destination description. Ground country reasons in concrete educational factors only.`,
        found: tour,
      });
    }
  }


  // 7. Critical Repetition (starters repeated >= 3 times)
  const criticalRepetitions = repetitionResult.issues.filter(
    (i) => i.severity === "critical"
  );
  for (const cr of criticalRepetitions) {
    auditorIssues.push({
      type: "REPETITIVE_SENTENCE_OPENING",
      description: cr.message,
      found: cr.count,
    });
  }

  // 8. Run-on or overly long editorial sentences (> 30 words in Cover Letter)
  const criticalSentences = sentenceResult.issues.filter(
    (i) => i.severity === "critical"
  );
  for (const cs of criticalSentences) {
    auditorIssues.push({
      type: "SENTENCE_TOO_LONG",
      description: cs.message,
      found: `${cs.wordCount} words`,
    });
  }

  // 9. Document Length Check (e.g. Visa Cover Letter exceeding 1000 words due to filler)
  const docLengthTarget = DOCUMENT_LENGTH_TARGETS[documentType as keyof typeof DOCUMENT_LENGTH_TARGETS];
  const draftWords = activeDraft.split(/\s+/).filter(Boolean).length;
  if (docLengthTarget && draftWords > docLengthTarget.maxWords) {
    auditorIssues.push({
      type: "DOCUMENT_TOO_LONG",
      description: `Document length (${draftWords} words) exceeds maximum recommended target (${docLengthTarget.maxWords} words). Compress text by removing unanchored filler sentences.`,
      found: `${draftWords} words`,
    });
  }

  // ── Step 8: Execute Auditor Call #2 if Quality Gate Failed ────────────────
  if (auditorIssues.length > 0) {
    const auditorPayload = buildAuditorPromptPayload({
      documentType,
      originalDraft: activeDraft,
      issues: auditorIssues,
      lockedFacts,
    });

    const auditorResult = await aiService.generate({
      systemInstruction: auditorPayload.systemInstruction,
      prompt: auditorPayload.userPrompt,
      temperature: 0.2, // Low temperature for deterministic corrections
      timeoutMs: 25000,
    });

    if (auditorResult.success && auditorResult.text.length > 50) {
      activeDraft = auditorResult.text;
      modelUsed = auditorResult.model;
      passesUsed = 2;

      // Re-run validators on audited text to update report
      lockedResult = validateLockedFacts(activeDraft, lockedFacts);
      repetitionResult = validateRepetition(activeDraft, {
        universityName: canonicalData.university.officialName,
        courseName: canonicalData.course.officialName,
      });
      sentenceResult = validateSentenceLengths(activeDraft, documentType);
      clicheResult = validateGenericPhrases(activeDraft);
      densityResult = validateLanguageDensity(activeDraft);
    }
  }

  // ── Step 9: Blocking Validation Check ─────────────────────────────────────
  // Validates bracketed placeholders, TBD, literal null, placeholder email domains, and locked facts
  const blockingResult = validateBlockingPlaceholders(activeDraft, lockedResult, lockedFacts);
  if (blockingResult.isBlocked) {
    return {
      status: "NEEDS_REVIEW",
      document: null,
      conflicts: blockingResult.issues.map((iss) => ({
        field: iss.field || iss.type,
        values: [iss.matchedText],
        message: iss.message,
      })),

      blockingIssues: blockingResult.issues,
      message: blockingResult.summary,
    };
  }

  // ── Step 10: Calculate Writing Quality Report ─────────────────────────────
  const paragraphs = activeDraft
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const quality = computeWritingQualityReport({
    text: activeDraft,
    lockedResult,
    repetitionResult,
    sentenceResult,
    clicheResult,
    densityResult,
    blockingResult,
    paragraphCount: paragraphs.length,
    expectedParagraphCount: profile.expectedParagraphCount,
  });

  const warnings: string[] = [];
  if (lockedResult.missingFacts.length > 0) {
    for (const mf of lockedResult.missingFacts) {
      warnings.push(`Notice: Fact "${mf.field}" (${mf.expectedValue}) could not be fully verified.`);
    }
  }
  if (clicheResult.totalClichesFound > 0) {
    warnings.push(`${clicheResult.totalClichesFound} generic AI phrase(s) noted.`);
  }
  if (densityResult.totalEvaluativeWords > 0) {
    warnings.push(`Evaluative word count: ${densityResult.totalEvaluativeWords} (${densityResult.evaluativeWordsFound.join(", ")}).`);
  }

  return {
    status: "SUCCESS",
    document: activeDraft,
    warnings,
    quality,
    metadata: {
      documentType,
      studentName: canonicalData.applicant.name,
      targetUniversity: canonicalData.university.officialName,
      targetCourse: canonicalData.course.officialName,
      usedExampleIds: relevantExamples.map((e) => e.id),
      passesUsed,
      modelUsed,
      validation: {
        lockedFactsTotal: lockedResult.totalFacts,
        lockedFactsMatched: lockedResult.matchedFacts,
        lockedFactsValid: lockedResult.valid,
        clichesFound: clicheResult.totalClichesFound,
        evaluativeWordsFound: densityResult.totalEvaluativeWords,
        abstractWordsFound: densityResult.totalAbstractWords,
        repetitionIssues: repetitionResult.issues.length,
        longSentencesFound: sentenceResult.issues.length,
        isExportBlocked: blockingResult.isBlocked,
      },
    },
  };
}
