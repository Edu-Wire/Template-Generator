/**
 * Rebuilds the paragraph structure of an imported recommendation letter.
 *
 * Text pulled out of a flattened PDF can arrive as one run ("…Science.He has…endeavours.Phone: (+91) 1Email: a@b.in").
 * The Europass template renders one paragraph per line and styles "Email:" / "Link:" / "Phone number:"
 * lines as contact rows, so this puts the line breaks back and leaves well-formed text untouched.
 */
export function normalizeRecommendationText(raw: string | undefined): string | undefined {
  if (!raw) return raw;
  const text = raw
    .replace(/\r\n?/g, "\n")
    // sentence end glued to the next sentence: "Science.He" -> "Science.\nHe"
    .replace(/([a-z]{3,}[.!?])(?=[A-Z])/g, "$1\n")
    // trailing contact details glued to the text or to each other
    .replace(/\s*(?=(?:Phone(?: number)?|Email|Link):)/g, "\n")
    // the phone line ends where "Email:" starts (a number glued to the label)
    .replace(/(\d)(?=Email:)/g, "$1\n");
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.replace(/^Phone:\s*/, "Phone: "))
    .join("\n");
}
