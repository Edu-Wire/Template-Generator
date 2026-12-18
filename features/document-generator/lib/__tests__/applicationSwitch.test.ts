import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createSwitchGate,
  pickDraftForApplication,
  runApplicationSwitch,
  type DraftLike,
  type SwitchDeps,
} from "../applicationSwitch";

const d = (id: string, programId: string | null, savedAt: string, studentId = "S1"): DraftLike => ({ id, studentId, programId, savedAt });

function harness(over: Partial<SwitchDeps<DraftLike>> = {}) {
  const log: string[] = [];
  const deps: SwitchDeps<DraftLike> = {
    isDirty: () => true,
    save: async () => (log.push("save"), { ok: true }),
    onSaveFailed: async () => (log.push("ask"), "stay"),
    findDestinationDraft: async () => undefined,
    restore: (x) => log.push("restore:" + x.id),
    initFresh: () => log.push("fresh"),
    isCurrent: () => true,
    ...over,
  };
  return { log, deps };
}

describe("pickDraftForApplication", () => {
  it("matches student and application exactly, newest first, never by name", () => {
    const drafts = [d("a", "P1", "2026-01-01"), d("b", "P2", "2026-01-02"), d("c", "P2", "2026-01-03"), d("x", "P2", "2026-02-01", "S2")];
    assert.equal(pickDraftForApplication(drafts, "S1", "P2")?.id, "c");
    assert.equal(pickDraftForApplication(drafts, "S1", "P3"), undefined);
    assert.equal(pickDraftForApplication(drafts, "S1", null), undefined);
  });
});

describe("runApplicationSwitch", () => {
  it("saved switch: saves, then restores the destination draft", async () => {
    const { log, deps } = harness({ findDestinationDraft: async () => d("dest", "P2", "2026-01-01") });
    assert.deepEqual(await runApplicationSwitch(deps), { status: "restored", draftId: "dest" });
    assert.deepEqual(log, ["save", "restore:dest"]);
  });

  it("unsaved/clean editor: no save needed; new application starts fresh from CRM", async () => {
    const { log, deps } = harness({ isDirty: () => false });
    assert.deepEqual(await runApplicationSwitch(deps), { status: "fresh" });
    assert.deepEqual(log, ["fresh"]);
  });

  it("dirty editor with no destination draft: saves old, initialises fresh (nothing carried over)", async () => {
    const { log, deps } = harness();
    assert.deepEqual(await runApplicationSwitch(deps), { status: "fresh" });
    assert.deepEqual(log, ["save", "fresh"]);
  });

  it("failed save + stay: editor untouched, no restore/fresh", async () => {
    const { log, deps } = harness({ save: async () => (log2.push("save"), { ok: false, error: "500" }) });
    const log2 = log;
    assert.deepEqual(await runApplicationSwitch(deps), { status: "stayed" });
    assert.deepEqual(log, ["save", "ask"]);
  });

  it("failed save + retry succeeds on second attempt", async () => {
    let n = 0;
    const { log, deps } = harness({
      save: async () => (log3.push("save"), ++n === 1 ? { ok: false, error: "x" } : { ok: true }),
      onSaveFailed: async () => (log3.push("ask"), "retry"),
    });
    const log3 = log;
    assert.deepEqual(await runApplicationSwitch(deps), { status: "fresh" });
    assert.deepEqual(log, ["save", "ask", "save", "fresh"]);
  });

  it("failed save + explicit discard proceeds", async () => {
    const { log, deps } = harness({
      save: async () => (log4.push("save"), { ok: false }),
      onSaveFailed: async () => "discard",
      findDestinationDraft: async () => d("dest", "P2", "2026-01-01"),
    });
    const log4 = log;
    assert.deepEqual(await runApplicationSwitch(deps), { status: "restored", draftId: "dest" });
  });

  it("rapid switching: only the newest switch applies, stale ones are dropped", async () => {
    const gate = createSwitchGate();
    const applied: string[] = [];
    const slow = (name: string, ms: number) => {
      const token = gate.begin();
      return runApplicationSwitch<DraftLike>({
        isDirty: () => true,
        save: () => new Promise((r) => setTimeout(() => r({ ok: true }), ms)),
        onSaveFailed: async () => "stay",
        findDestinationDraft: async () => d(name, name, "2026-01-01"),
        restore: (x) => applied.push(x.id),
        initFresh: () => applied.push("fresh"),
        isCurrent: () => gate.isCurrent(token),
      });
    };
    const first = slow("P2", 60);
    const second = slow("P3", 5);
    const [a, b] = await Promise.all([first, second]);
    assert.equal(a.status, "superseded");
    assert.equal(b.status, "restored");
    assert.deepEqual(applied, ["P3"]);
  });

  it("a student change invalidates an in-flight switch", async () => {
    const gate = createSwitchGate();
    const token = gate.begin();
    const p = runApplicationSwitch<DraftLike>({
      isDirty: () => true,
      save: async () => ({ ok: true }),
      onSaveFailed: async () => "stay",
      findDestinationDraft: async () => d("dest", "P2", "2026-01-01"),
      restore: () => assert.fail("must not restore after invalidation"),
      initFresh: () => assert.fail("must not init after invalidation"),
      isCurrent: () => gate.isCurrent(token),
    });
    gate.invalidate();
    assert.equal((await p).status, "superseded");
  });
});
