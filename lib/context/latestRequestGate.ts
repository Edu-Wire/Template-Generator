/**
 * lib/context/latestRequestGate.ts
 *
 * Guards "select student" style async loads against races:
 *   - only the newest request is "current"; starting a new one aborts the previous fetch
 *   - a response may be applied only while its request is still current
 *   - a CRM snapshot may be applied only if it belongs to the student that was requested
 */

export interface GateRequest {
  key: string;
  signal: AbortSignal;
  /** True while this request is still the newest one (not superseded or cancelled). */
  isCurrent: () => boolean;
}

export interface LatestRequestGate {
  /** Starts a request for `key`, aborting any previous one. */
  begin: (key: string) => GateRequest;
  /** Aborts and forgets the in-flight request (e.g. clearing the selection). */
  cancel: () => void;
}

export function createLatestRequestGate(): LatestRequestGate {
  let active: { key: string; controller: AbortController } | null = null;
  return {
    begin(key) {
      active?.controller.abort();
      const entry = { key, controller: new AbortController() };
      active = entry;
      return { key, signal: entry.controller.signal, isCurrent: () => active === entry };
    },
    cancel() {
      active?.controller.abort();
      active = null;
    },
  };
}

/** True when a CRM snapshot belongs to `requestedId` (or carries no id to contradict it). */
export function snapshotMatchesStudent(
  snapshot: { student?: { _id?: string } } | null | undefined,
  requestedId: string
): boolean {
  const returned = snapshot?.student?._id;
  if (!returned) return true;
  return returned.trim().toLowerCase() === requestedId.trim().toLowerCase();
}
