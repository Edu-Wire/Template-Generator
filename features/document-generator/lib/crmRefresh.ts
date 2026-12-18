/**
 * features/document-generator/lib/crmRefresh.ts
 *
 * "Refresh from CRM" for Europass CV drafts — pure functions, no I/O.
 *
 * Three-way comparison per field:
 *   baseline = the CRM value captured when the CV was generated / last refreshed
 *   current  = what the CV holds now (may have been edited by the counsellor)
 *   latest   = the value in the freshly fetched CRM snapshot
 *
 *   latest == baseline            -> CRM did not change: nothing to do
 *   latest != baseline, current == baseline -> untouched field: safe auto-update
 *   latest != baseline, current == latest   -> already identical: just advance baseline
 *   latest != baseline, current != baseline -> CONFLICT: counsellor chooses
 *
 * Counsellor edits are never overwritten silently, and nothing here writes to the CRM.
 */

import type { DocumentData } from "@/types";

/** List sections that carry CRM-sourced entries, matched by stable entry id. */
const CRM_LIST_SECTIONS = ["education", "employment", "internships", "achievements", "certifications"] as const;
type CrmListSection = (typeof CRM_LIST_SECTIONS)[number];

const PERSONAL_PREFIX = "personal.";

export interface RefreshConflict {
  /** Dot-path, e.g. "personal.email" or "education.<entryId>.institution". */
  path: string;
  /** Human-readable field name, e.g. "Email" or "Education: Institution". */
  label: string;
  currentValue: string;
  crmValue: string;
}

export interface RefreshAutoUpdate {
  path: string;
  label: string;
  from: string;
  to: string;
}

export interface RefreshPlan {
  autoUpdates: RefreshAutoUpdate[];
  conflicts: RefreshConflict[];
  /** Entries present in the latest CRM data but not in the CV or the baseline. */
  newEntries: Array<{ section: CrmListSection; id: string }>;
  /** True when nothing changed in the CRM relative to the baseline. */
  isUpToDate: boolean;
}

export type ConflictResolution = "keep-cv" | "use-crm";

// ---------------------------------------------------------------------------
// Flattening
// ---------------------------------------------------------------------------

const str = (v: unknown): string | undefined =>
  typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : undefined;

/** Flattens the CRM-sourced scalar fields of a document into dot-path -> string. */
export function flattenCrmFields(data: DocumentData | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!data) return out;

  for (const [k, v] of Object.entries(data.personal ?? {})) {
    const s = str(v);
    // Photo data-URIs / crop objects are not diffed field-by-field.
    if (s !== undefined && s !== "" && k !== "photoSourceUrl" && !s.startsWith("data:")) {
      out[`${PERSONAL_PREFIX}${k}`] = s;
    }
  }

  for (const section of CRM_LIST_SECTIONS) {
    const entries = (data[section] ?? []) as unknown as Array<Record<string, unknown>>;
    for (const entry of entries) {
      const id = str(entry.id);
      if (!id) continue;
      for (const [k, v] of Object.entries(entry)) {
        if (k === "id" || k === "hideHeader") continue;
        const s = str(v);
        if (s !== undefined && s !== "") out[`${section}.${id}.${k}`] = s;
      }
    }
  }
  return out;
}

/** Baseline to store with a CV that was just generated from CRM data. */
export function captureCrmBaseline(crmData: DocumentData): Record<string, string> {
  return flattenCrmFields(crmData);
}

function labelFor(path: string): string {
  const parts = path.split(".");
  const field = parts[parts.length - 1].replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());
  if (parts[0] === "personal") return field;
  const section = parts[0].replace(/^./, (c) => c.toUpperCase());
  return `${section}: ${field}`;
}

// ---------------------------------------------------------------------------
// Planning
// ---------------------------------------------------------------------------

export function planCrmRefresh(current: DocumentData, latestCrm: DocumentData): RefreshPlan {
  const baseline = current.meta?.crmBaseline ?? {};
  const cur = flattenCrmFields(current);
  const latest = flattenCrmFields(latestCrm);

  const autoUpdates: RefreshAutoUpdate[] = [];
  const conflicts: RefreshConflict[] = [];
  const newEntries: RefreshPlan["newEntries"] = [];

  const paths = new Set([...Object.keys(latest), ...Object.keys(baseline)]);
  for (const path of paths) {
    const b = baseline[path];
    const l = latest[path];
    const c = cur[path];
    if (l === undefined) continue; // CRM no longer has a value: keep the CV as it is
    if (l === b) continue; // CRM unchanged since baseline
    if (c === l) continue; // CV already holds the latest value
    if (c === undefined || c === b) {
      // Untouched (or empty) in the CV -> safe to take the CRM value
      autoUpdates.push({ path, label: labelFor(path), from: c ?? "", to: l });
    } else {
      conflicts.push({ path, label: labelFor(path), currentValue: c, crmValue: l });
    }
  }

  for (const section of CRM_LIST_SECTIONS) {
    const have = new Set(((current[section] ?? []) as Array<{ id: string }>).map((e) => e.id));
    const hadBefore = new Set(
      Object.keys(baseline)
        .filter((p) => p.startsWith(`${section}.`))
        .map((p) => p.split(".")[1])
    );
    for (const e of (latestCrm[section] ?? []) as Array<{ id: string }>) {
      if (!have.has(e.id) && !hadBefore.has(e.id)) newEntries.push({ section, id: e.id });
    }
  }

  return {
    autoUpdates,
    conflicts,
    newEntries,
    isUpToDate: autoUpdates.length === 0 && conflicts.length === 0 && newEntries.length === 0,
  };
}

// ---------------------------------------------------------------------------
// Applying
// ---------------------------------------------------------------------------

function setPath(data: DocumentData, path: string, value: string): void {
  const parts = path.split(".");
  if (parts[0] === "personal") {
    data.personal = { ...(data.personal ?? {}), [parts.slice(1).join(".")]: value };
    return;
  }
  const section = parts[0] as CrmListSection;
  const id = parts[1];
  const field = parts.slice(2).join(".");
  const list = ((data[section] ?? []) as unknown as Array<Record<string, unknown>>).map((e) =>
    e.id === id ? { ...e, [field]: value } : e
  );
  (data as unknown as Record<string, unknown>)[section] = list;
}

/**
 * Applies a refresh plan. Safe auto-updates and new CRM entries are applied; conflicts take
 * the counsellor's resolution and default to keeping the CV value when unresolved.
 * The baseline is advanced to the latest CRM values for every path that was resolved
 * (including "keep-cv", so the same conflict is not re-raised until the CRM changes again).
 */
export function applyCrmRefresh(
  current: DocumentData,
  latestCrm: DocumentData,
  plan: RefreshPlan,
  resolutions: Record<string, ConflictResolution> = {},
  now: Date = new Date()
): DocumentData {
  const next: DocumentData = JSON.parse(JSON.stringify(current));
  const latestFlat = flattenCrmFields(latestCrm);
  const baseline: Record<string, string> = { ...(next.meta?.crmBaseline ?? {}) };
  const sources = { ...(next.meta?.fieldSource ?? {}) };

  for (const u of plan.autoUpdates) {
    setPath(next, u.path, u.to);
    baseline[u.path] = u.to;
    sources[u.path] = "crm";
  }

  for (const c of plan.conflicts) {
    if ((resolutions[c.path] ?? "keep-cv") === "use-crm") {
      setPath(next, c.path, c.crmValue);
      sources[c.path] = "crm";
    }
    baseline[c.path] = c.crmValue;
  }

  for (const { section, id } of plan.newEntries) {
    const entry = ((latestCrm[section] ?? []) as Array<{ id: string }>).find((e) => e.id === id);
    if (!entry) continue;
    const list = ((next[section] ?? []) as unknown as Array<{ id: string }>).slice();
    list.push(JSON.parse(JSON.stringify(entry)));
    (next as unknown as Record<string, unknown>)[section] = list;
    for (const [p, v] of Object.entries(latestFlat)) {
      if (p.startsWith(`${section}.${id}.`)) {
        baseline[p] = v;
        sources[p] = "crm";
      }
    }
  }

  next.meta = {
    ...(next.meta ?? {}),
    crmBaseline: baseline,
    fieldSource: sources,
    crmSyncedAt: now.toISOString(),
  };
  return next;
}
