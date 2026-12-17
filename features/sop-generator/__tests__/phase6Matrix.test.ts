/**
 * Phase 6: acceptance matrix. Each profile runs the whole chain with no live AI:
 *   CRM record -> SOP context -> template text -> readiness gate -> PDF and Word export,
 * and (with a mocked OpenAI) prompt -> generation -> quality checks.
 *
 * Rules checked for every profile: no placeholder or internal text in any output, one record per
 * academic field, the right university city, blocking data errors stop export, and nothing from
 * one application appears in another.
 */

(process.env as Record<string, string | undefined>).NODE_ENV = "test";

import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import mammoth from "mammoth";
import { extractText } from "unpdf";
import { mapCrmToNormalizedStudent, mapNormalizedToSop } from "@/services/normalization";
import { validateDocumentContext } from "../lib/validateDocumentContext";
import { getSopExportBlockers, renderSopLetterText } from "../lib/exportReadiness";
import { setCounsellorInput } from "../lib/counsellorInputs";
import { getEmptyStudentDocumentContext } from "../lib/applicationService";
import { universitySopTemplate } from "../templates/university-sop";
import { POST as exportPdf } from "@/app/api/export/pdf/route";
import { POST as exportDocx } from "@/app/api/export/docx/route";
import { testSessionCookie } from "@/lib/auth/__tests__/testSession";
import { generateDocument } from "@/services/ai/generation/generateDocument";
import { buildMasterPrompt } from "@/services/ai/prompts/fillMasterPrompt";
import { normalizeDocumentData } from "@/services/ai/documents/normalizeDocumentData";
import type { CrmSnapshot } from "@/types/crmSnapshot";
import type { StudentDocumentContext } from "../types/sop-generator";

// ── Fixtures ────────────────────────────────────────────────────────────────

type Qual = Record<string, unknown>;
type Prog = Record<string, unknown>;

const q12 = (over: Qual = {}): Qual => ({
  _id: "q12", levelOfStudy: "12th", qualification: "Higher Secondary", subjects: "Physics, Chemistry, Mathematics",
  institution: "Carmel Senior School", boardOrUniversity: "CBSE", score: "88.6%", endDate: "2026-03-01", ...over,
});
const qBtech = (over: Qual = {}): Qual => ({
  _id: "qug", levelOfStudy: "Undergraduate", qualification: "B.Tech Computer Science", institution: "Sample Engineering College",
  boardOrUniversity: "Sample University", score: "8.1 CGPA", endDate: "2024-06-01", ...over,
});
const prog = (id: string, university: string, course: string, country: string, extra: Prog = {}): Prog => ({
  _id: id, university: { name: university }, course: { title: course }, country: { name: country }, ...extra,
});

function snapshot(opts: { name?: string; quals: Qual[]; programs: Prog[]; work?: Qual[] }): CrmSnapshot {
  const [first, ...last] = (opts.name ?? "Test Student").split(" ");
  return {
    student: {
      _id: "65a0000000000000000000bb",
      personalDetails: { firstName: first, lastName: last.join(" "), gender: "female" },
      academicQualifications: opts.quals,
      workExperience: opts.work ?? [],
      tests: [],
    },
    appliedPrograms: opts.programs,
    documents: [],
  } as unknown as CrmSnapshot;
}

function build(s: CrmSnapshot, programId?: string) {
  const ctx = mapNormalizedToSop(mapCrmToNormalizedStudent(s, { activeProgramId: programId }));
  ctx.student.city = ctx.student.city || "Bhopal";
  ctx.student.country = ctx.student.country || "India";
  return ctx;
}

const sections = universitySopTemplate.sections;
const contents = Object.fromEntries(sections.map((s) => [s.id, s.content]));
const FORBIDDEN = /\[MISSING|undefined|\bnull\b|\bN\/A\b|\{\{|\}\}|NOT_PROVIDED|\b(?:student|academics|destination)\.[a-zA-Z]+\b/;

interface Profile {
  name: string;
  ctx: StudentDocumentContext;
  /** Expect the export to be blocked, and a message fragment explaining why. */
  blockedBy?: RegExp;
}

const torino = prog("p1", "Politecnico di Torino", "Bachelor Degree in Information Engineering", "Italy", { intakes: ["september"], durationYear: 3 });

const profiles: Profile[] = [
  { name: "complete bachelor's data", ctx: build(snapshot({ quals: [q12()], programs: [torino] })) },
  {
    name: "missing optional fields (no intake, no duration, no subjects)",
    ctx: build(snapshot({ quals: [q12({ subjects: undefined })], programs: [prog("p2", "Politecnico di Torino", "Bachelor Degree in Information Engineering", "Italy")] })),
  },
  {
    name: "master's student with an unlisted university and country",
    ctx: build(snapshot({ quals: [qBtech(), q12()], programs: [prog("p3", "Technical University of Munich", "Master Degree in Computer Science", "Germany")] })),
  },
  {
    name: "different board (ICSE) and a United Kingdom application",
    ctx: build(snapshot({ quals: [q12({ boardOrUniversity: "ICSE" })], programs: [prog("p4", "University of Leeds", "Bachelor Degree in Mechanical Engineering", "United Kingdom")] })),
  },
  {
    name: "student with work experience and an academic gap",
    ctx: build(snapshot({
      quals: [qBtech({ endDate: "2019-06-01" })],
      programs: [prog("p5", "University of Bologna", "Master Degree in Data Science", "Italy")],
      work: [{ position: "Analyst", organisation: "Acme Pvt Ltd", workingFrom: "2020-01-01", workingUpto: "2024-01-01" }],
    })),
  },
  {
    name: "mandatory course missing",
    ctx: build(snapshot({ quals: [q12()], programs: [prog("p6", "Politecnico di Torino", "", "Italy")] })),
    blockedBy: /course/i,
  },
  {
    name: "conflicting records: two boards in one record",
    ctx: build(snapshot({ quals: [q12({ boardOrUniversity: "CBSE / State Board" })], programs: [torino] })),
    blockedBy: /more than one board/i,
  },
  {
    name: "conflicting records: impossible percentage",
    ctx: build(snapshot({ quals: [q12({ score: "188%" })], programs: [torino] })),
    blockedBy: /not a valid percentage/i,
  },
  {
    name: "board stored as the subject",
    ctx: build(snapshot({ quals: [q12({ subjects: undefined, fieldOfStudy: "CBSE" })], programs: [torino] })),
  },
];

// ── Pipeline checks ─────────────────────────────────────────────────────────

describe("matrix: every profile through the pipeline", () => {
  for (const p of profiles) {
    describe(p.name, () => {
      const letter = renderSopLetterText(p.ctx, sections, contents);
      const validation = validateDocumentContext(p.ctx, "UNIVERSITY_SOP");
      const blockers = getSopExportBlockers({ ctx: p.ctx, sections, sectionContents: contents, validation });

      it("never contains placeholder, null or internal text in the printed letter", () => {
        const withoutMissingEssentials = letter.replace(/\[MISSING:[^\]]*\]/g, "");
        assert.doesNotMatch(withoutMissingEssentials, FORBIDDEN);
        if (!p.blockedBy) assert.doesNotMatch(letter, /\[MISSING/);
      });

      it("export gate matches the data", () => {
        if (p.blockedBy) {
          assert.ok(blockers.some((m) => p.blockedBy!.test(m)), `blockers: ${blockers.join(" | ")}`);
        } else {
          // Consistent data with every essential fact present must never be blocked.
          assert.deepEqual(blockers, []);
        }
      });

      it("the board is never listed among the subjects", () => {
        assert.doesNotMatch(p.ctx.academics.subjects, /\b(?:cbse|icse|state board|ib)\b/i);
      });
    });
  }

  it("the university city always follows the university", () => {
    assert.equal(profiles[0].ctx.destination.city, "Turin");
    assert.equal(profiles[2].ctx.destination.city, "", "unlisted university: no guessed city");
    assert.equal(profiles[3].ctx.destination.city, "", "non Italian university: no guessed city");
    assert.equal(profiles[4].ctx.destination.city, "Bologna");
  });

  it("bachelor's uses the 12th record, master's the bachelor's record", () => {
    assert.equal(profiles[0].ctx.academics.institution, "Carmel Senior School");
    assert.equal(profiles[2].ctx.academics.institution, "Sample Engineering College");
    assert.equal(profiles[2].ctx.academics.percentage, "8.1 CGPA");
  });
});

// ── Several applications for one student ────────────────────────────────────

describe("matrix: several applications for the same student", () => {
  const snap = snapshot({
    name: "Meera Rao",
    quals: [qBtech(), q12()],
    programs: [
      prog("a1", "Politecnico di Torino", "Master Degree in Computer Engineering", "Italy"),
      prog("a2", "University of Bologna", "Master Degree in Data Science", "Italy"),
    ],
  });
  const a = build(snap, "a1");
  const b = build(snap, "a2");

  it("each application carries only its own university, course and city", () => {
    assert.equal(a.destination.university, "Politecnico di Torino");
    assert.equal(b.destination.university, "University of Bologna");
    assert.equal(a.destination.city, "Turin");
    assert.equal(b.destination.city, "Bologna");
    assert.doesNotMatch(renderSopLetterText(a, sections, contents), /Bologna|Data Science/);
    assert.doesNotMatch(renderSopLetterText(b, sections, contents), /Torino|Turin|Computer Engineering/);
  });

  it("counsellor inputs stay with their application", () => {
    const withInputs = setCounsellorInput(a, "whyCountry", "A strong engineering industry");
    assert.equal(withInputs.story?.whyCountry, "A strong engineering industry");
    assert.equal(b.story?.whyCountry ?? "", "");
    assert.equal(getEmptyStudentDocumentContext().story?.whyCountry ?? "", "");
  });

  it("the AI prompt for one application contains nothing of the other student or application", () => {
    const prompt = (ctx: StudentDocumentContext) =>
      buildMasterPrompt(normalizeDocumentData({
        documentType: "UNIVERSITY_SOP",
        student: { ...ctx.student, fullName: ctx.student.fullName },
        destination: ctx.destination,
        academics: ctx.academics,
      } as never));
    const pa = prompt(a);
    assert.match(pa, /Politecnico di Torino/);
    assert.doesNotMatch(pa, /Bologna/);
    const other = prompt(build(snapshot({ name: "Zed Other", quals: [q12()], programs: [torino] })));
    assert.doesNotMatch(other, /Meera|Rao/);
  });

  it("personal identifiers are never sent to the model", () => {
    const prompt = buildMasterPrompt(normalizeDocumentData({
      documentType: "UNIVERSITY_SOP",
      student: { fullName: "Test Student", passportNumber: "Z1234567", dateOfBirth: "2005-03-15", phone: "+91 9876543210", email: "t@example.com" },
      destination: { university: "Politecnico di Torino", course: "Information Engineering", country: "Italy" },
    } as never));
    for (const secret of ["Z1234567", "2005-03-15", "15 March 2005", "9876543210", "t@example.com"]) {
      assert.equal(prompt.includes(secret), false, secret);
    }
  });
});

// ── Exports of the rendered letter ──────────────────────────────────────────

describe("matrix: exports carry exactly the rendered letter", () => {
  const ctx = profiles[0].ctx;
  const rendered = sections
    .map((s) => ({ title: s.title, content: renderSopLetterText(ctx, [s], contents) }))
    .filter((s) => s.content.trim());

  function post(url: string, body: unknown) {
    return new NextRequest(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: testSessionCookie() },
      body: JSON.stringify(body),
    });
  }

  it("PDF has selectable text and no placeholders", async () => {
    const res = await exportPdf(post("http://localhost/api/export/pdf", { documentType: "UNIVERSITY_SOP", studentName: "Test Student", sections: rendered }));
    const { text } = await extractText(new Uint8Array(await res.arrayBuffer()), { mergePages: true });
    assert.match(text as string, /Politecnico di Torino/);
    assert.doesNotMatch(text as string, FORBIDDEN);
    assert.doesNotMatch(text as string, /\*\*/);
  });

  it("Word has the same text and no placeholders", async () => {
    const res = await exportDocx(post("http://localhost/api/export/docx", { documentType: "UNIVERSITY_SOP", studentName: "Test Student", sections: rendered }));
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(await res.arrayBuffer()) });
    assert.match(value, /Politecnico di Torino/);
    assert.doesNotMatch(value, FORBIDDEN);
  });
});

// ── Generation with a mocked OpenAI ─────────────────────────────────────────

describe("matrix: generation with a mocked model", () => {
  const realFetch = globalThis.fetch;
  const env = process.env as Record<string, string | undefined>;
  const savedKey = env.OPENAI_API_KEY;
  afterEach(() => {
    globalThis.fetch = realFetch;
    if (savedKey === undefined) delete env.OPENAI_API_KEY;
    else env.OPENAI_API_KEY = savedKey;
  });

  const GOOD =
    "I finished Class 12 at Carmel Senior School with 88.6% in Physics, Chemistry and Mathematics. I want to study Information Engineering at Politecnico di Torino because it joins electronics with software, and I want to work on embedded systems afterwards. I chose Italy for its strong engineering schools and its welcoming student life.\n\nCounsellor notes\n- Add a project the student built.";
  const BAD =
    "I finished Class 12 with 92% in Physics, Chemistry and Mathematics. I want to study Information Engineering at Politecnico di Torino in Padova because the university is ranked among the best in Europe.\n\nCounsellor notes\n- none";

  function mockModel(replies: string[]) {
    env.OPENAI_API_KEY = "sk-test";
    const prompts: string[] = [];
    globalThis.fetch = (async (_u: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      prompts.push(body.messages.map((m: { content: string }) => m.content).join("\n"));
      const reply = replies[Math.min(prompts.length - 1, replies.length - 1)];
      return new Response(JSON.stringify({ choices: [{ message: { content: reply } }] }), { status: 200 });
    }) as typeof fetch;
    return prompts;
  }

  const input = {
    documentType: "UNIVERSITY_SOP",
    student: { fullName: "Test Student", city: "Bhopal", country: "India" },
    destination: { university: "Politecnico di Torino", course: "Information Engineering", country: "Italy", degreeLevel: "Bachelor's" },
    academics: { qualifications: [{ id: "a", levelOfStudy: "12th", qualification: "Higher Secondary", institution: "Carmel Senior School", score: "88.6%", completionYear: "2026" }] },
  } as never;

  it("a correct letter passes with no blocking issue", async () => {
    mockModel([GOOD]);
    const r = await generateDocument(input);
    assert.equal(r.status, "SUCCESS");
    if (r.status === "SUCCESS") {
      assert.equal((r.qualityIssues ?? []).filter((i) => i.severity === "blocking").length, 0);
      assert.ok(r.counsellorNotes && r.counsellorNotes.length > 0);
      assert.doesNotMatch(r.document, /[-–—]/, "no dashes");
    }
  });

  it("a wrong score, a wrong city and an invented ranking trigger a repair pass that fixes them", async () => {
    const prompts = mockModel([BAD, GOOD]);
    const r = await generateDocument(input);
    assert.equal(prompts.length, 2, "one repair call");
    assert.match(prompts[1], /does not match any score|names Padova|ranking/i);
    assert.equal(r.status, "SUCCESS");
    if (r.status === "SUCCESS") {
      assert.equal((r.qualityIssues ?? []).filter((i) => i.severity === "blocking").length, 0);
      assert.doesNotMatch(r.document, /Padova|92%|ranked/);
    }
  });

  it("if the repair does not fix it, the document is returned with blocking issues so export stays blocked", async () => {
    mockModel([BAD, BAD]);
    const r = await generateDocument(input);
    assert.equal(r.status, "SUCCESS");
    if (r.status === "SUCCESS") {
      const codes = (r.qualityIssues ?? []).filter((i) => i.severity === "blocking").map((i) => i.code);
      assert.ok(codes.includes("UNSUPPORTED_SCORE"));
      assert.ok(codes.includes("WRONG_CITY"));
      assert.ok(codes.includes("UNSUPPORTED_CLAIM"));
    }
  });
});
