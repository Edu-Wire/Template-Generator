import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDocumentDeterministically } from "../normalizers/deterministicParser";

// Europass PDFs put field labels, values and bullet markers on separate lines.
const TEXT = [
  "Test Person",
  "Passport:", "X0000000",
  "Place of birth:", "Example City, Example State",
  "Gender:", "Male",
  "EDUCATION AND TRAINING",
  "Grade 12th",
  "Example Public School",
  "[ 01/04/2026 – 13/02/2027 ]",
  "Website:", "https://www.example.org/",
  "SKILLS",
  "•", "Creative Thinking",
  "•", "Decision-Making",
  "•", "Leadership Potential",
  "CERTIFICATIONS",
  "•", "2. Certificate of Appreciation",
  "[ 12-07-2026 ]",
].join("\n");

test("labels, values, bullet items and entry titles are not treated as headings", () => {
  const { candidateData } = parseDocumentDeterministically(TEXT);
  assert.deepEqual(candidateData.customSections?.map((c) => c.title) ?? [], []);
  assert.deepEqual(candidateData.skills?.map((s) => s.name), ["Creative Thinking", "Decision-Making", "Leadership Potential"]);
});
