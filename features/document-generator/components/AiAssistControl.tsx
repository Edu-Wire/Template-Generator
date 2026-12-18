"use client";

/**
 * AI assistance for CV text fields.
 *
 * Guarantees:
 * - Nothing is written to the CV until the user presses Accept.
 * - The suggestion is shown next to the original and can be edited first.
 * - After Accept, Undo restores the exact previous value.
 * - If AI is unavailable the field keeps working; only an inline message is shown.
 * - The server rejects output containing numbers or well-known tools absent from the input.
 */

import { useCallback, useRef, useState } from "react";
import type { TransformationMode } from "@/services/ai/transforms/textTransformationService";

export interface AiAction {
  mode: TransformationMode;
  label: string;
}

export const AI_ACTIONS = {
  improve: { mode: "IMPROVE_DESCRIPTION", label: "Improve description" } as AiAction,
  grammar: { mode: "GRAMMAR_ONLY", label: "Fix grammar" } as AiAction,
  responsibilities: { mode: "REWRITE_RESPONSIBILITIES", label: "Rewrite responsibilities" } as AiAction,
  aboutMe: { mode: "GENERATE_ABOUT_ME", label: "Generate from profile facts" } as AiAction,
  programme: { mode: "PROGRAMME_FOCUS", label: "Tailor to programme" } as AiAction,
};

interface Props {
  fieldName: string;
  /** Current value of the field. */
  value: string;
  /** Called with the accepted text, or with the previous text on Undo. */
  onApply: (text: string) => void;
  actions: AiAction[];
  /**
   * Text sent to the model per action. Defaults to `value`. For About Me
   * generation this is a plain list of CV facts, never raw CRM payloads.
   */
  getSource?: (action: AiAction) => string;
  /** Programme / university the CV targets (context for "Tailor to programme"). */
  programmeContext?: string;
  /** Notified when an accepted suggestion lands (true) or is undone (false). */
  onAiChange?: (isAi: boolean) => void;
}

type Phase =
  | { kind: "idle" }
  | { kind: "loading"; action: AiAction }
  | { kind: "review"; action: AiAction; original: string; suggestion: string }
  | { kind: "error"; message: string }
  | { kind: "accepted"; previous: string };

export function AiAssistControl({ fieldName, value, onApply, actions, getSource, programmeContext, onAiChange }: Props) {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const abortRef = useRef<AbortController | null>(null);

  const run = useCallback(
    async (action: AiAction) => {
      const source = (getSource ? getSource(action) : value).trim();
      if (source.length < 5) {
        setPhase({ kind: "error", message: "Add a little more text or profile information first." });
        return;
      }
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setPhase({ kind: "loading", action });
      try {
        const res = await fetch("/api/ai/transform-text", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: ctrl.signal,
          body: JSON.stringify({ text: source, mode: action.mode, fieldName, context: programmeContext }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) {
          setPhase({
            kind: "error",
            message: json?.error?.message || "AI assistance is unavailable. Your text has not been changed.",
          });
          return;
        }
        setPhase({ kind: "review", action, original: value, suggestion: json.transformedText });
      } catch (e) {
        if ((e as Error)?.name === "AbortError") return;
        setPhase({ kind: "error", message: "AI assistance is unavailable. Your text has not been changed." });
      }
    },
    [fieldName, getSource, programmeContext, value]
  );

  const accept = (previous: string, text: string) => {
    onApply(text);
    onAiChange?.(true);
    setPhase({ kind: "accepted", previous });
  };
  const undo = (previous: string) => {
    onApply(previous);
    onAiChange?.(false);
    setPhase({ kind: "idle" });
  };
  const reject = () => {
    abortRef.current?.abort();
    setPhase({ kind: "idle" });
  };

  return (
    <div className="space-y-2 mt-1.5" data-testid={`ai-assist-${fieldName}`}>
      {(phase.kind === "idle" || phase.kind === "loading" || phase.kind === "accepted") && (
        <div className="flex flex-wrap items-center gap-1.5">
          {actions.map((a) => (
            <button
              key={a.mode}
              type="button"
              disabled={phase.kind === "loading"}
              onClick={() => run(a)}
              className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-1 rounded-md border text-indigo-700 bg-indigo-50/80 hover:bg-indigo-100/90 border-indigo-200/90 cursor-pointer disabled:opacity-60 disabled:cursor-wait"
            >
              <span aria-hidden>✨</span>
              {phase.kind === "loading" && phase.action.mode === a.mode ? "Working…" : a.label}
            </button>
          ))}
          {phase.kind === "accepted" && (
            <>
              <span className="text-[11px] text-emerald-700">AI suggestion applied.</span>
              <button
                type="button"
                onClick={() => undo(phase.previous)}
                className="text-[11px] font-semibold text-slate-700 underline cursor-pointer"
              >
                Undo
              </button>
            </>
          )}
        </div>
      )}

      {phase.kind === "review" && (
        <div className="p-3 rounded-xl border border-indigo-200 bg-indigo-50/60 space-y-2" role="group" aria-label="Review AI suggestion">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <div>
              <p className="font-semibold text-slate-600 mb-1">Current</p>
              <p className="whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-2 text-slate-700 min-h-[3rem]">
                {phase.original || <span className="italic text-slate-400">(empty)</span>}
              </p>
            </div>
            <div>
              <p className="font-semibold text-indigo-800 mb-1">Suggested · {phase.action.label}</p>
              <textarea
                aria-label="Suggested text"
                value={phase.suggestion}
                onChange={(e) => setPhase({ ...phase, suggestion: e.target.value })}
                rows={5}
                className="w-full rounded-lg border border-indigo-200 bg-white p-2 text-slate-800"
              />
            </div>
          </div>
          <p className="text-[10px] text-slate-500">
            Check every fact before accepting. Suggestions may only use information already in your CV.
          </p>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => accept(phase.original, phase.suggestion)} className="text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 px-3 py-1.5 rounded-lg cursor-pointer">
              Accept
            </button>
            <button type="button" onClick={() => run(phase.action)} className="text-xs font-medium text-slate-700 bg-white border border-slate-200 px-2.5 py-1.5 rounded-lg cursor-pointer">
              Try again
            </button>
            <button type="button" onClick={reject} className="text-xs font-medium text-slate-600 px-2.5 py-1.5 rounded-lg hover:bg-white/60 cursor-pointer">
              Reject
            </button>
          </div>
        </div>
      )}

      {phase.kind === "error" && (
        <div className="p-2.5 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-800 flex items-start justify-between gap-3" role="alert">
          <span>{phase.message}</span>
          <button type="button" onClick={() => setPhase({ kind: "idle" })} className="underline shrink-0 cursor-pointer">
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}
