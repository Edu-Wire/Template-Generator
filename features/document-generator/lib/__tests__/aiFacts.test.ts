import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { DocumentData } from "@/types";
import { buildAboutMeFacts } from "../aiFacts";

describe("buildAboutMeFacts", () => {
  const data = {
    personal: { fullName: "X Y", email: "x@y.z", phone: "123", passportNumber: "P123", dateOfBirth: "2000-01-01" },
    education: [{ id: "1", qualification: "BSc", fieldOfStudy: "Biology", institution: "Uni A", finalGrade: "78%" }],
    employment: [{ id: "2", role: "Analyst", company: "Acme" }],
    skills: [{ id: "3", name: "Excel" }],
  } as unknown as DocumentData;

  it("contains CV facts and the target programme only", () => {
    const t = buildAboutMeFacts(data, { course: "MSc Data Science", university: "Brunel" });
    assert.match(t, /BSc in Biology at Uni A, grade 78%/);
    assert.match(t, /Analyst at Acme/);
    assert.match(t, /Skills: Excel/);
    assert.match(t, /Wants to study: MSc Data Science at Brunel/);
  });

  it("never leaks contact, passport or birth data", () => {
    const t = buildAboutMeFacts(data);
    for (const secret of ["x@y.z", "123", "P123", "2000-01-01", "X Y"]) assert.ok(!t.includes(secret), secret);
  });
});
