import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { DocumentData } from "@/types";
import { applyCrmRefresh, captureCrmBaseline, planCrmRefresh } from "../crmRefresh";

const crmV1: DocumentData = {
  personal: { fullName: "Ana Perez", email: "ana@example.com", phone: "+34 600 000 001" },
  education: [{ id: "q1", institution: "Universidad A", qualification: "BSc Biology", finalGrade: "8.2/10" }],
  employment: [{ id: "w1", role: "Lab Assistant", company: "BioLab" }],
};

function cvFromCrm(crm: DocumentData): DocumentData {
  return { ...JSON.parse(JSON.stringify(crm)), meta: { schemaVersion: 2, crmBaseline: captureCrmBaseline(crm) } };
}

describe("CRM refresh", () => {
  it("reports up to date when the CRM did not change", () => {
    const plan = planCrmRefresh(cvFromCrm(crmV1), crmV1);
    assert.equal(plan.isUpToDate, true);
  });

  it("auto-updates untouched fields when the CRM changed", () => {
    const cv = cvFromCrm(crmV1);
    const latest: DocumentData = { ...crmV1, personal: { ...crmV1.personal, phone: "+34 600 000 999" } };
    const plan = planCrmRefresh(cv, latest);
    assert.equal(plan.conflicts.length, 0);
    assert.deepEqual(plan.autoUpdates.map((u) => [u.path, u.to]), [["personal.phone", "+34 600 000 999"]]);
    const next = applyCrmRefresh(cv, latest, plan);
    assert.equal(next.personal?.phone, "+34 600 000 999");
    assert.equal(next.meta?.crmBaseline?.["personal.phone"], "+34 600 000 999");
    assert.equal(next.meta?.fieldSource?.["personal.phone"], "crm");
  });

  it("never overwrites a counsellor edit: it becomes a conflict, kept by default", () => {
    const cv = cvFromCrm(crmV1);
    cv.personal = { ...cv.personal, email: "ana.work@example.com" }; // counsellor edit
    const latest: DocumentData = { ...crmV1, personal: { ...crmV1.personal, email: "ana.new@example.com" } };
    const plan = planCrmRefresh(cv, latest);
    assert.equal(plan.autoUpdates.length, 0);
    assert.equal(plan.conflicts.length, 1);
    assert.equal(plan.conflicts[0].currentValue, "ana.work@example.com");
    assert.equal(plan.conflicts[0].crmValue, "ana.new@example.com");

    const kept = applyCrmRefresh(cv, latest, plan);
    assert.equal(kept.personal?.email, "ana.work@example.com");
    // Same conflict is not re-raised until the CRM changes again
    assert.equal(planCrmRefresh(kept, latest).conflicts.length, 0);
  });

  it("applies the CRM value only when the counsellor chooses it", () => {
    const cv = cvFromCrm(crmV1);
    cv.personal = { ...cv.personal, email: "ana.work@example.com" };
    const latest: DocumentData = { ...crmV1, personal: { ...crmV1.personal, email: "ana.new@example.com" } };
    const plan = planCrmRefresh(cv, latest);
    const next = applyCrmRefresh(cv, latest, plan, { "personal.email": "use-crm" });
    assert.equal(next.personal?.email, "ana.new@example.com");
  });

  it("does not flag a conflict when CV edit already equals the new CRM value", () => {
    const cv = cvFromCrm(crmV1);
    cv.personal = { ...cv.personal, phone: "+34 600 000 999" };
    const latest: DocumentData = { ...crmV1, personal: { ...crmV1.personal, phone: "+34 600 000 999" } };
    const plan = planCrmRefresh(cv, latest);
    assert.equal(plan.conflicts.length, 0);
  });

  it("handles list entries by stable id and adds new CRM entries", () => {
    const cv = cvFromCrm(crmV1);
    cv.education = [{ ...cv.education![0], finalGrade: "Distinction" }]; // counsellor edit
    const latest: DocumentData = {
      ...crmV1,
      education: [
        { id: "q1", institution: "Universidad A", qualification: "BSc Biology", finalGrade: "8.4/10" },
        { id: "q2", institution: "Universidad B", qualification: "MSc Genetics" },
      ],
    };
    const plan = planCrmRefresh(cv, latest);
    assert.deepEqual(plan.newEntries, [{ section: "education", id: "q2" }]);
    assert.equal(plan.conflicts[0].path, "education.q1.finalGrade");
    const next = applyCrmRefresh(cv, latest, plan);
    assert.equal(next.education?.length, 2);
    assert.equal(next.education?.[0].finalGrade, "Distinction", "edit preserved");
    assert.equal(next.education?.[1].institution, "Universidad B");
  });

  it("keeps CV content when the CRM drops a value or an entry, and does not mutate inputs", () => {
    const cv = cvFromCrm(crmV1);
    const snapshot = JSON.stringify(cv);
    const latest: DocumentData = { personal: { fullName: "Ana Perez" } };
    const plan = planCrmRefresh(cv, latest);
    const next = applyCrmRefresh(cv, latest, plan);
    assert.equal(next.personal?.email, "ana@example.com");
    assert.equal(next.employment?.length, 1);
    assert.equal(JSON.stringify(cv), snapshot);
  });

  it("legacy drafts without a baseline treat changed CRM values as conflicts only if the CV differs", () => {
    const legacy: DocumentData = { personal: { fullName: "Ana Perez", email: "old@example.com" } };
    const latest: DocumentData = { personal: { fullName: "Ana Perez", email: "new@example.com" } };
    const plan = planCrmRefresh(legacy, latest);
    // No baseline: CV value (old) != baseline (undefined) and != latest -> never silently overwritten
    assert.equal(plan.autoUpdates.length, 0);
    assert.equal(plan.conflicts.length, 1);
  });
});
