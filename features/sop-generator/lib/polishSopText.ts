/**
 * Final wording fixes for a University SOP, applied wherever the letter is shown or exported:
 * no bold markers, degree abbreviations and brackets tidy, "the University of X", and
 * "affiliated with X" instead of "under the X University". Pure text changes, no new facts.
 */

import { formatQualificationText } from "@/services/normalization/formatNames";

const UNIVERSITY_NAME = "(?:[A-Z][\\w.'&]*\\s+){0,4}University(?:\\s+of\\s+[A-Z][\\w]*)?";

export function polishSopText(text: string): string {
  return formatQualificationText(
    text
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/\*\*/g, "")
      // "under the Barkatullah University" -> "affiliated with Barkatullah University"
      .replace(new RegExp(`\\bunder the (${UNIVERSITY_NAME})`, "g"), "affiliated with $1")
      // "at University of Milan" -> "at the University of Milan"
      .replace(/\b(at|to|from|with|by|of|in|for|and|chose|choose|chosen|choosing|join|joining|attend|attending|selected|admission to)\s+(University of\b)/g, "$1 the $2")
      // British spelling: "program" -> "programme" (not "computer program")
      .replace(/\b(?<!computer )(?<!training )program(s?)\b/gi, (m, pl) => (m[0] === "P" ? "Programme" : "programme") + pl)
  );
}
