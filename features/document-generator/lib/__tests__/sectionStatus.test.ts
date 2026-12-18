import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { DocumentData } from "@/types";
import { captureCrmBaseline } from "../crmRefresh";
import { applyHiddenSections, getProfileCompletion, getSectionSource, getSectionStatus } from "../sectionStatus";

const base = (over: Partial<DocumentData> = {}): DocumentData =>
  ({
    personal: { fullName: "Test Person", email: "t@example.com", phone: "+91 98765 43210", nationality: "Indian" },
    education: [{ id: "e1", institution: "Uni", startDate: "2020-01-01", endDate: "2023-01-01" }],
    ...over,
  }) as DocumentData;

describe("sectionStatus", () => {
  it("flags missing and invalid personal fields", () => {
    const d = base({ personal: { fullName: "A", email: "bad", phone: "" } as DocumentData["personal"] });
    const s = getSectionStatus(d, "personalDetails");
    assert.equal(s.validity, "invalid");
    assert.ok(s.messages.some((m) => /Email address looks invalid/.test(m)));
    assert.ok(s.messages.some((m) => /Missing: Phone/.test(m)));
  });

  it("flags end date before start date", () => {
    const d = base({ education: [{ id: "e1", institution: "U", startDate: "2023-01-01", endDate: "2020-01-01" }] as DocumentData["education"] });
    assert.equal(getSectionStatus(d, "education").validity, "invalid");
  });

  it("reports crm -> edited when a baseline value changes", () => {
    const d = base();
    d.meta = { schemaVersion: 2, crmBaseline: captureCrmBaseline(d) };
    assert.equal(getSectionSource(d, "education"), "crm");
    d.education![0].institution = "Other Uni";
    assert.equal(getSectionSource(d, "education"), "edited");
  });

  it("empty sections are missing and AI source is honoured", () => {
    const d = base({ aboutMe: "Hello" });
    assert.equal(getSectionSource(d, "skills"), "missing");
    assert.equal(getSectionSource(d, "aboutMe"), "manual");
    d.meta = { schemaVersion: 2, fieldSource: { aboutMe: "ai" } };
    assert.equal(getSectionSource(d, "aboutMe"), "ai");
  });

  it("hidden sections are removed from the copy only", () => {
    const d = base({ aboutMe: "Keep me" });
    d.meta = { schemaVersion: 2, hiddenSections: ["education", "aboutMe"] };
    const v = applyHiddenSections(d);
    assert.equal(v.education?.length, 0);
    assert.equal(v.aboutMe, "");
    assert.equal(d.education?.length, 1);
    assert.equal(d.aboutMe, "Keep me");
  });

  it("completion ignores hidden sections", () => {
    const d = base({ aboutMe: "x" });
    const all = ["personalDetails", "aboutMe", "education", "skills"];
    assert.equal(getProfileCompletion(d, all).filled, 3);
    d.meta = { schemaVersion: 2, hiddenSections: ["skills"] };
    assert.equal(getProfileCompletion(d, all).percent, 100);
  });
});
