import { describe, it } from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { Document, Packer } from "docx";
import type { DocumentData } from "@/types";
import {
  headingToSectionId,
  syncCvDataToSections,
  syncSectionsToCvData,
} from "@/features/dashboard/utils/documentStudioSync";
import { hydrateDocumentFromSnapshot } from "@/features/dashboard/utils/documentHydrator";
import { buildEuropassDocxElements } from "@/lib/export/europassDocx";
import type { CrmSnapshot } from "@/types/crmSnapshot";

const v2: DocumentData = {
  personal: { fullName: "José Ñandú O'Brien-Smith" },
  employment: [{ id: "w1", role: "Data Analyst", company: "Acme GmbH", startDate: "2021-01", endDate: "2022-06", description: "• Built dashboards" }],
  internships: [{ id: "i1", role: "Research Intern", company: "Uni Lab", description: "• Ran experiments" }],
  meta: { schemaVersion: 2 },
};

describe("Employment and internships are separate sections", () => {
  it("heading mapping: legacy folds everything into internships, v2 splits", () => {
    assert.equal(headingToSectionId("WORK EXPERIENCE"), "internships");
    assert.equal(headingToSectionId("WORK EXPERIENCE", { splitExperience: true }), "employment");
    assert.equal(headingToSectionId("INTERNSHIPS", { splitExperience: true }), "internships");
    assert.equal(headingToSectionId("WORK EXPERIENCE / INTERNSHIPS"), "internships");
    // other sections are unaffected by the option
    assert.equal(headingToSectionId("EDUCATION AND TRAINING", { splitExperience: true }), "education");
    assert.equal(headingToSectionId("VOLUNTEERING", { splitExperience: true }), "volunteering");
  });

  it("round-trips v2 data through the flat studio sections without mixing the two lists", () => {
    const base = [
      { heading: "WORK EXPERIENCE", content: "" },
      { heading: "INTERNSHIPS", content: "" },
    ];
    const sections = syncCvDataToSections(v2, base);
    assert.match(sections[0].content, /Data Analyst/);
    assert.doesNotMatch(sections[0].content, /Research Intern/);
    assert.match(sections[1].content, /Research Intern/);

    const back = syncSectionsToCvData(sections, v2);
    assert.equal(back.employment?.length, 1);
    assert.equal(back.employment?.[0].role, "Data Analyst");
    assert.equal(back.internships?.length, 1);
    assert.equal(back.internships?.[0].role, "Research Intern");
  });

  it("legacy documents (no schemaVersion) are never reclassified", () => {
    const legacy: DocumentData = {
      internships: [{ id: "x", role: "Marketing Executive", company: "Old Co", description: "• Ran campaigns" }],
    };
    const sections = syncCvDataToSections(legacy, [{ heading: "WORK EXPERIENCE / INTERNSHIPS", content: "" }]);
    const back = syncSectionsToCvData(sections, legacy);
    assert.equal(back.internships?.[0].role, "Marketing Executive");
    assert.equal(back.employment, undefined, "no employment list appears on a legacy document");
  });

  it("hydrated CRM CV puts CRM work history under WORK EXPERIENCE and adds no INTERNSHIPS section", () => {
    const snap = {
      student: {
        _id: "65a000000000000000000077",
        personalDetails: { firstName: "Mei", lastName: "Chen" },
        workExperience: [{ _id: "w1", position: "Barista", organisation: "Cafe Uno", workingFrom: "2020-02-01", workingUpto: "2021-02-01", jobProfile: "Served customers." }],
      },
      appliedPrograms: [],
      documents: [],
    } as unknown as CrmSnapshot;
    const doc = hydrateDocumentFromSnapshot("CV", snap, "65a000000000000000000077");
    const work = doc.sections.find((s) => s.heading === "WORK EXPERIENCE");
    assert.ok(work?.content.includes("Barista"));
    assert.equal(doc.sections.some((s) => s.heading === "INTERNSHIPS"), false);
  });

  it("DOCX export carries both sections under their own headings", async () => {
    const elements = await buildEuropassDocxElements("José Ñandú O'Brien-Smith", [], v2);
    const buf = await Packer.toBuffer(new Document({ sections: [{ children: elements }] }));
    const zip = await JSZip.loadAsync(buf);
    const xml = await zip.file("word/document.xml")!.async("string");
    const text = xml.replace(/<[^>]+>/g, " ");
    assert.match(text, /WORK EXPERIENCE/);
    assert.match(text, /INTERNSHIPS/);
    assert.match(text, /Data Analyst/);
    assert.match(text, /Research Intern/);
    assert.ok(text.indexOf("Data Analyst") < text.indexOf("INTERNSHIPS"), "employment precedes the internships heading");
    assert.match(text, /José Ñandú/, "international characters survive export");
  });
});

describe("DOCX header prints multi-values and respects the passport opt-in", () => {
  const rich: DocumentData = {
    personal: {
      fullName: "Test Person",
      nationality: "Indian",
      extraNationalities: ["German"],
      phone: "+91 90000 00001",
      additionalPhones: ["+49 151 000000"],
      email: "a@example.test",
      additionalEmails: ["b@example.test"],
      passportNumber: "Z0000021",
    },
    meta: { schemaVersion: 2 },
  } as DocumentData;

  async function xmlFor(d: DocumentData): Promise<string> {
    const els = await buildEuropassDocxElements("Test Person", [], d);
    const doc = new Document({ sections: [{ children: els }] });
    const buf = await Packer.toBuffer(doc);
    const zip = await JSZip.loadAsync(buf);
    return zip.file("word/document.xml")!.async("string");
  }

  it("includes extra nationalities, phones and emails; hides passport by default", async () => {
    const xml = await xmlFor(rich);
    for (const t of ["Indian", "German", "(+49) 151 000000", "b@example.test", "a@example.test"]) assert.ok(xml.includes(t), t);
    assert.ok(!xml.includes("Z0000021"), "passport must not print unless opted in");
  });
});
