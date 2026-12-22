import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { normalizeRecommendationText } from "../normalizers/recommendationText";

describe("normalizeRecommendationText", () => {
  it("restores paragraphs and contact lines from flattened text", () => {
    const out = normalizeRecommendationText(
      "I am pleased to recommend Mr. Ezaan Reyaz.He has studied C Programming.I strongly recommend him.Phone: (+91) 8299825130Email: saumya.s@iul.ac.in"
    );
    assert.equal(
      out,
      [
        "I am pleased to recommend Mr. Ezaan Reyaz.",
        "He has studied C Programming.",
        "I strongly recommend him.",
        "Phone: (+91) 8299825130",
        "Email: saumya.s@iul.ac.in",
      ].join("\n")
    );
  });
  it("leaves well-formed text unchanged", () => {
    const t = "First paragraph.\nSecond paragraph.\nPhone: (+91) 1\nEmail: a@b.in";
    assert.equal(normalizeRecommendationText(t), t);
  });
});

import { sanitizeEnglishCertificate } from "../normalizers/aiResumeClassifier";
describe("sanitizeEnglishCertificate", () => {
  it("drops an issuingBody that repeats the exam heading", () => {
    const c = sanitizeEnglishCertificate({ examName: "IELTS", issuingBody: "International English Language Testing System" });
    assert.equal(c.issuingBody, undefined);
  });
  it("keeps genuinely extra lines", () => {
    const c = sanitizeEnglishCertificate({ examName: "IELTS", issuingBody: "Candidate No - 123" });
    assert.equal(c.issuingBody, "Candidate No - 123");
  });
});
