import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { deriveOrderFromText } from "../normalizers/documentOrder";
import type { DocumentData } from "@/types";

const data: DocumentData = {
  aboutMe: "x",
  education: [{ id: "1" }],
  languages: [{ id: "l" }],
  motherTongue: "Urdu",
  englishCertificate: { examName: "IELTS", score: "7.0" },
  recommendations: [{ id: "r" }],
  hobbies: [{ id: "h", name: "Writing" }],
  skills: [{ id: "s", name: "HTML" }],
  skillsTitle: "TECHNICAL SKILLS",
  volunteering: [{ id: "v" }],
  declaration: "d",
} as DocumentData;

const EXPECTED = [
  "aboutMe", "education", "languages", "englishCertificate", "recommendations",
  "hobbies", "skills", "volunteering", "declaration",
];

const lines = [
  "Ezaan Reyaz", "ABOUT ME", "I am...", "EDUCATION AND TRAINING", "Bachelor", "LANGUAGE SKILLS", "Mother tongue(s): Urdu",
  "IELTS", "International English Language Testing System", "RECOMMENDATIONS", "Name: S", "HOBBIES AND INTERESTS",
  "Writing", "TECHNICAL SKILLS", "Basic Programming", "VOLUNTEERING / COMMUNITY ENGAGEMENT", "NGO", "DECLARATION", "I hereby",
];

describe("deriveOrderFromText", () => {
  it("keeps the uploaded order (line-separated text)", () => {
    assert.deepEqual(deriveOrderFromText(lines.join("\n"), data, []), EXPECTED);
  });
  it("keeps the uploaded order (flattened text)", () => {
    const flat = lines.join("").replace("Ezaan ReyazABOUT ME", "Ezaan ReyazPassport: AM1ABOUT ME");
    assert.deepEqual(deriveOrderFromText(flat, data, []), EXPECTED);
  });
});
