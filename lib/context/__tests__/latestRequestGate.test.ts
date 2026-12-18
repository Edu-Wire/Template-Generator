import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createLatestRequestGate, snapshotMatchesStudent } from "../latestRequestGate";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Mimics GlobalStudentContext.selectStudent against the gate. */
async function load(
  gate: ReturnType<typeof createLatestRequestGate>,
  id: string,
  latencyMs: number,
  applied: string[],
  respond: (id: string) => { student: { _id: string } } = (i) => ({ student: { _id: i } })
) {
  const req = gate.begin(id);
  try {
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(resolve, latencyMs);
      req.signal.addEventListener("abort", () => {
        clearTimeout(t);
        reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
      });
    });
    if (!req.isCurrent()) return; // stale response
    const snapshot = respond(id);
    if (!snapshotMatchesStudent(snapshot, id)) return; // mismatched student
    applied.push(snapshot.student._id);
  } catch (e) {
    if ((e as Error).name !== "AbortError") throw e;
  }
}

describe("latest-request gate (student switching safety)", () => {
  it("starting a new request aborts the previous one and marks it stale", () => {
    const gate = createLatestRequestGate();
    const a = gate.begin("A");
    assert.equal(a.isCurrent(), true);
    const b = gate.begin("B");
    assert.equal(a.signal.aborted, true, "previous fetch is cancelled");
    assert.equal(a.isCurrent(), false);
    assert.equal(b.isCurrent(), true);
    assert.equal(b.signal.aborted, false);
  });

  it("cancel() aborts the in-flight request and leaves nothing current", () => {
    const gate = createLatestRequestGate();
    const a = gate.begin("A");
    gate.cancel();
    assert.equal(a.signal.aborted, true);
    assert.equal(a.isCurrent(), false);
  });

  it("a slow response for student A never overwrites the newer selection of student B", async () => {
    const gate = createLatestRequestGate();
    const applied: string[] = [];
    const slowA = load(gate, "A", 60, applied);
    await sleep(5);
    const fastB = load(gate, "B", 5, applied);
    await Promise.all([slowA, fastB]);
    assert.deepEqual(applied, ["B"]);
  });

  it("rapid switching A -> B -> C -> A applies only the last selection", async () => {
    const gate = createLatestRequestGate();
    const applied: string[] = [];
    const runs = [load(gate, "A", 40, applied)];
    for (const [id, ms] of [["B", 10], ["C", 30], ["A", 20]] as const) {
      await sleep(3);
      runs.push(load(gate, id, ms, applied));
    }
    await Promise.all(runs);
    assert.deepEqual(applied, ["A"], "exactly one result: the final A request");
  });

  it("a response is dropped when the CRM returns a different student than requested", async () => {
    const gate = createLatestRequestGate();
    const applied: string[] = [];
    await load(gate, "A", 1, applied, () => ({ student: { _id: "B" } }));
    assert.deepEqual(applied, []);
  });

  it("matches ids case-insensitively and tolerates snapshots without an id", () => {
    assert.equal(snapshotMatchesStudent({ student: { _id: "5A0000000000000000000001" } }, "5a0000000000000000000001"), true);
    assert.equal(snapshotMatchesStudent({ student: {} }, "x"), true);
    assert.equal(snapshotMatchesStudent(null, "x"), true);
    assert.equal(snapshotMatchesStudent({ student: { _id: "other" } }, "x"), false);
  });

  it("two students with identical names are told apart by id, not name", () => {
    const alice1 = { student: { _id: "65a1", personalDetails: { firstName: "Alice", lastName: "Alpha" } } };
    assert.equal(snapshotMatchesStudent(alice1, "65a2"), false);
    assert.equal(snapshotMatchesStudent(alice1, "65a1"), true);
  });
});
