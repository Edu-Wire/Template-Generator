/**
 * University SOP letter layout for the Full Document generator:
 * title, "Dear Admissions Committee,", justified paragraphs, "Yours sincerely," + name.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import mammoth from "mammoth";
import {
  buildSopLetter,
  distributeParagraphsToSections,
  sopLetterToExportSections,
  sopLetterToText,
} from "../lib/formatSopLetter";
import { POST as exportDocx } from "@/app/api/export/docx/route";
import { POST as exportPdf } from "@/app/api/export/pdf/route";
import { testSessionCookie } from "@/lib/auth/__tests__/testSession";

const BODY = "I am Aafia Ameen from Bangalore.\n\nI want to study Information Engineering at Politecnico di Torino.";

describe("buildSopLetter", () => {
  it("wraps a body in the approved layout", () => {
    const l = buildSopLetter(BODY, "Aafia Ameen");
    assert.equal(l.title, "STATEMENT OF PURPOSE");
    assert.equal(l.salutation, "Dear Admissions Committee,");
    assert.equal(l.closing, "Yours sincerely,");
    assert.equal(l.signerName, "Aafia Ameen");
    assert.equal(l.paragraphs.length, 2);
  });

  it("removes a title, greeting and sign off the model wrote itself", () => {
    const written =
      "STATEMENT OF PURPOSE\n\nDear Admissions Committee,\n\n" + BODY + "\n\nSincerely,\nAafia Ameen";
    const l = buildSopLetter(written, "Aafia Ameen");
    assert.deepEqual(l.paragraphs, buildSopLetter(BODY, "Aafia Ameen").paragraphs);
    const text = sopLetterToText(l);
    assert.equal(text.match(/Dear Admissions Committee,/g)?.length, 1);
    assert.equal(text.match(/Aafia Ameen\s*$/g)?.length, 1);
    assert.equal(/Sincerely,/.test(text), false);
  });

  it("handles other greetings, 'Yours faithfully' and a bare name at the end", () => {
    const l = buildSopLetter("Dear Sir or Madam,\n\nPara one.\n\nPara two.\n\nYours faithfully,\nAafia", "Aafia");
    assert.deepEqual(l.paragraphs, ["Para one.", "Para two."]);
    const bare = buildSopLetter("Para one.\n\nPara two.\n\nAafia Ameen", "Aafia Ameen");
    assert.deepEqual(bare.paragraphs, ["Para one.", "Para two."]);
  });

  it("keeps a closing paragraph that only starts like a sign off", () => {
    const l = buildSopLetter("Para one.\n\nThank you for your time and consideration of my application.", "A B");
    assert.equal(l.paragraphs.length, 2);
  });

  it("treats single line breaks as paragraph breaks and joins wrapped lines", () => {
    assert.deepEqual(buildSopLetter("One.\nTwo.\nThree.", "A").paragraphs, ["One.", "Two.", "Three."]);
    assert.deepEqual(buildSopLetter("One\nwrapped.\n\nTwo.", "A").paragraphs, ["One wrapped.", "Two."]);
  });

  it("does not fail on empty input or a missing name", () => {
    const l = buildSopLetter("", "");
    assert.deepEqual(l.paragraphs, []);
    assert.equal(l.signerName, "");
  });
});

describe("distributeParagraphsToSections", () => {
  const ids = ["a", "b", "c", "d"];

  it("fills sections in order and leaves the rest empty", () => {
    assert.deepEqual(distributeParagraphsToSections(["p1", "p2"], ids), { a: "p1", b: "p2", c: "", d: "" });
  });

  it("fills every section when the counts match", () => {
    assert.deepEqual(distributeParagraphsToSections(["1", "2", "3", "4"], ids), { a: "1", b: "2", c: "3", d: "4" });
  });

  it("puts the extra paragraphs into the last section, separated by a blank line", () => {
    const out = distributeParagraphsToSections(["1", "2", "3", "4", "5", "6"], ids);
    assert.deepEqual(out, { a: "1", b: "2", c: "3", d: "4\n\n5\n\n6" });
  });

  it("never loses a paragraph", () => {
    for (const n of [0, 1, 3, 4, 9]) {
      const paras = Array.from({ length: n }, (_, i) => `p${i}`);
      const joined = Object.values(distributeParagraphsToSections(paras, ids)).filter(Boolean).join("\n\n");
      assert.equal(joined, paras.join("\n\n"));
    }
  });
});

describe("export of the Full Document SOP uses the approved layout", () => {
  const letter = buildSopLetter(
    "STATEMENT OF PURPOSE\nDear Admissions Committee,\n\n" + BODY + "\n\nYours sincerely,\nAafia Ameen",
    "Aafia Ameen"
  );
  const payload = {
    title: "Statement of Purpose",
    studentName: "Aafia Ameen",
    documentType: "UNIVERSITY_SOP",
    sections: sopLetterToExportSections(letter),
  };
  const post = (url: string) =>
    new NextRequest(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: testSessionCookie() },
      body: JSON.stringify(payload),
    });

  it("Word document: title, one greeting, paragraphs, one sign off", async () => {
    const res = await exportDocx(post("http://localhost/api/export/docx"));
    assert.equal(res.status, 200);
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(await res.arrayBuffer()) });
    const text = value.trim();
    assert.ok(text.startsWith("STATEMENT OF PURPOSE"));
    assert.equal(text.match(/Dear Admissions Committee,/g)?.length, 1);
    assert.ok(text.indexOf("Dear Admissions Committee,") < text.indexOf("I am Aafia Ameen"));
    assert.equal(text.match(/Yours sincerely,/g)?.length, 1);
    assert.ok(/Yours sincerely,\s*Aafia Ameen$/.test(text));
  });

  it("PDF: greeting and sign off appear once", async () => {
    const res = await exportPdf(post("http://localhost/api/export/pdf"));
    assert.equal(res.status, 200);
    const pdf = Buffer.from(await res.arrayBuffer()).toString("latin1");
    assert.equal(pdf.match(/Dear Admissions Committee,/g)?.length, 1);
    assert.equal(pdf.match(/Yours sincerely,/g)?.length, 1);
  });
});
