import { describe, it } from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { Document, Packer } from "docx";
import type { DocumentData } from "@/types";
import { buildSimpleCvModel } from "@/templates/simple/buildSimpleCvModel";
import { paginate } from "@/templates/simple/paginate";
import { resolveCvTemplate } from "@/templates/cvTemplate";
import { SIMPLE_CV_THEMES, SIMPLE_CV_THEME_IDS, resolveSimpleTheme, themeCssVars } from "@/templates/simple/themes";
import { buildSimpleCvDocxElements } from "../simpleCvDocx";
import { prepareExportData } from "../prepareExportData";
import { applyCrmRefresh, planCrmRefresh } from "@/features/document-generator/lib/crmRefresh";
import { documentReducer } from "@/features/document-generator/state/documentReducer";

const cv = {
  personal: {
    fullName: "Test Person", nationality: "Indian", dateOfBirth: "1999-01-02", gender: "X",
    email: "a@example.test", additionalEmails: ["b@example.test"], phone: "+49 151 000000",
    addressLine1: "Sample Street 20", city: "Bhopal", country: "India",
    passportNumber: "PASSPORT_SENTINEL", photoUrl: "data:image/png;base64,AAAA", linkedinUrl: "https://linkedin.example/in/test",
  },
  aboutMe: "SECRET_ABOUT_HIDDEN",
  motherTongues: ["Hindi", "Punjabi"],
  languages: [
    { id: "l1", language: "English", listening: "C1", reading: "B2", writing: "B2", spokenProduction: "C1", spokenInteraction: "C1" },
    { id: "l2", language: "German", level: "A2" },
  ],
  englishCertificate: { examName: "IELTS", score: "7.5", listening: "8", reading: "7" },
  languageExams: [{ id: "x1", examName: "TOEFL iBT", overallScore: "100", issuingOrganisation: "ETS" }],
  education: [{
    id: "e1", qualification: "MSc", fieldOfStudy: "Data Science", institution: "Uni A", city: "Berlin", startDate: "2020-09-01", endDate: "2022-07-31",
    finalGrade: "80%", cgpa: "8.2", cgpaScale: "10", eqfLevel: "7", credits: "120", creditType: "ECTS", description: "• Thesis on graphs\n• Top of cohort",
  }],
  employment: [{ id: "w1", role: "Analyst", company: "Acme GmbH", startDate: "2022-08-01", currentlyWorking: true, department: "Finance", description: "Built dashboards" }],
  internships: [{ id: "i1", role: "Intern", company: "Beta Ltd", startDate: "2021-06-01", endDate: "2021-08-31" }],
  skills: [{ id: "s1", name: "HIDDEN_SKILL_EXCEL" }, { id: "s2", name: "Python", proficiency: "Advanced" }],
  hobbies: [{ id: "h1", name: "Chess" }],
  customSections: [{ id: "c1", title: "Publications", content: "Paper A\nPaper B" }],
  skillsTitle: "Technical Skills",
  sectionOrder: ["education", "employment", "internships", "languages", "englishCertificate", "skills", "hobbies", "aboutMe"],
  meta: { schemaVersion: 2, template: "simple", hiddenSections: ["aboutMe", "skills"] },
} as unknown as DocumentData;

const flat = (m: ReturnType<typeof buildSimpleCvModel>) => JSON.stringify(m);

describe("Simple CV content model", () => {
  const m = buildSimpleCvModel(prepareExportData(cv, "preview"));

  it("uses the document's own section order and skips hidden sections", () => {
    const ids = m.sections.map((s) => s.id);
    assert.deepEqual(ids.slice(0, 3), ["education", "employment", "internships"]);
    assert.ok(!ids.includes("aboutMe") && !ids.includes("skills"));
    assert.ok(!flat(m).includes("SECRET_ABOUT_HIDDEN") && !flat(m).includes("HIDDEN_SKILL_EXCEL"));
  });

  it("is a plain CV: no photo, nationality, DOB, gender; passport only on explicit opt-in", () => {
    const s = flat(m);
    for (const t of ["Indian", "1999", "PASSPORT_SENTINEL", "data:image", "Gender"]) assert.ok(!s.includes(t), t);
    const optedIn = buildSimpleCvModel({ ...cv, personal: { ...cv.personal, includeIdentityDocumentInExport: true } });
    assert.ok(flat(optedIn).includes("PASSPORT_SENTINEL"));
  });

  it("carries contacts, multiple emails, structured address and links", () => {
    assert.deepEqual(m.contact, ["a@example.test", "b@example.test", "+49 151 000000", "Sample Street 20, Bhopal, India"]);
    assert.deepEqual(m.links, ["https://linkedin.example/in/test"]);
  });

  it("renders education extras, current employment and bullets without inventing values", () => {
    const edu = m.sections.find((s) => s.id === "education");
    assert.ok(edu && edu.kind === "entries");
    const e = edu.entries[0];
    assert.equal(e.title, "MSc, Data Science");
    assert.equal(e.dates, "01/09/2020 – 31/07/2022");
    for (const t of ["Final grade: 80%", "CGPA: 8.2 / 10", "EQF level: 7", "Credits: 120 ECTS"]) assert.ok(e.meta.includes(t), t);
    assert.deepEqual(e.body.map((b) => b.bullet), [true, true]);
    const work = m.sections.find((s) => s.id === "employment");
    assert.ok(work && work.kind === "entries");
    assert.equal(work.entries[0].dates, "01/08/2022 – Present");
    assert.equal(work.entries[0].subtitle, "Acme GmbH, Finance");
  });

  it("shows multiple mother tongues, per-skill CEFR and multiple exams, never deriving a level", () => {
    const lang = m.sections.find((s) => s.id === "languages");
    assert.ok(lang && lang.kind === "rows");
    assert.deepEqual(lang.rows.map((r) => r.label), ["Mother tongues", "English", "German"]);
    assert.equal(lang.rows[0].value, "Hindi, Punjabi");
    assert.ok(lang.rows[1].value.includes("Spoken production C1"));
    assert.equal(lang.rows[2].value, "A2");
    const ex = m.sections.find((s) => s.id === "englishCertificate");
    assert.ok(ex && ex.kind === "rows");
    assert.deepEqual(ex.rows.map((r) => r.label), ["IELTS", "TOEFL iBT"]);
    assert.ok(!ex.rows[0].value.includes("CEFR"));
  });

  it("keeps custom sections and a user-defined skills title", () => {
    assert.ok(m.sections.some((s) => s.id === "custom_c1" && s.title === "Publications"));
    const shown = buildSimpleCvModel({ ...cv, meta: { ...cv.meta, hiddenSections: [] } });
    assert.equal(shown.sections.find((s) => s.id === "skills")?.title, "Technical Skills");
  });

  it("legacy CVs keep the combined work/internships heading; v2 separates them", () => {
    const legacy = buildSimpleCvModel({ internships: [{ id: "i", role: "Dev", company: "X" }], meta: { template: "simple" } } as unknown as DocumentData);
    assert.equal(legacy.sections[0].title, "Work Experience / Internships");
    assert.equal(m.sections.find((s) => s.id === "internships")?.title, "Internships and Training");
  });

  it("drops empty sections and tolerates an empty document", () => {
    const empty = buildSimpleCvModel({} as DocumentData);
    assert.deepEqual(empty.sections, []);
    assert.equal(empty.name, "");
  });
});

describe("CRM recap de-duplication", () => {
  it("handles any label, such as Backlogs, and leaves single-token descriptions alone", () => {
    const m = buildSimpleCvModel({
      education: [
        { id: "a", qualification: "BCom", finalGrade: "6.65", description: "Address: Bhopal, India | Final grade: 6.65/10 | Language of instruction: English | Backlogs: 1" },
        { id: "b", qualification: "BA", description: "Note: strong dissertation" },
      ],
    } as unknown as DocumentData);
    const [a, b] = (m.sections[0] as { entries: { meta: string[]; body: { text: string }[] }[] }).entries;
    assert.deepEqual(a.body, []);
    assert.equal(a.meta.filter((x) => x.startsWith("Final grade")).length, 1);
    assert.ok(a.meta.includes("Backlogs: 1"));
    assert.deepEqual(b.body.map((l) => l.text), ["Note: strong dissertation"]);
  });
  it("drops description tokens that repeat printed fields, keeps new facts and real descriptions", () => {
    const m = buildSimpleCvModel({
      education: [{
        id: "e", qualification: "BA", institution: "Uni", finalGrade: "66/100", website: "https://uni.example",
        description: "Address: Mumbai, India | Website: https://uni.example | Final grade: 66/100 | Language of instruction: English\nStudied economics in depth",
      }],
    } as unknown as DocumentData);
    const e = (m.sections[0] as { entries: { meta: string[]; body: { text: string }[] }[] }).entries[0];
    assert.equal(e.meta.filter((x) => x.includes("uni.example")).length, 1);
    assert.equal(e.meta.filter((x) => x.startsWith("Final grade")).length, 1);
    assert.ok(e.meta.includes("Language of instruction: English") && e.meta.includes("Address: Mumbai, India"));
    assert.deepEqual(e.body.map((b) => b.text), ["Studied economics in depth"]);
  });
});

describe("duplicate handling", () => {
  it("drops an address that the school line already shows and collapses identical entries", () => {
    const dup = { qualification: "Grade 12", city: "", country: "India", startDate: "", endDate: "2024-05-13", description: "Address: India" };
    const m = buildSimpleCvModel({
      education: [{ id: "a", ...dup }, { id: "b", ...dup }, { id: "c", ...dup, finalGrade: "64%" }],
    } as unknown as DocumentData);
    const entries = (m.sections[0] as { entries: { subtitle: string; meta: string[] }[] }).entries;
    assert.equal(entries.length, 1, "identical copies are covered by the richer entry");
    assert.ok(entries[0].meta.includes("Final grade: 64%"));
    assert.ok(entries.every((e) => !e.meta.includes("Address: India")));
  });
});

describe("redundant entries", () => {
  it("hides a poorer copy of an entry but keeps entries that genuinely differ", () => {
    const m = buildSimpleCvModel({
      education: [
        { id: "1", qualification: "Grade 12", country: "India", endDate: "2024-05-13", finalGrade: "64.20%/Percentage" },
        { id: "2", qualification: "GRADE 12", country: "India", endDate: "2024-05-13", description: "Address: India" },
        { id: "3", qualification: "Grade 10", institution: "School", startDate: "2021-04-03", endDate: "2022-07-22", finalGrade: "70%/100" },
        { id: "4", qualification: "Grade 10", institution: "School", endDate: "2022-07-22", finalGrade: "70%/Percentage" },
      ],
    } as unknown as DocumentData);
    const e = (m.sections[0] as { entries: { title: string; meta: string[] }[] }).entries;
    assert.equal(e.filter((x) => /grade 12/i.test(x.title)).length, 1, "poorer Grade 12 copy hidden");
    assert.equal(e.filter((x) => /grade 10/i.test(x.title)).length, 1, "same grade number in two formats is one record");
  });
});

describe("redundant entries, real-world shapes", () => {
  it("covers a bare Grade 12 row by the fuller Commerce row, but not different grades or dates", () => {
    const base = { qualification: "Commerce", institution: "Jawaharlal School", description: "Address: Bhopal, India | Language of instruction: English", startDate: "2023-04-05", endDate: "2024-05-13", finalGrade: "64.20%/100" };
    const m = buildSimpleCvModel({
      education: [
        { id: "1", qualification: "Grade 12th", country: "India", endDate: "2024-05-13", finalGrade: "64.20%/Percentage" },
        { id: "2", ...base },
        { id: "3", qualification: "Grade 12th", country: "India", endDate: "2023-05-13", finalGrade: "80%/Percentage" },
        { id: "4", qualification: "Grade 12th", country: "India", endDate: "2024-05-13", finalGrade: "55%/Percentage" },
      ],
    } as unknown as DocumentData);
    const titles = (m.sections[0] as { entries: { title: string; meta: string[] }[] }).entries;
    assert.equal(titles.filter((x) => x.title === "Commerce").length, 1);
    assert.equal(titles.filter((x) => /Grade 12/.test(x.title)).length, 2, "different date / different grade stay");
  });
});

describe("pagination", () => {
  it("packs blocks onto pages and never leaves a section title stranded", () => {
    const heights = [100, 30, 400, 400, 30, 400];
    const keep = [false, true, false, false, true, false];
    const pages = paginate(heights, keep, 1000);
    assert.deepEqual(pages.flat(), [0, 1, 2, 3, 4, 5]);
    for (const p of pages) assert.ok(!keep[p[p.length - 1]] || p[p.length - 1] === 5, "title ends a page");
    assert.ok(pages.length >= 2);
  });
  it("places an oversized block alone rather than looping", () => {
    assert.deepEqual(paginate([2000, 50], [false, false], 1000), [[0], [1]]);
  });
});

describe("template selection is backward compatible", () => {
  it("absent or unknown template renders Europass", () => {
    assert.equal(resolveCvTemplate(undefined), "europass");
    assert.equal(resolveCvTemplate({ meta: {} }), "europass");
    assert.equal(resolveCvTemplate({ meta: { template: "weird" as never } }), "europass");
    assert.equal(resolveCvTemplate({ meta: { template: "simple" } }), "simple");
  });
  it("a CRM refresh keeps the chosen layout", () => {
    const current = { personal: { fullName: "A" }, meta: { template: "simple" as const } } as DocumentData;
    const latest = { personal: { fullName: "A", email: "n@example.test" } } as DocumentData;
    const next = applyCrmRefresh(current, latest, planCrmRefresh(current, latest));
    assert.equal(next.meta?.template, "simple");
  });
  it("SET_META toggles the template without touching content", () => {
    const base = { personal: { fullName: "A" }, aboutMe: "hello" } as DocumentData;
    const simple = documentReducer(base, { type: "SET_META", payload: { template: "simple" } });
    assert.equal(simple.meta?.template, "simple");
    assert.equal(simple.aboutMe, "hello");
    const back = documentReducer(simple, { type: "SET_META", payload: { template: undefined } });
    assert.equal(resolveCvTemplate(back), "europass");
  });
});

describe("Simple CV DOCX", () => {
  async function xml(data: DocumentData): Promise<string> {
    const els = buildSimpleCvDocxElements(prepareExportData(data, "docx"), "Test Person");
    const buf = await Packer.toBuffer(new Document({ sections: [{ children: els }] }));
    return (await JSZip.loadAsync(buf)).file("word/document.xml")!.async("string");
  }
  it("contains the model's content and omits hidden or opt-out data", async () => {
    const x = await xml(cv);
    for (const t of ["Test Person", "MSc, Data Science", "Acme GmbH", "Hindi, Punjabi", "TOEFL iBT", "Publications".toUpperCase(), "EQF level: 7", "01/08/2022 – Present"]) {
      assert.ok(x.includes(t), t);
    }
    for (const t of ["SECRET_ABOUT_HIDDEN", "HIDDEN_SKILL_EXCEL", "PASSPORT_SENTINEL", "Indian"]) assert.ok(!x.includes(t), t);
  });
});

describe("Simple CV themes", () => {
  it("offers several themes and falls back to Classic for absent or unknown ids", () => {
    assert.ok(SIMPLE_CV_THEME_IDS.length >= 4);
    assert.equal(resolveSimpleTheme(undefined).id, "classic");
    assert.equal(resolveSimpleTheme("neon").id, "classic");
    assert.equal(resolveSimpleTheme("modern").id, "modern");
  });
  it("every theme defines complete CSS variables and valid Word sizes", () => {
    for (const id of SIMPLE_CV_THEME_IDS) {
      const t = SIMPLE_CV_THEMES[id];
      const vars = themeCssVars(t);
      for (const k of ["--cv-ink", "--cv-accent", "--cv-font", "--cv-base", "--cv-name", "--cv-density"]) assert.ok(vars[k], `${id} ${k}`);
      assert.match(t.accent, /^[0-9A-F]{6}$/i);
      assert.ok(Number.isInteger(Math.round(t.basePt * 2)));
    }
  });
  it("a theme changes presentation only: same words in the DOCX for every theme", async () => {
    const words = async (theme: string) => {
      const d = { ...cv, meta: { ...cv.meta, theme } } as unknown as DocumentData;
      const els = buildSimpleCvDocxElements(prepareExportData(d, "docx"), "Test Person");
      const xml = await (await JSZip.loadAsync(await Packer.toBuffer(new Document({ sections: [{ children: els }] })))).file("word/document.xml")!.async("string");
      return { xml, text: [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("|") };
    };
    const base = await words("classic");
    for (const id of SIMPLE_CV_THEME_IDS) {
      const w = await words(id);
      assert.equal(w.text, base.text, id);
    }
    const elegant = await words("elegant");
    assert.ok(elegant.xml.includes("Georgia"));
    const modern = await words("modern");
    assert.ok(modern.xml.includes("0F766E"));
  });
  it("a CRM refresh keeps the chosen theme", () => {
    const current = { personal: { fullName: "A" }, meta: { template: "simple" as const, theme: "modern" as const } } as DocumentData;
    const latest = { personal: { fullName: "A", email: "n@example.test" } } as DocumentData;
    assert.equal(applyCrmRefresh(current, latest, planCrmRefresh(current, latest)).meta?.theme, "modern");
  });
});
