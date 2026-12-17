/**
 * services/ai/__tests__/masterPrompt.test.ts
 *
 * Master prompt path: document types, placeholder filling, data minimisation,
 * Counsellor notes split, dash removal and the hard rule validator.
 * (Mirrors the "Quick test before going live" checklist of the master prompt document.)
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  DOCUMENT_TYPES,
  SUPPORTED_DOCUMENT_TYPES,
  isMasterPromptDocumentType,
} from "../config/documentTypes";
import { getDocumentProfile } from "../config/documentProfiles";
import { MASTER_PLACEHOLDERS, MASTER_PROMPT_TEMPLATE, NOT_PROVIDED } from "../prompts/masterPrompt";
import {
  buildMasterPrompt,
  buildMasterPromptValues,
  findUnmappedPlaceholders,
  splitCounsellorNotes,
} from "../prompts/fillMasterPrompt";
import { normalizeDocumentData } from "../documents/normalizeDocumentData";
import { routeDocumentRequest } from "../documents/documentRouter";
import { removeDashes, validateMasterOutput } from "../validators/masterOutputValidator";

function input(documentType: string, extra: Record<string, unknown> = {}) {
  return {
    documentType,
    applicant: {
      firstName: "Asha",
      lastName: "Verma",
      fullName: "Asha Verma",
      email: "asha.verma@example-mail.in",
      phone: "+91 98765 43210",
      passportNumber: "Z1234567",
      dateOfBirth: "2001-05-24",
    },
    destination: {
      university: "Politecnico di Milano",
      country: "Italy",
      course: "MSc Computer Science",
      degreeLevel: "Master's",
    },
    academics: {
      qualifications: [
        {
          id: "1",
          levelOfStudy: "12th",
          qualification: "Senior Secondary Certificate",
          institution: "City School",
          boardOrUniversity: "CBSE",
          score: "88%",
          completionYear: "2019",
          subjects: "Physics, Chemistry, Mathematics",
        },
        {
          id: "2",
          levelOfStudy: "Undergraduate",
          qualification: "B.Tech",
          fieldOfStudy: "Computer Science",
          institution: "ABC College",
          boardOrUniversity: "XYZ University",
          score: "8.1 CGPA",
          completionYear: "2023",
          startDate: "2019-08-01",
          endDate: "2023-05-30",
        },
      ],
    },
    workExperience: [
      { position: "Intern", organisation: "Acme Labs", workingFrom: "2022", workingUpto: "2023" },
    ],
    family: { father: { name: "R Verma", occupation: "Teacher", phone: "9876500000" } },
    finance: { educationLoanAmount: "INR 20,00,000", loanProvider: "SBI" },
    ...extra,
  };
}

describe("master prompt document types", () => {
  test("the three types are supported, routed and have profiles", () => {
    for (const t of ["UNIVERSITY_SOP", "VISA_SOP", "COVER_LETTER"]) {
      assert.ok(SUPPORTED_DOCUMENT_TYPES.includes(t as never), t);
      assert.ok(isMasterPromptDocumentType(t), t);
      assert.equal(getDocumentProfile(t as never).type, t);
      assert.equal(routeDocumentRequest(input(t)).documentType, t);
    }
  });

  test("legacy types are untouched", () => {
    assert.equal(isMasterPromptDocumentType(DOCUMENT_TYPES.SOP), false);
    assert.equal(isMasterPromptDocumentType(DOCUMENT_TYPES.VISA_COVER_LETTER), false);
  });
});

describe("master prompt filling", () => {
  test("every template placeholder is known to the filler", () => {
    assert.deepEqual(findUnmappedPlaceholders(), []);
    assert.ok(MASTER_PLACEHOLDERS.length > 80);
  });

  test("no raw {{ }} text is left, even with an almost empty profile", () => {
    for (const t of ["UNIVERSITY_SOP", "VISA_SOP", "COVER_LETTER"]) {
      const prompt = buildMasterPrompt(
        normalizeDocumentData({ documentType: t, applicant: { fullName: "Only Name" } })
      );
      assert.equal(/\{\{|\}\}/.test(prompt), false, t);
      assert.ok(prompt.includes(NOT_PROVIDED), t);
    }
  });

  test("filled values reach the prompt", () => {
    const prompt = buildMasterPrompt(normalizeDocumentData(input("UNIVERSITY_SOP")));
    assert.ok(prompt.includes("Write one document of type: UNIVERSITY_SOP"));
    assert.ok(prompt.includes("Politecnico di Milano"));
    assert.ok(prompt.includes("MSc Computer Science"));
    assert.ok(prompt.includes("ABC College"));
    assert.ok(prompt.includes("2019 to 2023"));
    assert.ok(prompt.includes("Acme Labs"));
  });

  test("passport and date of birth are never sent", () => {
    for (const t of ["UNIVERSITY_SOP", "VISA_SOP", "COVER_LETTER"]) {
      const prompt = buildMasterPrompt(normalizeDocumentData(input(t)));
      assert.equal(prompt.includes("Z1234567"), false, t);
      assert.equal(prompt.includes("2001-05-24"), false, t);
      assert.equal(prompt.includes("9876500000"), false, t);
    }
  });

  test("contact details are sent for a cover letter only", () => {
    const cover = buildMasterPromptValues(normalizeDocumentData(input("COVER_LETTER")));
    const sop = buildMasterPromptValues(normalizeDocumentData(input("UNIVERSITY_SOP")));
    assert.equal(cover.email, "asha.verma@example-mail.in");
    assert.equal(sop.email, "");
    assert.equal(sop.phone, "");
  });

  test("finance is sent for a visa SOP only", () => {
    const visa = buildMasterPromptValues(normalizeDocumentData(input("VISA_SOP")));
    const uni = buildMasterPromptValues(normalizeDocumentData(input("UNIVERSITY_SOP")));
    const cover = buildMasterPromptValues(normalizeDocumentData(input("COVER_LETTER")));
    assert.equal(visa.loan_amount, "INR 20,00,000");
    assert.equal(uni.loan_amount, "");
    assert.equal(cover.loan_amount, "");
  });

  test("optional master inputs and options are passed through", () => {
    const data = normalizeDocumentData(
      input("COVER_LETTER", {
        wordLimit: 250,
        letterDate: "14 December 2026",
        universityAddress: "Piazza Leonardo da Vinci 32, Milano",
        masterInputs: { extracurriculars: "Chess club" },
      })
    );
    const v = buildMasterPromptValues(data);
    assert.equal(v.word_limit, "250");
    assert.equal(v.letter_date, "14 December 2026");
    assert.equal(v.university_address, "Piazza Leonardo da Vinci 32, Milano");
    assert.equal(v.extracurriculars, "Chess club");
  });

  test("template keeps its hard rules", () => {
    assert.ok(MASTER_PROMPT_TEMPLATE.includes("Do not use the hyphen or dash character"));
    assert.ok(MASTER_PROMPT_TEMPLATE.includes("Never name ITR or Form 16"));
  });
});

describe("master prompt output handling", () => {
  test("splitCounsellorNotes separates the document from the notes", () => {
    const out = splitCounsellorNotes(
      "Dear Committee,\n\nI am Asha.\n\nSincerely,\nAsha\n\nCounsellor notes\n1. Add GIC amount\n- Add gap reason"
    );
    assert.equal(out.document.includes("Counsellor notes"), false);
    assert.ok(out.document.endsWith("Asha"));
    assert.deepEqual(out.counsellorNotes, ["Add GIC amount", "Add gap reason"]);
  });

  test("splitCounsellorNotes works without notes", () => {
    const out = splitCounsellorNotes("Just the letter.");
    assert.equal(out.document, "Just the letter.");
    assert.deepEqual(out.counsellorNotes, []);
  });

  test("removeDashes rephrases hyphens and dashes and keeps e-mail addresses", () => {
    const out = removeDashes(
      "My long-term goal — to work in real-world projects – began in 2019-2023.\nWrite to asha-v@mail-host.in\n- bullet"
    );
    assert.equal(/[-–—]/.test(out.replace(/asha-v@mail-host\.in/, "")), false);
    assert.ok(out.includes("long term goal"));
    assert.ok(out.includes("2019 to 2023"));
    assert.ok(out.includes("asha-v@mail-host.in"));
  });

  test("validator flags identifiers, ITR, placeholders and dashes", () => {
    const data = normalizeDocumentData(input("UNIVERSITY_SOP"));
    const bad =
      "My passport Z1234567, born 2001-05-24, ITR filed. NOT_PROVIDED. Reach me at asha.verma@example-mail.in. long-term.";
    const types = validateMasterOutput(bad, data).map((i) => i.type);
    for (const t of [
      "IDENTIFIER",
      "ITR_OR_FORM16",
      "PLACEHOLDER",
      "CONTACT_OUTSIDE_COVER_LETTER",
      "DASH",
    ]) {
      assert.ok(types.includes(t as never), t);
    }
  });

  test("validator passes a clean document", () => {
    const data = normalizeDocumentData(input("UNIVERSITY_SOP"));
    const clean =
      "I studied Computer Science at ABC College and now want to study at Politecnico di Milano.";
    assert.deepEqual(validateMasterOutput(clean, data), []);
  });

  test("cover letter may carry its own contact details; money words are visa only", () => {
    const cover = normalizeDocumentData(input("COVER_LETTER"));
    const letter = "Sincerely,\nAsha Verma\nasha.verma@example-mail.in\n+91 98765 43210";
    assert.deepEqual(
      validateMasterOutput(letter, cover).filter((i) => i.blocking),
      []
    );
    const uni = normalizeDocumentData(input("UNIVERSITY_SOP"));
    const money = validateMasterOutput("My family will pay through an education loan.", uni);
    assert.equal(money.some((i) => i.type === "MONEY_OUTSIDE_VISA"), true);
    const visa = normalizeDocumentData(input("VISA_SOP"));
    assert.deepEqual(
      validateMasterOutput("I have an education loan of INR 20,00,000 from SBI.", visa),
      []
    );
  });
});
