/**
 * Full document generator: document type and word limit rules, and the
 * /api/sop/generate-document request validation (no model call is made).
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import {
  MASTER_DOCUMENT_OPTIONS,
  defaultWordLimitLabel,
  isMasterDocumentType,
  parseWordLimit,
} from "../lib/masterDocumentOptions";
import { POST } from "@/app/api/sop/generate-document/route";
import { testSessionCookie } from "@/lib/auth/__tests__/testSession";

function req(body: unknown, withSession = true) {
  return new NextRequest("http://localhost/api/sop/generate-document", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(withSession ? { Cookie: testSessionCookie() } : {}),
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("parseWordLimit", () => {
  it("treats blank input as the default", () => {
    for (const v of [undefined, null, "", "   "]) {
      assert.deepEqual(parseWordLimit(v), { ok: true, value: undefined });
    }
  });

  it("accepts whole numbers in range, as text or number", () => {
    assert.deepEqual(parseWordLimit("250"), { ok: true, value: 250 });
    assert.deepEqual(parseWordLimit(" 1000 "), { ok: true, value: 1000 });
    assert.deepEqual(parseWordLimit(50), { ok: true, value: 50 });
    assert.deepEqual(parseWordLimit(3000), { ok: true, value: 3000 });
  });

  it("rejects out of range values and anything that is not a whole number", () => {
    for (const v of ["49", "3001", "0", "-5", "12.5", "250 words", "abc", "1e3"]) {
      assert.equal(parseWordLimit(v).ok, false, v);
    }
    const bad = parseWordLimit("5");
    assert.ok(!bad.ok && /between 50 and 3000/.test(bad.message));
  });
});

describe("document type options", () => {
  it("offers exactly the three master prompt types", () => {
    assert.deepEqual(
      MASTER_DOCUMENT_OPTIONS.map((o) => o.value),
      ["UNIVERSITY_SOP", "VISA_SOP", "COVER_LETTER"]
    );
    assert.equal(isMasterDocumentType("VISA_SOP"), true);
    assert.equal(isMasterDocumentType("LOR"), false);
    assert.equal(isMasterDocumentType(undefined), false);
  });

  it("describes the default length per type and country", () => {
    assert.match(defaultWordLimitLabel("VISA_SOP", "Canada"), /1400/);
    assert.match(defaultWordLimitLabel("VISA_SOP", "Australia"), /1000/);
    assert.match(defaultWordLimitLabel("UNIVERSITY_SOP"), /1000/);
    assert.match(defaultWordLimitLabel("COVER_LETTER"), /600/);
  });
});

describe("POST /api/sop/generate-document validation", () => {
  it("rejects a request without a session", async () => {
    const res = await POST(req({ documentType: "UNIVERSITY_SOP", context: {} }, false));
    assert.ok(res.status === 401 || res.status === 403);
  });

  it("rejects an unknown document type", async () => {
    const res = await POST(req({ documentType: "LOR", context: {} }));
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, "INVALID_DOCUMENT_TYPE");
  });

  it("rejects a missing context", async () => {
    const res = await POST(req({ documentType: "VISA_SOP" }));
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, "MISSING_REQUIRED_FIELDS");
  });

  it("rejects an invalid word limit before any model call", async () => {
    const res = await POST(req({ documentType: "COVER_LETTER", context: {}, wordLimit: 10 }));
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, "INVALID_WORD_LIMIT");
  });

  it("rejects an oversized body with 413", async () => {
    const res = await POST(
      req(JSON.stringify({ documentType: "VISA_SOP", context: { x: "y".repeat(300 * 1024) } }))
    );
    assert.equal(res.status, 413);
  });
});
