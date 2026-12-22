/**
 * features/dashboard/utils/sopHtmlToSections.ts
 *
 * The SOP PDF is rendered from a list of paragraphs, but the user edits the live editor HTML, which
 * was never copied back (only cover letters had that sync). This turns the editor HTML into the
 * paragraph list the PDF route expects, so what is exported is what is on screen.
 *
 * The title, the "Dear Admissions Committee," salutation and the "Yours sincerely," sign-off are
 * drawn by the PDF route itself, so they are dropped here to avoid printing them twice.
 */

const ENTITIES: Record<string, string> = {
  "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'", "&nbsp;": " ",
};

function decode(text: string): string {
  return text
    .replace(/&(?:amp|lt|gt|quot|apos|nbsp|#39);/g, (m) => ENTITIES[m] ?? m)
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

export function sopHtmlToSections(html: string): { heading: string; content: string }[] | null {
  if (!html || !html.trim()) return null;
  const blockRegex = /<(p|h[1-6]|li)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi;
  const paragraphs: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = blockRegex.exec(html)) !== null) {
    const inner = m[2]
      .replace(/<u\s+class="ai-filled-detail"[^>]*>([\s\S]*?)<\/u>/gi, "$1")
      .replace(/<(strong|b)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi, (_, __, t: string) => `**${t.replace(/<[^>]+>/g, "")}**`)
      .replace(/<br\s*\/?>/gi, "\n");
    const text = decode(inner.replace(/<[^>]+>/g, ""))
      .split("\n")
      .map((l) => l.trim())
      .join("\n")
      .trim();
    if (!text) continue;
    const plain = text.replace(/\*\*/g, "");
    if (/^statement of purpose$/i.test(plain)) continue;
    if (/^dear admissions committee,?$/i.test(plain)) continue;
    if (/^yours (sincerely|faithfully)/i.test(plain)) break; // sign-off + name are drawn by the PDF route
    paragraphs.push(text);
  }
  if (paragraphs.length === 0) return null;
  return paragraphs.map((content) => ({ heading: "", content }));
}
