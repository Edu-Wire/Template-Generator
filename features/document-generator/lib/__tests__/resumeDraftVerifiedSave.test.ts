import test from "node:test";
import assert from "node:assert/strict";
import {
  findLocalDraftsForStudent,
  getAllResumeDrafts,
  saveResumeDraftLocal,
  saveResumeDraftVerified,
} from "../resumeDraftStorage";

class MockLocalStorage {
  private store = new Map<string, string>();
  getItem(k: string) { return this.store.get(k) ?? null; }
  setItem(k: string, v: string) { this.store.set(k, v); }
  removeItem(k: string) { this.store.delete(k); }
  clear() { this.store.clear(); }
}
const storage = new MockLocalStorage();
(globalThis as unknown as { window: { localStorage: MockLocalStorage } }).window = { localStorage: storage };

const okFetch = (async () => new Response(JSON.stringify({ success: true }), { status: 200 })) as typeof fetch;
const failFetch = (async () => new Response(JSON.stringify({ success: false }), { status: 500 })) as typeof fetch;
const throwFetch = (async () => { throw new Error("offline"); }) as typeof fetch;

test("verified save reports 'saved' only when the server confirms", async () => {
  storage.clear();
  const r = await saveResumeDraftVerified({ studentName: "A", data: {} }, okFetch);
  assert.equal(r.serverStatus, "saved");
});

test("server error or network failure is reported as failed, never as saved, but the local copy is kept", async () => {
  storage.clear();
  const a = await saveResumeDraftVerified({ studentName: "A", data: { aboutMe: "x" } }, failFetch);
  assert.equal(a.serverStatus, "failed");
  assert.ok(a.error);
  const b = await saveResumeDraftVerified({ studentName: "B", data: {} }, throwFetch);
  assert.equal(b.serverStatus, "failed");
  assert.equal(getAllResumeDrafts().length, 2, "local copies survive for recovery/retry");
});

test("two students with identical names get distinct drafts scoped by studentId", () => {
  storage.clear();
  const d1 = saveResumeDraftLocal({ studentName: "Maria Garcia", studentId: "65a000000000000000000001", data: { aboutMe: "one" } });
  const d2 = saveResumeDraftLocal({ studentName: "Maria Garcia", studentId: "65a000000000000000000002", data: { aboutMe: "two" } });
  assert.notEqual(d1.id, d2.id);
  assert.ok(!d1.id.includes("maria"), "draft ids are not derived from names");
  assert.deepEqual(findLocalDraftsForStudent("65a000000000000000000001").map((d) => d.data.aboutMe), ["one"]);
  assert.deepEqual(findLocalDraftsForStudent("65a000000000000000000002").map((d) => d.data.aboutMe), ["two"]);
  assert.deepEqual(findLocalDraftsForStudent("65a000000000000000000003"), []);
});

test("separate drafts per application for the same student stay independent", () => {
  storage.clear();
  const sid = "65a000000000000000000009";
  const milan = saveResumeDraftLocal({ studentName: "S", studentId: sid, programId: "p-milan", data: { aboutMe: "Data Science" } });
  const siena = saveResumeDraftLocal({ studentName: "S", studentId: sid, programId: "p-siena", data: { aboutMe: "Business" } });
  assert.notEqual(milan.id, siena.id);
  assert.deepEqual(findLocalDraftsForStudent(sid, "p-milan").map((d) => d.data.aboutMe), ["Data Science"]);
  // editing one does not touch the other
  saveResumeDraftLocal({ ...milan, data: { aboutMe: "Data Science v2" } });
  assert.equal(findLocalDraftsForStudent(sid, "p-siena")[0].data.aboutMe, "Business");
});
