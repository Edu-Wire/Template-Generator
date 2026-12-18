/**
 * features/document-generator/lib/resumeDraftStorage.ts
 *
 * LocalStorage persistence service for Resume Builder (Europass CV) drafts.
 * Handles saving, retrieving, updating, and deleting draft sessions locally.
 * Safe for Next.js SSR / client boundary.
 */

import type { ResumeDraftRecord } from "../types/draft";
import { generateId } from "@/lib/generateId";

const RESUME_DRAFTS_STORAGE_KEY = "resume_saved_drafts_v1";

/**
 * Returns all saved resume drafts ordered by most recently saved first.
 */
export function getAllResumeDrafts(): ResumeDraftRecord[] {
  if (typeof window === "undefined") return [];

  try {
    const raw = window.localStorage.getItem(RESUME_DRAFTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return (parsed as ResumeDraftRecord[]).sort(
      (a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime()
    );
  } catch (err) {
    console.error("[resumeDraftStorage] Error reading drafts from localStorage:", err);
    return [];
  }
}

/**
 * Retrieves a single resume draft by its unique ID.
 */
export function getResumeDraftById(id: string): ResumeDraftRecord | null {
  const drafts = getAllResumeDrafts();
  return drafts.find((d) => d.id === id) ?? null;
}

/**
 * Retrieves the most recently saved resume draft, or null if none exist.
 */
export function getLatestResumeDraft(): ResumeDraftRecord | null {
  const drafts = getAllResumeDrafts();
  return drafts.length > 0 ? drafts[0] : null;
}

type DraftInput = Omit<ResumeDraftRecord, "id" | "savedAt"> & { id?: string };

/**
 * Draft ids are opaque and never derived from the student's name (two students can share a
 * name). Scope to a student/application via the `studentId` and `programId` fields.
 */
export function createDraftId(): string {
  return `resume-${generateId()}`;
}

/**
 * Writes a draft to localStorage only (synchronous, no network).
 * Returns the saved record.
 */
export function saveResumeDraftLocal(draftInput: DraftInput): ResumeDraftRecord {
  if (typeof window === "undefined") {
    throw new Error("Cannot save resume draft outside of browser environment");
  }

  const drafts = getAllResumeDrafts();
  const record: ResumeDraftRecord = {
    ...draftInput,
    id: draftInput.id || createDraftId(),
    savedAt: new Date().toISOString(),
  };

  const existingIndex = drafts.findIndex((d) => d.id === record.id);
  const updatedDrafts =
    existingIndex >= 0
      ? drafts.map((d, i) => (i === existingIndex ? record : d))
      : [record, ...drafts];

  try {
    window.localStorage.setItem(RESUME_DRAFTS_STORAGE_KEY, JSON.stringify(updatedDrafts));
  } catch (err) {
    console.error("[resumeDraftStorage] Error saving draft to localStorage:", err);
    throw err;
  }
  return record;
}

export type DraftServerStatus = "saved" | "failed";

export interface VerifiedDraftSave {
  record: ResumeDraftRecord;
  /** "saved" only when the server confirmed persistence. Local success alone is "failed". */
  serverStatus: DraftServerStatus;
  error?: string;
}

/** POSTs a draft and resolves only on a confirmed server write. */
export async function syncDraftToServer(
  record: ResumeDraftRecord,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await fetchImpl("/api/resume/drafts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(record),
    });
    const json = (await res.json().catch(() => null)) as { success?: boolean } | null;
    if (!res.ok || !json?.success) {
      return { ok: false, error: res.status === 401 || res.status === 403 ? "Not authorised to save this draft." : "The server could not save the draft." };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Network error — the draft was kept locally only." };
  }
}

/**
 * Saves locally and waits for the server. Callers must only show "Saved" when
 * `serverStatus === "saved"`; otherwise surface the failure and offer a retry.
 */
export async function saveResumeDraftVerified(
  draftInput: DraftInput,
  fetchImpl: typeof fetch = fetch
): Promise<VerifiedDraftSave> {
  const record = saveResumeDraftLocal(draftInput);
  const result = await syncDraftToServer(record, fetchImpl);
  return result.ok
    ? { record, serverStatus: "saved" }
    : { record, serverStatus: "failed", error: result.error };
}

/**
 * Legacy API: local save plus fire-and-forget server sync. Does NOT guarantee server
 * persistence — prefer saveResumeDraftVerified.
 */
export function saveResumeDraft(draftInput: DraftInput): ResumeDraftRecord {
  const record = saveResumeDraftLocal(draftInput);
  void syncDraftToServer(record).then((r) => {
    if (!r.ok) console.warn("[resumeDraftStorage] Background MongoDB sync failed.");
  });
  return record;
}

/**
 * Local drafts scoped to one student (and optionally one application).
 * Matching is by stable ids only — never by name.
 */
export function findLocalDraftsForStudent(studentId: string, programId?: string | null): ResumeDraftRecord[] {
  if (!studentId) return [];
  return getAllResumeDrafts().filter(
    (d) => d.studentId === studentId && (!programId || !d.programId || d.programId === programId)
  );
}

/**
 * Deletes a resume draft by ID.
 */
export function deleteResumeDraft(id: string): void {
  if (typeof window === "undefined") return;

  try {
    const drafts = getAllResumeDrafts().filter((d) => d.id !== id);
    window.localStorage.setItem(
      RESUME_DRAFTS_STORAGE_KEY,
      JSON.stringify(drafts)
    );
  } catch (err) {
    console.error("[resumeDraftStorage] Error deleting draft from localStorage:", err);
  }
}

/**
 * Clears all resume drafts from localStorage.
 */
export function clearAllResumeDrafts(): void {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.removeItem(RESUME_DRAFTS_STORAGE_KEY);
  } catch (err) {
    console.error("[resumeDraftStorage] Error clearing drafts from localStorage:", err);
  }
}
