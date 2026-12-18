/**
 * services/ai/transforms/textTransformationService.ts
 *
 * Core Text Transformation Service for converting Indian Hinglish or informal draft
 * text into natural, professional English suitable for Resumes and SOPs.
 *
 * STRICT GOVERNING PRINCIPLES:
 * 1. TRANSFORMATION, NOT CONTENT GENERATION:
 *    - Language and presentation elevate.
 *    - INPUT FACTS = OUTPUT FACTS.
 *    - Zero added tools, qualifications, certifications, projects, or achievements.
 * 2. STUDENT VOICE:
 *    - Authentic, grounded, clear, and dignified.
 *    - Strips robotic AI jargon ("transformative journey", "passionate pursuit").
 * 3. FACT PRESERVATION:
 *    - Deterministically ensures numbers, dates, scores, and institutions are retained.
 */

import { aiService, type AiResult } from "../openaiClient";

export type TransformationMode =
  | "HINGLISH_TO_ENGLISH"
  | "REWRITE_NATURAL"
  | "GRAMMAR_ONLY"
  | "IMPROVE_DESCRIPTION"
  | "REWRITE_RESPONSIBILITIES"
  | "GENERATE_ABOUT_ME"
  | "PROGRAMME_FOCUS";

/** Modes added for the Euro CV builder. Their output is also checked for invented numbers. */
export const CV_ASSIST_MODES: readonly TransformationMode[] = [
  "GRAMMAR_ONLY",
  "IMPROVE_DESCRIPTION",
  "REWRITE_RESPONSIBILITIES",
  "GENERATE_ABOUT_ME",
  "PROGRAMME_FOCUS",
];

export interface TransformTextOptions {
  text: string;
  mode?: TransformationMode;
  fieldName?: string;
  /** Optional programme/university context for PROGRAMME_FOCUS. Never treated as a source of facts. */
  context?: string;
}

export interface TransformTextResult {
  success: boolean;
  transformedText: string;
  originalText: string;
  mode: TransformationMode;
  modelUsed?: string;
  error?: {
    code: string;
    message: string;
    statusCode: number;
  };
}

// ---------------------------------------------------------------------------
// System Prompt
// ---------------------------------------------------------------------------

export const HINGLISH_SYSTEM_INSTRUCTION = `
You are an expert language translator and professional academic editor specializing in converting Indian Hinglish (Hindi written in Roman script mixed with English) and informal draft text into clear, natural, professional English.

CORE DIRECTIVE:
Translate and elevate the user's input text into natural, grammatically correct, professional English suitable for an academic resume or study abroad statement of purpose.

CRITICAL FACTUAL RULES (ZERO FABRICATION):
1. PRESERVE EVERY FACT: All facts, numbers, dates, percentages, scores, university names, companies, roles, and subjects mentioned in the input MUST be accurately preserved in the output.
2. DO NOT INVENT OR ENHANCE: You must NOT add new achievements, qualifications, tools, certifications, projects, work experience, motivations, or career plans.
3. INPUT FACTS = OUTPUT FACTS: If the student says they used Excel, write Excel. Do NOT add Python, SQL, Tableau, PowerBI, or Machine Learning. If they say they did B.Com, keep B.Com / Bachelor of Commerce. Do NOT add engineering or data science.
4. TONE & VOICE: The output should sound like a genuine, articulate student explaining their real background. Do NOT use corporate marketing fluff or AI clichés ("ever-evolving landscape", "passionate pursuit of excellence", "transformative journey", "beacon of excellence", "multidisciplinary ecosystem", "rigorous analytical foundation").
5. DO NOT EXAGGERATE: Do not upgrade minor tasks into grand leadership claims. Keep the scale of responsibilities accurate.
6. OUTPUT FORMAT: Return ONLY the converted English text. Do NOT wrap in quotation marks. Do NOT add bullet points, markdown bolding, introductory preambles, or conversational commentary.
`.trim();

export const REWRITE_NATURAL_SYSTEM_INSTRUCTION = `
You are an expert editor specializing in elevating rough English drafts into authentic, clear, professional student English.

CORE DIRECTIVE:
Improve grammar, sentence structure, flow, and clarity while strictly preserving every single fact, number, score, date, and institution.
Do NOT invent new accomplishments or tools. Strip away robotic AI jargon.
Return ONLY the polished English text without quotation marks or conversational commentary.
`.trim();

const NO_FABRICATION_RULES = `
STRICT RULES:
- Use ONLY facts present in the input. Never add employers, roles, tools, skills, certifications, grades, scores, dates, numbers, metrics, achievements or motivations that are not in the input.
- Never invent EQF levels, credits, CEFR levels or language proficiency.
- Keep the scale of responsibilities accurate; do not exaggerate.
- Plain, natural, professional English. No AI cliches, no marketing fluff.
- Return ONLY the resulting text. No quotation marks, markdown, preamble or commentary.
`.trim();

export const MODE_INSTRUCTIONS: Partial<Record<TransformationMode, string>> = {
  GRAMMAR_ONLY: `You are a proofreader. Fix only grammar, spelling, punctuation and capitalisation. Do not change wording, meaning, order or length beyond what a correction requires.\n${NO_FABRICATION_RULES}`,
  IMPROVE_DESCRIPTION: `You are an editor for academic CVs. Improve clarity, flow and concision of the description while keeping every fact.\n${NO_FABRICATION_RULES}`,
  REWRITE_RESPONSIBILITIES: `You rewrite job or internship responsibilities as short lines, one per line, each starting with an action verb in the past tense (present tense if the role is current). Only restate what the input says; do not add metrics or outcomes.\n${NO_FABRICATION_RULES}`,
  GENERATE_ABOUT_ME: `You write a 3 to 4 sentence "About Me" profile for a student CV in the first person, using only the facts listed in the input. If the facts are too thin for a sentence, leave that sentence out rather than guessing.\n${NO_FABRICATION_RULES}`,
  PROGRAMME_FOCUS: `You adjust the emphasis of existing CV text so it is relevant to the target programme given as context. Reorder and reword only; the programme context is NOT a source of facts about the student and must not be claimed as experience.\n${NO_FABRICATION_RULES}`,
};

/** Numbers that appear in the output but not in the input (possible fabrication). */
export function findInventedNumbers(input: string, output: string): string[] {
  const known = new Set(extractNumbers(input).map((n) => n.replace(/\D/g, "")));
  return extractNumbers(output).filter((n) => !known.has(n.replace(/\D/g, "")));
}

// ---------------------------------------------------------------------------
// Prompt Builder
// ---------------------------------------------------------------------------

export function buildHinglishPrompt(text: string, fieldName?: string): { systemInstruction: string; prompt: string } {
  const contextNote = fieldName ? `Context field: ${fieldName}\n` : "";
  const prompt = `${contextNote}Convert the following text into natural, professional English while preserving every single fact exactly:

"""
${text.trim()}
"""`;

  return {
    systemInstruction: HINGLISH_SYSTEM_INSTRUCTION,
    prompt,
  };
}

// ---------------------------------------------------------------------------
// Fact Preservation & Sanitation Checks
// ---------------------------------------------------------------------------

/**
 * Extracts numeric tokens (e.g. 6.5, 2023, 88%, 12th, 3) from input text.
 */
export function extractNumbers(text: string): string[] {
  const matches = text.match(/\b\d+(?:\.\d+)?(?:%|th|st|nd|rd)?(?!\w)/gi);
  if (!matches) return [];
  // Return unique numeric tokens
  return Array.from(new Set(matches.map((m) => m.toLowerCase())));
}

/**
 * Common technical buzzwords frequently hallucinated by generative models.
 */
const COMMONLY_FABRICATED_TERMS = [
  "autocad",
  "python",
  "machine learning",
  "deep learning",
  "artificial intelligence",
  "tableau",
  "power bi",
  "powerbi",
  "aws",
  "docker",
  "kubernetes",
  "solidworks",
  "sql",
  "matlab",
];

export interface FactCheckResult {
  passed: boolean;
  missingNumbers: string[];
  fabricatedTerms: string[];
}

export function verifyFactPreservation(
  input: string,
  output: string,
  opts: { requireAllNumbers?: boolean; rejectInventedNumbers?: boolean } = {}
): FactCheckResult {
  const { requireAllNumbers = true, rejectInventedNumbers = false } = opts;
  const lowerInput = input.toLowerCase();
  const lowerOutput = output.toLowerCase();

  // 1. Check numbers
  const inputNumbers = extractNumbers(input);
  const missingNumbers: string[] = [];
  for (const num of inputNumbers) {
    // Normalise e.g. "12th" -> check either "12th" or "12" or "class 12"
    const rawDigits = num.replace(/\D/g, "");
    if (requireAllNumbers && !lowerOutput.includes(num) && (!rawDigits || !lowerOutput.includes(rawDigits))) {
      missingNumbers.push(num);
    }
  }
  if (rejectInventedNumbers) {
    missingNumbers.push(...findInventedNumbers(input, output).map((n) => `new:${n}`));
  }

  // 2. Check fabricated buzzwords
  const fabricatedTerms: string[] = [];
  for (const term of COMMONLY_FABRICATED_TERMS) {
    if (!lowerInput.includes(term) && lowerOutput.includes(term)) {
      fabricatedTerms.push(term);
    }
  }

  return {
    passed: missingNumbers.length === 0 && fabricatedTerms.length === 0,
    missingNumbers,
    fabricatedTerms,
  };
}

/**
 * Sanitizes output to remove unwanted quotes, markdown bold, or intro prefixes.
 */
export function cleanTransformedText(raw: string): string {
  let cleaned = raw.trim();

  // Remove leading/trailing quotation marks if wrapped completely
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'")) ||
    (cleaned.startsWith("“") && cleaned.endsWith("”"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  // Remove markdown bolding markers (**text** -> text)
  cleaned = cleaned.replace(/\*\*(.*?)\*\*/g, "$1");

  // Remove conversational preambles if the model accidentally included one
  cleaned = cleaned.replace(/^(Here is the (?:rewritten|converted|natural English) text:?\s*)/i, "");
  cleaned = cleaned.replace(/^(Rewritten English:?\s*)/i, "");
  cleaned = cleaned.replace(/^(Natural English:?\s*)/i, "");

  return cleaned.trim();
}

// ---------------------------------------------------------------------------
// Testing Hooks & Mock Handler
// ---------------------------------------------------------------------------

type MockTransformationHandler = (options: TransformTextOptions) => Promise<string | null>;
let mockHandler: MockTransformationHandler | null = null;

export function setMockTransformationHandler(handler: MockTransformationHandler | null): void {
  mockHandler = handler;
}

// ---------------------------------------------------------------------------
// Master Service Method
// ---------------------------------------------------------------------------

export async function transformText(options: TransformTextOptions): Promise<TransformTextResult> {
  const { text, mode = "HINGLISH_TO_ENGLISH", fieldName, context } = options;
  const isCvMode = CV_ASSIST_MODES.includes(mode);
  const factOpts = isCvMode
    ? { requireAllNumbers: mode !== "GENERATE_ABOUT_ME", rejectInventedNumbers: true }
    : {};

  // Validation
  const trimmed = text ? text.trim() : "";
  if (!trimmed || trimmed.length < 5) {
    return {
      success: false,
      transformedText: "",
      originalText: text || "",
      mode,
      error: {
        code: "INVALID_INPUT",
        message: "Input text must be at least 5 characters long.",
        statusCode: 400,
      },
    };
  }

  if (trimmed.length > 2500) {
    return {
      success: false,
      transformedText: "",
      originalText: text,
      mode,
      error: {
        code: "TEXT_TOO_LONG",
        message: "Input text exceeds maximum length of 2500 characters.",
        statusCode: 400,
      },
    };
  }

  try {
    // Check mock handler for deterministic unit tests
    if (mockHandler) {
      const mockOutput = await mockHandler(options);
      if (mockOutput !== null) {
        const factCheck = verifyFactPreservation(trimmed, mockOutput, factOpts);
        if (!factCheck.passed) {
          return {
            success: false,
            transformedText: "",
            originalText: text,
            mode,
            error: {
              code: "FACT_PRESERVATION_FAILED",
              message: `Transformation failed factual fidelity check. Missing: [${factCheck.missingNumbers.join(", ")}], Fabricated: [${factCheck.fabricatedTerms.join(", ")}]`,
              statusCode: 422,
            },
          };
        }
        return {
          success: true,
          transformedText: cleanTransformedText(mockOutput),
          originalText: text,
          mode,
          modelUsed: "mock-model",
        };
      }
    }

    // Assemble system instruction and prompt
    const systemInstruction =
      MODE_INSTRUCTIONS[mode] ??
      (mode === "REWRITE_NATURAL" ? REWRITE_NATURAL_SYSTEM_INSTRUCTION : HINGLISH_SYSTEM_INSTRUCTION);
    const prompt = isCvMode
      ? `${fieldName ? `Context field: ${fieldName}\n` : ""}${
          mode === "PROGRAMME_FOCUS" && context ? `Target programme (context only, not a fact source): ${context.slice(0, 200)}\n` : ""
        }Input text:\n"""\n${trimmed}\n"""`
      : buildHinglishPrompt(trimmed, fieldName).prompt;

    // Invoke the AI model with temperature: 0.2 for strict precision
    const aiRes: AiResult = await aiService.generate({
      systemInstruction,
      prompt,
      temperature: 0.2,
      maxOutputTokens: 1024,
      timeoutMs: 25000,
      minOutputLength: 5,
    });

    if (!aiRes.success) {
      return {
        success: false,
        transformedText: "",
        originalText: text,
        mode,
        error: {
          code: aiRes.error.code,
          message: aiRes.error.message,
          statusCode: aiRes.error.statusCode,
        },
      };
    }

    const cleaned = cleanTransformedText(aiRes.text);

    // Validate facts
    const factCheck = verifyFactPreservation(trimmed, cleaned, factOpts);
    if (!factCheck.passed) {
      return {
        success: false,
        transformedText: "",
        originalText: text,
        mode,
        error: {
          code: "FACT_PRESERVATION_FAILED",
          message: `Transformation failed factual fidelity check. Missing: [${factCheck.missingNumbers.join(", ")}], Fabricated: [${factCheck.fabricatedTerms.join(", ")}]`,
          statusCode: 422,
        },
      };
    }

    return {
      success: true,
      transformedText: cleaned,
      originalText: text,
      mode,
      modelUsed: aiRes.model,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Text transformation failed.";
    return {
      success: false,
      transformedText: "",
      originalText: text,
      mode,
      error: {
        code: "TRANSFORMATION_FAILED",
        message,
        statusCode: 500,
      },
    };
  }
}
