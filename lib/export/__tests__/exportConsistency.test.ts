import { describe, it } from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { Document, Packer } from "docx";
import type { DocumentData } from "@/types";
import { prepareExportData } from "../prepareExportData";
import { buildEuropassDocxElements } from "../europassDocx";
import { buildFlatSectionsFromCv, syncCvDataToSections, syncSectionsToCvData } from "@/features/dashboard/utils/documentStudioSync";

const cv = {
  personal: {
    fullName: "Test Person", nationality: "Indian", extraNationalities: ["German"],
    phone: "+91 90000 00001", additionalPhones: ["+49 151 000000"],
    email: "a@example.test", additionalEmails: ["b@example.test"], passportNumber: "Z0000021",
    address: "Sample Street 20, Bhopal, India",
  },
  aboutMe: "SECRET_ABOUT_HIDDEN",
  motherTongue: "Hindi, Punjabi", motherTongues: ["Hindi", "Punjabi"],
  languages: [{ id: "l1", language: "English", listening: "C1", reading: "B2", writing: "B2", spokenProduction: "C1", spokenInteraction: "C1" }],
  englishCertificate: { examName: "IELTS", score: "7.5", listening: "8", reading: "7", writing: "7", speaking: "7" },
  languageExams: [{ id: "x1", examName: "TOEFL iBT", overallScore: "100", listening: "25", issuingOrganisation: "ETS", certificateReference: "REF123" }],
  education: [{
    id: "e1", qualification: "MSc", institution: "Uni A", startDate: "2020", endDate: "2022", finalGrade: "80%",
    specialisation: "Data Science", thesisTitle: "Graph Learning", cgpa: "8.2", cgpaScale: "10", credits: "120", creditType: "ECTS",
  }],
  employment: [{
    id: "w1", role: "Analyst", company: "Acme GmbH", startDate: "2022", endDate: "", currentlyWorking: true,
    employmentType: "Full-time", department: "Finance", sector: "Banking", website: "https://acme.example", description: "• Built dashboards",
  }],
  skills: [{ id: "s1", name: "HIDDEN_SKILL_EXCEL" }],
  hobbies: [{ id: "h1", name: "Chess" }],
  sectionOrder: ["education", "employment", "languages", "englishCertificate", "hobbies", "aboutMe", "skills"],
  meta: { schemaVersion: 2, hiddenSections: ["aboutMe", "skills"] },
} as unknown as DocumentData;

async function docxXml(data: DocumentData): Promise<string> {
  const prepared = prepareExportData(data, "docx");
  const sections = buildFlatSectionsFromCv(prepared).map((s) => ({ title: s.heading, content: s.content }));
  const els = await buildEuropassDocxElements("Test Person", sections, prepared);
  const buf = await Packer.toBuffer(new Document({ sections: [{ children: els }] }));
  return (await JSZip.loadAsync(buf)).file("word/document.xml")!.async("string");
}

describe("DOCX carries every applicable field and respects hidden sections", () => {
  it("includes all multi-values and details", async () => {
    const xml = await docxXml(cv);
    for (const t of [
      "German", "(+49) 151 000000", "b@example.test",
      "Hindi, Punjabi", "LISTENING", "C1", "TOEFL iBT", "REF123", "ETS",
      "Specialisation: Data Science", "Graph Learning", "CGPA: 8.2 / 10", "Credits: 120 ECTS",
      "Employment type: Full-time", "Department: Finance", "Sector: Banking", "acme.example", "Present", "Chess",
    ]) assert.ok(xml.includes(t), `missing in DOCX: ${t}`);
  });

  it("never contains hidden sections or the unprinted passport", async () => {
    const xml = await docxXml(cv);
    for (const t of ["SECRET_ABOUT_HIDDEN", "HIDDEN_SKILL_EXCEL", "Z0000021"]) assert.ok(!xml.includes(t), t);
  });

  it("follows the CV section order", async () => {
    const xml = await docxXml(cv);
    const pos = (t: string) => xml.indexOf(t);
    assert.ok(pos("EDUCATION AND TRAINING") < pos("WORK EXPERIENCE"));
    assert.ok(pos("WORK EXPERIENCE") < pos("LANGUAGE SKILLS"));
    assert.ok(pos("LANGUAGE SKILLS") < pos("HOBBIES"));
  });

  it("passport prints only after an explicit opt-in", async () => {
    const opted = { ...cv, personal: { ...cv.personal, includeIdentityDocumentInExport: true } } as DocumentData;
    assert.ok((await docxXml(opted)).includes("Z0000021"));
  });
});

describe("flat sections round-trip the new fields losslessly", () => {
  const flat = buildFlatSectionsFromCv(prepareExportData(cv, "flat"));
  const back = syncSectionsToCvData(flat, prepareExportData(cv, "flat"));

  it("education extras", () => {
    const e = back.education![0];
    assert.equal(e.specialisation, "Data Science");
    assert.equal(e.thesisTitle, "Graph Learning");
    assert.equal(e.cgpa, "8.2");
    assert.equal(e.cgpaScale, "10");
    assert.equal(e.credits, "120");
    assert.equal(e.creditType, "ECTS");
  });
  it("employment details and currently working", () => {
    const w = back.employment![0];
    assert.equal(w.employmentType, "Full-time");
    assert.equal(w.department, "Finance");
    assert.equal(w.sector, "Banking");
    assert.equal(w.website, "https://acme.example");
    assert.equal(w.currentlyWorking, true);
    assert.equal(w.endDate, "");
  });
  it("mother tongues, CEFR per skill and language exams", () => {
    assert.deepEqual(back.motherTongues, ["Hindi", "Punjabi"]);
    assert.equal(back.languages![0].listening, "C1");
    assert.equal(back.languages![0].reading, "B2");
    assert.equal(back.languageExams![0].examName, "TOEFL iBT");
    assert.equal(back.languageExams![0].overallScore, "100");
    assert.equal(back.languageExams![0].certificateReference, "REF123");
    assert.equal(back.englishCertificate?.score, "7.5");
  });
  it("never invents an English test result", () => {
    const empty = syncSectionsToCvData([{ heading: "ENGLISH LANGUAGE CERTIFICATE", content: "Some note without scores" }], { personal: {} } as DocumentData);
    assert.equal(empty.englishCertificate?.score, undefined);
  });
  it("hidden sections are absent from flat export", () => {
    const text = JSON.stringify(flat);
    assert.ok(!text.includes("SECRET_ABOUT_HIDDEN") && !text.includes("HIDDEN_SKILL_EXCEL"));
  });
});
