import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { prepareExportData, DEFAULT_DECLARATION } from "../prepareExportData";
import type { DocumentData } from "@/types";

describe("declaration is always in the CV", () => {
  const empty: DocumentData = { personal: { fullName: "A" } };

  it("prints the standard statement when the user wrote none", () => {
    for (const p of ["preview", "pdf", "docx", "inline"] as const) {
      assert.equal(prepareExportData(empty, p).declaration, DEFAULT_DECLARATION);
    }
  });

  it("keeps the user's own text", () => {
    assert.equal(prepareExportData({ ...empty, declaration: "Mine" }, "pdf").declaration, "Mine");
  });

  it("cannot be hidden, and is added to a saved order that lacks it", () => {
    const d: DocumentData = {
      ...empty,
      declaration: "Mine",
      sectionOrder: ["aboutMe"],
      meta: { hiddenSections: ["declaration"] },
    };
    const out = prepareExportData(d, "pdf");
    assert.equal(out.declaration, "Mine");
    assert.ok(out.sectionOrder?.includes("declaration"));
  });

  it("does not alter stored data for flat/embed round trips", () => {
    assert.equal(prepareExportData(empty, "flat").declaration, undefined);
  });
});
