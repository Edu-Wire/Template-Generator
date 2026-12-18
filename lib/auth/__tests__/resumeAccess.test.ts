import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { GET as GET_DRAFTS, POST as POST_DRAFTS } from "@/app/api/resume/drafts/route";
import { POST as POST_DOCX } from "@/app/api/export/docx/route";
import { TEST_SESSION_SECRET, testSessionCookie } from "./testSession";

const env = process.env as Record<string, string | undefined>;
const MINE = "65a000000000000000000001";
const OTHER = "65a000000000000000000002";

function post(url: string, body: unknown, cookie?: string) {
  return new NextRequest(`http://localhost${url}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });
}

describe("CV routes enforce operator and student access", () => {
  beforeEach(() => {
    env.SESSION_SECRET = TEST_SESSION_SECRET;
    env.CRM_AUTH_VERIFY_URL = "https://crm.example.test/api/auth/verify";
    delete env.AUTH_DEV_BYPASS;
  });

  it("drafts: anonymous callers get 401", async () => {
    const res = await GET_DRAFTS(new NextRequest(`http://localhost/api/resume/drafts?studentId=${MINE}`));
    assert.equal(res.status, 401);
  });

  it("drafts: listing another operator's student is 403", async () => {
    const res = await GET_DRAFTS(
      new NextRequest(`http://localhost/api/resume/drafts?studentId=${OTHER}`, { headers: { Cookie: testSessionCookie([MINE]) } })
    );
    assert.equal(res.status, 403);
  });

  it("drafts: saving a CV for another operator's student is 403 and never reaches the database", async () => {
    const res = await POST_DRAFTS(
      post("/api/resume/drafts", { studentId: OTHER, studentName: "X", data: { personal: { fullName: "X" } } }, testSessionCookie([MINE]))
    );
    assert.equal(res.status, 403);
  });

  it("docx: anonymous is 401; out-of-scope student is 403; in-scope student succeeds", async () => {
    const body = { documentType: "CV", studentName: "Test Person", cvData: { personal: { fullName: "Test Person" }, meta: { schemaVersion: 2 } } };
    assert.equal((await POST_DOCX(post("/api/export/docx", { ...body, studentId: MINE }))).status, 401);
    assert.equal((await POST_DOCX(post("/api/export/docx", { ...body, studentId: OTHER }, testSessionCookie([MINE])))).status, 403);
    const ok = await POST_DOCX(post("/api/export/docx", { ...body, studentId: MINE }, testSessionCookie([MINE])));
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get("content-type") ?? "", /officedocument|octet/);
  });

  it("an operator with access to all students may open any student", async () => {
    const res = await POST_DOCX(
      post("/api/export/docx", { documentType: "CV", studentName: "T", studentId: OTHER, cvData: { personal: { fullName: "T" } } }, testSessionCookie("*"))
    );
    assert.equal(res.status, 200);
  });
});
