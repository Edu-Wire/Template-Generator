import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { EducationEntry } from "@/types";
import { dedupeEducationEntries } from "../utils/educationDedupe";

const rec = (a: string, g: string, b = "Nil") => `Address: ${a} | Final grade: ${g} | Language of instruction: English | Backlogs: ${b}`;

const crm: EducationEntry[] = [
  { id: "1", qualification: "B.com ( Economics )", institution: "The Bhopal School of Social Sciences", startDate: "2024-07-10", endDate: "2027-05-15", finalGrade: "6.65/10", description: rec("Bhopal, India", "6.65/10", "1") },
  { id: "2", qualification: "Grade 12th", endDate: "2024-05-13", finalGrade: "64.20%/Percentage", description: "Address: India | Final grade: 64.20%/Percentage" },
  { id: "3", qualification: "Grade 12th", endDate: "2024-05-13", description: "Address: India" },
  { id: "4", qualification: "Commerce", institution: "Jawaharlal Nehru Sch Habibganj Bhel Bhopal Mp", startDate: "2023-04-05", endDate: "2024-05-13", finalGrade: "64.20%/100", description: rec("Bhopal, India", "64.20%/100") },
  { id: "5", qualification: "Grade 10th", institution: "Jawaharlal Nehru Sch Habibganj Bhel Bhopal Mp", startDate: "2021-04-03", endDate: "2022-07-22", finalGrade: "70.00%/100", description: rec("Bhopal, India", "70.00%/100") },
  { id: "6", qualification: "Grade 10th", institution: "JAWAHARLAL NEHRU SCH HABIBGANJ BHEL BHOPAL MP", endDate: "2022-07-22", finalGrade: "70.00%/Percentage", description: "Address: Bhopal, India | Final grade: 70.00%/Percentage" },
];

describe("education duplicates from the CRM", () => {
  it("hides poorer copies of the same record and keeps everything else", () => {
    const out = dedupeEducationEntries(crm).map((e) => e.id);
    assert.deepEqual(out, ["1", "4", "5"]);
  });

  it("keeps rows that differ in date, grade number or institution", () => {
    const rows: EducationEntry[] = [
      { id: "a", qualification: "Grade 12th", endDate: "2024-05-13", finalGrade: "64%" },
      { id: "b", qualification: "Grade 12th", endDate: "2023-05-13", finalGrade: "64%" },
      { id: "c", qualification: "Grade 12th", endDate: "2024-05-13", finalGrade: "55%" },
      { id: "d", qualification: "Grade 12th", institution: "School One", endDate: "2024-05-13", finalGrade: "64%" },
      { id: "e", qualification: "Grade 12th", institution: "School Two", endDate: "2024-05-13", finalGrade: "64%" },
    ];
    // "a" is a bare row covered by a fuller one; every real difference is kept.
    assert.deepEqual(dedupeEducationEntries(rows).map((e) => e.id).sort(), ["b", "c", "d", "e"]);
  });

  it("keeps a lone entry and an exact pair once (the first)", () => {
    const one = [crm[0]];
    assert.deepEqual(dedupeEducationEntries(one), one);
    const pair = [{ ...crm[4], id: "x" }, { ...crm[4], id: "y" }];
    assert.deepEqual(dedupeEducationEntries(pair).map((e) => e.id), ["x"]);
  });

  it("does not change the input or drop rows with extra facts", () => {
    const rows: EducationEntry[] = [
      { id: "p", qualification: "Grade 10th", institution: "S", endDate: "2022-07-22", finalGrade: "70%", description: "Address: Bhopal" },
      { id: "q", qualification: "Grade 10th", institution: "S", endDate: "2022-07-22", finalGrade: "70%", description: "Address: Bhopal | Backlogs: 2" },
    ];
    const copy = JSON.parse(JSON.stringify(rows));
    const out = dedupeEducationEntries(rows);
    assert.deepEqual(rows, copy);
    assert.deepEqual(out.map((e) => e.id), ["q"], "p adds nothing beyond q");
  });
});
