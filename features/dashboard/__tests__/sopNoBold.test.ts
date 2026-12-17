/**
 * A University SOP prints plain text: the student's name and CRM facts are not bold.
 * Only the name in the sign off ("Yours sincerely," + bold name) stays bold.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import mammoth from "mammoth";
import { docSectionsToHtml } from "../utils/docSectionsToHtml";
import { POST as exportDocx } from "@/app/api/export/docx/route";
import { testSessionCookie } from "@/lib/auth/__tests__/testSession";

const MARKED = "My name is **Aafia Ameen** and I will study at **Politecnico di Torino** with **85%**.";

describe("University SOP has no bold CRM facts", () => {
  it("Studio HTML: body is plain, only the sign off name is bold", () => {
    const html = docSectionsToHtml(
      [{ heading: "Student Introduction", content: MARKED }],
      "SOP",
      "Aafia Ameen – Statement of Purpose (Politecnico di Torino)"
    );
    assert.ok(html.includes("My name is Aafia Ameen and I will study at Politecnico di Torino with 85%."));
    assert.equal(html.includes("**"), false);
    // The title and the sign off name are the only bold parts.
    assert.equal(html.match(/<strong>/g)?.length, 2);
    assert.ok(html.includes("<strong>Aafia Ameen</strong>"));
  });

  it("Word export: body runs are not bold", async () => {
    const req = new NextRequest("http://localhost/api/export/docx", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: testSessionCookie() },
      body: JSON.stringify({
        studentName: "Aafia Ameen",
        documentType: "UNIVERSITY_SOP",
        sections: [{ title: "Body", content: MARKED }],
      }),
    });
    const res = await exportDocx(req);
    assert.equal(res.status, 200);
    const buffer = Buffer.from(await res.arrayBuffer());
    const { value: html } = await mammoth.convertToHtml({ buffer });
    const bold = Array.from(html.matchAll(/<strong>(.*?)<\/strong>/g), (m) => m[1]);
    assert.deepEqual(bold, ["STATEMENT OF PURPOSE", "Aafia Ameen"].filter((t) => bold.includes(t)));
    assert.equal(html.includes("**"), false);
    assert.ok(html.includes("My name is Aafia Ameen and I will study at Politecnico di Torino with 85%."));
    // "Politecnico di Torino" and "85%" are not wrapped in bold.
    assert.equal(bold.includes("Politecnico di Torino"), false);
    assert.equal(bold.includes("85%"), false);
  });
});
