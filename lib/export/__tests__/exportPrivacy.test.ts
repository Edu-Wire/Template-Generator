import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { DocumentData } from "@/types";
import { prepareExportData } from "../prepareExportData";
import { buildPdfProperties } from "@/features/document-generator/pdf/generateDocumentPdf";
import { decodeEmbeddedData } from "@/services/pdf/pdfMetadata";

const cv = {
  personal: { fullName: "Test Person", passportNumber: "Z0000021", dateOfBirth: "2003-05-15", phone: "+91 90000 00001" },
  aboutMe: "Secret about me",
  education: [{ id: "e1", institution: "Uni A" }],
  skills: [{ id: "s1", name: "Excel" }],
  sectionOrder: ["aboutMe", "education", "skills"],
  meta: {
    schemaVersion: 2,
    hiddenSections: ["aboutMe", "skills"],
    studentId: "stu1",
    crmBaseline: { "personal.passportNumber": "Z0000021" },
    fieldSource: { aboutMe: "ai" },
  },
} as unknown as DocumentData;

describe("standard PDF metadata", () => {
  it("embeds no CV data by default", () => {
    const p = buildPdfProperties(cv, "x.pdf", { documentType: "Resume" });
    assert.equal(p.subject, undefined);
    const all = JSON.stringify(p);
    for (const secret of ["Z0000021", "2003-05-15", "90000", "Secret about me", "stu1"]) assert.ok(!all.includes(secret), secret);
  });
});

describe("editable PDF (explicit option)", () => {
  const p = buildPdfProperties(cv, "x.pdf", { embedEditableData: true });
  const payload = decodeEmbeddedData<DocumentData>(p.subject);

  it("is importable by the existing decoder", () => assert.ok(payload?.data));
  it("never contains hidden sections, unprinted passport or editor bookkeeping", () => {
    const raw = JSON.stringify(payload);
    for (const secret of ["Secret about me", "Excel", "Z0000021", "crmBaseline", "fieldSource", "stu1"]) assert.ok(!raw.includes(secret), secret);
    assert.deepEqual(payload!.data.sectionOrder, ["education"]);
  });
  it("prints passport when the counsellor opted in", () => {
    const opted = { ...cv, personal: { ...cv.personal, includeIdentityDocumentInExport: true } } as DocumentData;
    assert.equal(prepareExportData(opted, "pdf").personal?.passportNumber, "Z0000021");
  });
  it("legacy documents keep their previous passport behaviour", () => {
    const legacy = { personal: { fullName: "L", passportNumber: "P9" } } as DocumentData;
    assert.equal(prepareExportData(legacy, "pdf").personal?.passportNumber, "P9");
  });
  it("does not mutate the stored document", () => {
    assert.equal(cv.aboutMe, "Secret about me");
    assert.equal(cv.meta?.hiddenSections?.length, 2);
  });
});
