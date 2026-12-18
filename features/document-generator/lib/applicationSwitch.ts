/**
 * features/document-generator/lib/applicationSwitch.ts
 *
 * Orchestration for switching between a student's applications (programmes)
 * in the CV editor. Pure and dependency-injected so it can be tested without React.
 *
 * Rules (see runApplicationSwitch):
 *  1. The application being left is saved first, and the save result is verified.
 *  2. If the save fails the editor is left untouched and the user chooses retry / discard / stay.
 *  3. The destination application's own draft is restored if it exists.
 *  4. Otherwise a fresh CV is initialised from the CRM baseline. Nothing (About Me, AI text,
 *     hidden sections, edits) is ever carried from one application to another.
 *  5. A newer switch supersedes an older one; stale async results are dropped.
 */

export interface DraftLike {
  id: string;
  studentId?: string | null;
  programId?: string | null;
  savedAt: string;
}

/** Latest draft saved for exactly this (student, application) pair. */
export function pickDraftForApplication<T extends DraftLike>(
  drafts: readonly T[],
  studentId: string,
  programId: string | null
): T | undefined {
  return drafts
    .filter((d) => d.studentId === studentId && (d.programId ?? null) === (programId ?? null))
    .sort((a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime())[0];
}

/** Monotonic token: only the most recent operation may apply its result. */
export function createSwitchGate() {
  let current = 0;
  return {
    begin: () => ++current,
    isCurrent: (token: number) => token === current,
    /** Invalidate every in-flight operation (e.g. the student changed). */
    invalidate: () => {
      current++;
    },
  };
}

export type SaveFailureChoice = "retry" | "discard" | "stay";

export interface SwitchDeps<D extends DraftLike> {
  /** True when the current application has edits that are not safely persisted. */
  isDirty: () => boolean;
  /** Persist the current application. `ok` must reflect a verified server save. */
  save: () => Promise<{ ok: boolean; error?: string }>;
  /** Ask the user what to do after a failed save. */
  onSaveFailed: (error: string | undefined) => Promise<SaveFailureChoice>;
  /** Existing draft for the destination application, if any. */
  findDestinationDraft: () => Promise<D | undefined>;
  restore: (draft: D) => void;
  initFresh: () => void;
  /** False once a newer switch (or a student change) has started. */
  isCurrent: () => boolean;
}

export type SwitchOutcome =
  | { status: "restored"; draftId: string }
  | { status: "fresh" }
  | { status: "stayed" }
  | { status: "superseded" };

export async function runApplicationSwitch<D extends DraftLike>(deps: SwitchDeps<D>): Promise<SwitchOutcome> {
  if (deps.isDirty()) {
    // Loop so "retry" can try again; leaves only on success, discard or stay.
    for (;;) {
      const res = await deps.save();
      if (!deps.isCurrent()) return { status: "superseded" };
      if (res.ok) break;
      const choice = await deps.onSaveFailed(res.error);
      if (!deps.isCurrent()) return { status: "superseded" };
      if (choice === "stay") return { status: "stayed" };
      if (choice === "discard") {
        break;
      }
    }
  }

  const destination = await deps.findDestinationDraft();
  if (!deps.isCurrent()) return { status: "superseded" };

  if (destination) {
    deps.restore(destination);
    return { status: "restored", draftId: destination.id };
  }
  deps.initFresh();
  return { status: "fresh" };
}
