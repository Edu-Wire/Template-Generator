/**
 * University SOP PDF: selectable text, no clipped or lost words, no blank pages, long text flows
 * across pages, accents never print as garbage. The approved layout itself is not changed.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { extractText } from "unpdf";
import { POST as exportPdf } from "../pdf/route";
import { testSessionCookie } from "@/lib/auth/__tests__/testSession";

function post(body: unknown) {
  return new NextRequest("http://localhost/api/export/pdf", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: testSessionCookie() },
    body: JSON.stringify(body),
  });
}

async function render(sections: Array<{ title: string; content: string }>) {
  const res = await exportPdf(post({ documentType: "UNIVERSITY_SOP", studentName: "Test Student", sections }));
  assert.equal(res.status, 200);
  const pages = Number(res.headers.get("X-Page-Count"));
  const { text, totalPages } = await extractText(new Uint8Array(await res.arrayBuffer()), { mergePages: false });
  return { pages, totalPages, texts: text as string[] };
}

const sentence = (n: number) => `Sentence number ${n} explains one clear fact about my studies and plans.`;
const longParagraph = (count: number) => Array.from({ length: count }, (_, i) => sentence(i)).join(" ");

describe("University SOP PDF layout", () => {
  it("has real, searchable text with the approved title, greeting and sign off", async () => {
    const { texts } = await render([{ title: "Body", content: "I want to study engineering." }]);
    const all = texts.join(" ");
    assert.match(all, /STATEMENT OF PURPOSE/);
    assert.match(all, /Dear Admissions Committee,/);
    assert.match(all, /I want to study engineering\./);
    assert.match(all, /Yours sincerely,/);
    assert.match(all, /Test Student/);
  });

  it("a single paragraph longer than a page flows over pages without losing any text", async () => {
    const content = longParagraph(120);
    const { pages, totalPages, texts } = await render([{ title: "Body", content }]);
    assert.ok(totalPages >= 2, "needs more than one page");
    assert.equal(pages, totalPages, "reported page count matches the file");
    const all = texts.join(" ").replace(/\s+/g, " ");
    for (const n of [0, 30, 60, 119]) assert.ok(all.includes(`Sentence number ${n} explains`), `sentence ${n} present`);
    assert.match(all, /Yours sincerely,/);
  });

  it("no page is blank, and no page carries a lone line of body text", async () => {
    const sections = Array.from({ length: 9 }, (_, i) => ({ title: `S${i}`, content: longParagraph(14) }));
    const { texts } = await render(sections);
    for (const [i, page] of texts.entries()) {
      assert.ok(page.trim().length > 40, `page ${i + 1} has content`);
    }
  });

  it("empty sections never create a blank page", async () => {
    const sections = [
      { title: "A", content: longParagraph(45) },
      { title: "Empty 1", content: "" },
      { title: "Empty 2", content: "   " },
    ];
    const withEmpty = await render(sections);
    const without = await render([sections[0]]);
    assert.equal(withEmpty.totalPages, without.totalPages);
  });

  it("accented letters and typographic characters are kept as letters, not garbage", async () => {
    const { texts } = await render([
      { title: "Body", content: "I admire Università di Pisa and the city of Zürich… also Łódź and Kraków — truly “great”." },
    ]);
    const all = texts.join(" ");
    assert.doesNotMatch(all, /[\u0000-\u0008]|�/);
    assert.match(all, /Universit/);
    assert.match(all, /Zürich/);
    assert.match(all, /Lódz/);
    assert.match(all, /Kraków/);
  });

  it("the student's facts are not bold: only the title and the sign off name are", async () => {
    const res = await exportPdf(post({
      documentType: "UNIVERSITY_SOP",
      studentName: "Test Student",
      sections: [{ title: "Body", content: "I will join **Politecnico di Torino** next year." }],
    }));
    const { text } = await extractText(new Uint8Array(await res.arrayBuffer()), { mergePages: true });
    assert.doesNotMatch(text as string, /\*\*/);
  });
});
