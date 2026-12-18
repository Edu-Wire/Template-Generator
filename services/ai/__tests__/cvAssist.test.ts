import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  findInventedNumbers,
  setMockTransformationHandler,
  transformText,
} from "../transforms/textTransformationService";

afterEach(() => setMockTransformationHandler(null));

describe("CV assist modes", () => {
  it("detects numbers that are not in the input", () => {
    assert.deepEqual(findInventedNumbers("Worked 6 months", "Worked 6 months and raised sales 40%"), ["40%"]);
    assert.deepEqual(findInventedNumbers("Scored 88%", "Scored 88%"), []);
  });

  it("rejects an improved description that invents a metric", async () => {
    setMockTransformationHandler(async () => "Built dashboards and increased revenue by 35%.");
    const r = await transformText({ text: "Built dashboards for the sales team", mode: "IMPROVE_DESCRIPTION" });
    assert.equal(r.success, false);
    assert.equal(r.error?.code, "FACT_PRESERVATION_FAILED");
  });

  it("rejects an invented tool", async () => {
    setMockTransformationHandler(async () => "Built dashboards using Tableau.");
    const r = await transformText({ text: "Built dashboards for the sales team", mode: "REWRITE_RESPONSIBILITIES" });
    assert.equal(r.success, false);
  });

  it("accepts a faithful rewrite", async () => {
    setMockTransformationHandler(async () => "Built dashboards for the sales team.");
    const r = await transformText({ text: "built dashboard for sales team", mode: "GRAMMAR_ONLY" });
    assert.equal(r.success, true);
    assert.equal(r.originalText, "built dashboard for sales team");
  });

  it("About Me generation does not need every fact repeated but may not add numbers", async () => {
    setMockTransformationHandler(async () => "I completed a BSc in Biology and want to study Data Science.");
    const ok = await transformText({ text: "BSc Biology 2021, 78%, target MSc Data Science", mode: "GENERATE_ABOUT_ME" });
    assert.equal(ok.success, true);
    setMockTransformationHandler(async () => "I completed a BSc in Biology in 2019.");
    const bad = await transformText({ text: "BSc Biology 2021, 78%, target MSc Data Science", mode: "GENERATE_ABOUT_ME" });
    assert.equal(bad.success, false);
  });

  it("legacy Hinglish mode still requires all numbers", async () => {
    setMockTransformationHandler(async () => "I scored well.");
    const r = await transformText({ text: "mujhe 88 marks mile", mode: "HINGLISH_TO_ENGLISH" });
    assert.equal(r.success, false);
  });
});
