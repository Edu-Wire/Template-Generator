/**
 * features/document-generator/__tests__/customSections.test.ts
 *
 * User-defined (free title + free text) sections in the generator workspace.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { documentReducer } from "../state/documentReducer";
import {
  findCustomSection,
  getCompleteSectionOrder,
  makeCustomSectionId,
} from "../lib/customSections";
import { ALL_MOVABLE_SECTION_IDS } from "@/types";
import type { DocumentData } from "@/types";

const base: DocumentData = { personal: { fullName: "Test Student" } };

describe("Custom sections", () => {
  it("ADD_CUSTOM_SECTION stores the user's title and appends it to the section order", () => {
    const state = documentReducer(base, {
      type: "ADD_CUSTOM_SECTION",
      payload: { id: "publications", title: "Publications", content: "" },
    });
    assert.deepStrictEqual(state.customSections, [
      { id: "publications", title: "Publications", content: "" },
    ]);
    assert.deepStrictEqual(state.sectionOrder, [...ALL_MOVABLE_SECTION_IDS, "publications"]);
  });

  it("UPDATE_CUSTOM_SECTION edits title and free-text content", () => {
    let state = documentReducer(base, {
      type: "ADD_CUSTOM_SECTION",
      payload: { id: "x", title: "X", content: "" },
    });
    state = documentReducer(state, {
      type: "UPDATE_CUSTOM_SECTION",
      payload: { id: "x", patch: { title: "Projects", content: "Line one\nLine two" } },
    });
    assert.strictEqual(state.customSections?.[0].title, "Projects");
    assert.strictEqual(state.customSections?.[0].content, "Line one\nLine two");
  });

  it("DELETE_SECTION removes the custom section and its order entry", () => {
    let state = documentReducer(base, {
      type: "ADD_CUSTOM_SECTION",
      payload: { id: "refs", title: "References", content: "a" },
    });
    state = documentReducer(state, { type: "DELETE_SECTION", payload: "refs" });
    assert.deepStrictEqual(state.customSections, []);
    assert.ok(!state.sectionOrder?.includes("refs"));
  });

  it("MOVE_SECTION moves a custom section", () => {
    let state = documentReducer(base, {
      type: "ADD_CUSTOM_SECTION",
      payload: { id: "refs", title: "References", content: "a" },
    });
    const before = state.sectionOrder!.indexOf("refs");
    state = documentReducer(state, {
      type: "MOVE_SECTION",
      payload: { sectionId: "refs", direction: "up" },
    });
    assert.strictEqual(state.sectionOrder!.indexOf("refs"), before - 1);
  });

  it("MOVE_SECTION works for a custom section missing from the saved order (e.g. imported)", () => {
    const imported: DocumentData = {
      ...base,
      customSections: [{ id: "awards-x", title: "Other", content: "a" }],
    };
    const state = documentReducer(imported, {
      type: "MOVE_SECTION",
      payload: { sectionId: "awards-x", direction: "up" },
    });
    assert.ok(state.sectionOrder);
    assert.strictEqual(
      state.sectionOrder!.indexOf("awards-x"),
      ALL_MOVABLE_SECTION_IDS.length - 1
    );
  });

  it("getCompleteSectionOrder includes custom sections absent from the saved order, once", () => {
    const order = getCompleteSectionOrder({
      sectionOrder: ["aboutMe", "custom_pubs"],
      customSections: [
        { id: "pubs", title: "Publications", content: "x" },
        { id: "other", title: "Other", content: "y" },
      ],
    });
    assert.strictEqual(order.filter((id) => id === "pubs").length, 1);
    assert.ok(order.includes("other"));
    assert.ok(!order.includes("custom_pubs"));
    assert.strictEqual(order[0], "aboutMe");
  });

  it("makeCustomSectionId never collides with built-in or existing ids", () => {
    const data = { customSections: [{ id: "publications", title: "P", content: "" }] };
    assert.strictEqual(makeCustomSectionId(data, "Publications"), "publications-2");
    assert.strictEqual(makeCustomSectionId(data, "Skills"), "skills-2");
    assert.strictEqual(makeCustomSectionId(data, "!!!"), "custom");
  });

  it("findCustomSection resolves both raw and custom_-prefixed ids", () => {
    const data = { customSections: [{ id: "pubs", title: "P", content: "" }] };
    assert.ok(findCustomSection(data, "pubs"));
    assert.ok(findCustomSection(data, "custom_pubs"));
    assert.strictEqual(findCustomSection(data, "education"), undefined);
  });
});
