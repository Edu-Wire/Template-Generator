/**
 * features/sop-generator/components/MasterDocumentModal.tsx
 *
 * Generates a complete University SOP, Visa SOP or Cover Letter from the master prompt.
 * Two controls: document type and word limit. The result is shown with the "Counsellor notes"
 * (missing details) in a separate box that is never part of the document.
 */

"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import type { StudentDocumentContext } from "../types/sop-generator";
import {
  MASTER_DOCUMENT_OPTIONS,
  MAX_WORD_LIMIT,
  MIN_WORD_LIMIT,
  WORD_LIMIT_PRESETS,
  defaultWordLimitLabel,
  parseWordLimit,
  type GenerateMasterDocumentResponse,
  type GenerateMasterDocumentSuccess,
  type MasterDocumentType,
} from "../lib/masterDocumentOptions";
import {
  blockingQualityIssues,
  validateDocumentQuality,
} from "@/services/ai/validators/masterQualityValidator";
import {
  buildSopLetter,
  sopLetterToExportSections,
  sopLetterToText,
} from "../lib/formatSopLetter";

interface MasterDocumentModalProps {
  isOpen: boolean;
  onClose: () => void;
  context: StudentDocumentContext;
  studentId?: string;
  programId?: string;
  /** True while the academic alignment guard blocks AI generation for this student. */
  isGenerationBlocked?: boolean;
  generationBlockedReason?: string;
  /**
   * Puts a University SOP into the workspace's SOP sections, so the workspace preview and its
   * PDF and Word downloads use it. Receives the body paragraphs and the Counsellor notes.
   */
  onApplyToWorkspace?: (paragraphs: string[]) => void;
}

function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

export function MasterDocumentModal({
  isOpen,
  onClose,
  context,
  studentId,
  programId,
  isGenerationBlocked = false,
  generationBlockedReason,
  onApplyToWorkspace,
}: MasterDocumentModalProps) {
  const [documentType, setDocumentType] = useState<MasterDocumentType>("UNIVERSITY_SOP");
  const [wordLimitText, setWordLimitText] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<string[]>([]);
  const [result, setResult] = useState<GenerateMasterDocumentSuccess | null>(null);
  const [documentText, setDocumentText] = useState("");
  const [copied, setCopied] = useState(false);
  // University SOPs are shown in the approved letter layout; "edit" shows the plain text box.
  const [viewMode, setViewMode] = useState<"letter" | "edit">("letter");
  const [exporting, setExporting] = useState<"pdf" | "docx" | null>(null);

  const titleId = useId();
  const limitId = useId();
  const limitHelpId = useId();
  const limitErrorId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);

  // Close on Escape and focus the close button when the dialog opens.
  useEffect(() => {
    if (!isOpen) return;
    closeRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const limit = parseWordLimit(wordLimitText);
  const limitError = limit.ok ? null : limit.message;
  const country = context.destination?.country;
  const canGenerate = !isGenerating && !isGenerationBlocked && limit.ok;
  const documentWords = countWords(documentText);

  const isSopLetter = result?.documentType === "UNIVERSITY_SOP";
  const showLetter = isSopLetter && viewMode === "letter";
  const studentName = context.student?.fullName ?? "";
  const letter = isSopLetter ? buildSopLetter(documentText, studentName) : null;

  // Re-checked on every edit with the same rules the server used. Blocking issues stop export.
  const qualityIssues = result ? validateDocumentQuality(documentText, result.qualityContext ?? {}) : [];
  const exportBlockers = blockingQualityIssues(qualityIssues);
  const exportBlocked = exportBlockers.length > 0;

  async function handleExport(kind: "pdf" | "docx") {
    if (!letter) return;
    setExporting(kind);
    setError(null);
    try {
      const res = await fetch(`/api/export/${kind}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId: studentId || undefined,
          title: "Statement of Purpose",
          studentName,
          documentType: "UNIVERSITY_SOP",
          sections: sopLetterToExportSections(letter),
          maxPages: 3,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(
          (typeof data?.error === "string" ? data.error : data?.error?.message) ||
            `Export failed (${res.status}).`
        );
      }
      const blob = await res.blob();
      const safeName = (studentName || "Student").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${safeName || "Student"}_University_SOP.${kind}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed.");
    } finally {
      setExporting(null);
    }
  }

  async function handleGenerate() {
    if (!limit.ok) return;
    setIsGenerating(true);
    setError(null);
    setErrorDetails([]);
    setResult(null);
    setCopied(false);
    setViewMode("letter");
    try {
      const res = await fetch("/api/sop/generate-document", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId: studentId || undefined,
          programId: programId || undefined,
          context,
          documentType,
          wordLimit: limit.value,
        }),
      });
      const data = (await res.json()) as GenerateMasterDocumentResponse;
      if (res.ok && data.success) {
        setResult(data);
        setDocumentText(data.document);
      } else if (!data.success) {
        setError(data.error?.message || "Failed to generate the document.");
        setErrorDetails((data.error?.conflicts ?? []).map((c) => c.message));
      } else {
        setError("Failed to generate the document.");
      }
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setIsGenerating(false);
    }
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(letter ? sopLetterToText(letter) : documentText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Copy failed. Select the text and copy it manually.");
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4"
    >
      <div className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-3xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 id={titleId} className="text-sm font-semibold text-slate-800">
            Full AI Document
          </h3>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors text-sm cursor-pointer"
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {/* Document type */}
          <fieldset>
            <legend className="text-xs font-semibold text-slate-700 mb-2">Document type</legend>
            <div role="radiogroup" className="grid gap-2 sm:grid-cols-3">
              {MASTER_DOCUMENT_OPTIONS.map((opt) => {
                const selected = documentType === opt.value;
                return (
                  <label
                    key={opt.value}
                    className={`rounded-lg border p-3 text-left cursor-pointer transition-colors ${
                      selected
                        ? "border-slate-900 bg-slate-50 ring-1 ring-slate-900"
                        : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="radio"
                      name="master-document-type"
                      value={opt.value}
                      checked={selected}
                      onChange={() => setDocumentType(opt.value)}
                      className="sr-only"
                      id={`master-doc-type-${opt.value}`}
                    />
                    <span className="block text-xs font-semibold text-slate-900">{opt.label}</span>
                    <span className="block text-[11px] text-slate-500 mt-0.5 leading-snug">
                      {opt.description}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {/* Word limit */}
          <div>
            <label htmlFor={limitId} className="text-xs font-semibold text-slate-700">
              Word limit <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <input
                id={limitId}
                type="text"
                inputMode="numeric"
                value={wordLimitText}
                onChange={(e) => setWordLimitText(e.target.value)}
                placeholder={defaultWordLimitLabel(documentType, country)}
                aria-invalid={Boolean(limitError)}
                aria-describedby={`${limitHelpId}${limitError ? ` ${limitErrorId}` : ""}`}
                className={`h-8 w-44 rounded-lg border px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none ${
                  limitError ? "border-rose-400 focus:border-rose-500" : "border-slate-200 focus:border-slate-800"
                }`}
              />
              {WORD_LIMIT_PRESETS.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setWordLimitText(String(n))}
                  className={`h-7 px-2.5 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                    wordLimitText.trim() === String(n)
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {n}
                </button>
              ))}
              {wordLimitText && (
                <button
                  type="button"
                  onClick={() => setWordLimitText("")}
                  className="text-[11px] text-slate-500 hover:text-slate-800 underline cursor-pointer"
                >
                  Use default
                </button>
              )}
            </div>
            <p id={limitHelpId} className="mt-1 text-[11px] text-slate-500">
              {MIN_WORD_LIMIT} to {MAX_WORD_LIMIT} words. At 300 or fewer the letter is four short
              paragraphs with no headings. Leave blank for the default length.
            </p>
            {limitError && (
              <p id={limitErrorId} role="alert" className="mt-1 text-[11px] text-rose-600">
                {limitError}
              </p>
            )}
          </div>

          {isGenerationBlocked && (
            <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {generationBlockedReason ||
                "AI generation is blocked until the academic mismatch is confirmed."}
            </div>
          )}

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleGenerate}
              disabled={!canGenerate}
              className="h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {isGenerating ? "Generating…" : result ? "Regenerate" : "Generate document"}
            </button>
            {isGenerating && (
              <span className="text-[11px] text-slate-500" role="status">
                This can take up to a minute for a long visa SOP.
              </span>
            )}
          </div>

          {error && (
            <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              <p className="font-medium">{error}</p>
              {errorDetails.length > 0 && (
                <ul className="mt-1 list-disc pl-4 space-y-0.5">
                  {errorDetails.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Result */}
          {result && (
            <div className="space-y-4">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label htmlFor={`${limitId}-doc`} className="text-xs font-semibold text-slate-700">
                    {showLetter ? "Letter" : "Document"}{" "}
                    <span className="font-normal text-slate-400">({documentWords} words)</span>
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isSopLetter && (
                      <button
                        type="button"
                        onClick={() => setViewMode(showLetter ? "edit" : "letter")}
                        className="h-7 px-2.5 rounded-md border border-slate-200 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        {showLetter ? "Edit text" : "Show letter"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleCopy}
                      className="h-7 px-2.5 rounded-md border border-slate-200 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      {copied ? "Copied" : "Copy"}
                    </button>
                    {isSopLetter && onApplyToWorkspace && (
                      <button
                        type="button"
                        onClick={() => {
                          if (letter && result) {
                            onApplyToWorkspace(letter.paragraphs);
                            onClose();
                          }
                        }}
                        disabled={exportBlocked || !letter || letter.paragraphs.length === 0}
                        className="h-7 px-2.5 rounded-md bg-[#096491] text-white text-[11px] font-semibold hover:bg-[#074f74] disabled:opacity-50 cursor-pointer"
                        title="Replace the University SOP in the workspace with this letter"
                      >
                        Use in SOP workspace
                      </button>
                    )}
                    {isSopLetter && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleExport("pdf")}
                          disabled={exportBlocked || exporting !== null || !letter || letter.paragraphs.length === 0}
                          className="h-7 px-2.5 rounded-md bg-slate-900 text-white text-[11px] font-semibold hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                        >
                          {exporting === "pdf" ? "Preparing PDF…" : "Download PDF"}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExport("docx")}
                          disabled={exportBlocked || exporting !== null || !letter || letter.paragraphs.length === 0}
                          className="h-7 px-2.5 rounded-md border border-slate-200 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                        >
                          {exporting === "docx" ? "Preparing Word…" : "Download Word"}
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {showLetter && letter ? (
                  <div
                    id={`${limitId}-doc`}
                    className="rounded-lg border border-slate-300 bg-white shadow-sm overflow-hidden"
                  >
                    {/* Approved SOP layout: same as the PDF and Word export */}
                    <div
                      className="mx-auto max-w-[720px] px-10 py-9 text-[13px] text-[#111827]"
                      style={{ fontFamily: "Arial, Helvetica, sans-serif", lineHeight: 1.45 }}
                    >
                      <div
                        className="text-center font-bold underline mb-5"
                        style={{ fontFamily: "'Times New Roman', Times, serif", fontSize: "16px" }}
                      >
                        {letter.title}
                      </div>
                      <p className="mb-3 text-left">{letter.salutation}</p>
                      {letter.paragraphs.map((p, i) => (
                        <p key={i} className="mb-3 text-justify">
                          {p}
                        </p>
                      ))}
                      <p className="mt-4 text-left">
                        {letter.closing}
                        {letter.signerName && (
                          <>
                            <br />
                            <strong>{letter.signerName}</strong>
                          </>
                        )}
                      </p>
                    </div>
                  </div>
                ) : (
                  <textarea
                    id={`${limitId}-doc`}
                    value={documentText}
                    onChange={(e) => setDocumentText(e.target.value)}
                    rows={16}
                    className="w-full rounded-lg border border-slate-200 p-3 text-xs leading-relaxed text-slate-900 focus:outline-none focus:border-slate-800"
                  />
                )}
              </div>

              {exportBlocked && (
                <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5">
                  <h4 className="text-xs font-semibold text-rose-900">
                    Export is blocked until these are fixed
                  </h4>
                  <ul className="mt-1 list-disc pl-4 space-y-0.5 text-xs text-rose-900">
                    {exportBlockers.map((i, idx) => (
                      <li key={idx}>{i.message}</li>
                    ))}
                  </ul>
                  <p className="mt-1 text-[11px] text-rose-800">
                    Edit the text above. The check runs again as you type.
                  </p>
                </div>
              )}

              {result.warnings.length > 0 && (
                <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-500">
                  {result.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
