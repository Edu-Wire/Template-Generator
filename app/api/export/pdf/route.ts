/**
 * app/api/export/pdf/route.ts
 *
 * Server-side native vector PDF generation endpoint.
 * Uses jsPDF in pure vector text mode to render crisp, selectable, embassy-compliant A4 PDFs.
 *
 * For Cover Letters (Type D Visa Cover Letter):
 * - Follows the approved Master Template:
 *   - Centered document header: "COVER LETTER"
 *   - Clean recipient and subject lines (without developer section headings)
 *   - Flowing 8 master paragraphs matching embassy guidelines
 *   - Single-page A4 capacity budget
 */

import { polishSopText } from "@/features/sop-generator/lib/polishSopText";
import { toDisplayName } from "@/services/normalization/formatNames";
import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { attachmentDisposition, InvalidJsonError, readJsonBody, RequestTooLargeError } from "@/lib/http/requestLimits";
import { buildCoverLetterLayout } from "@/lib/export/coverLetterLayout";
import { jsPDF } from "jspdf";

interface ExportPdfSection {
  title: string;
  content: string;
}

interface ExportPdfPayload {
  title?: string;
  studentName?: string;
  documentType?: string;
  sections: ExportPdfSection[];
  maxPages?: number;
  /** When present, the operator must have access to this student. */
  studentId?: string;
}

const MAX_PDF_BODY_BYTES = 1024 * 1024;
const MAX_SECTIONS = 100;

function cleanTextForPdf(raw: string): string {
  if (!raw) return "";
  return raw
    // Currency symbols
    .replace(/₹\s*/g, "INR ")
    .replace(/\u20B9\s*/g, "INR ")
    // Dashes & Quotes
    .replace(/–|—/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/•/g, "-")
    // HTML tags to markdown (unwrap underline, convert bold, strip tags)
    .replace(/<u[^>]*>([\s\S]*?)<\/u>/gi, "$1")
    .replace(/<(?:strong|b)>([\s\S]*?)<\/(?:strong|b)>/gi, "**$1**")
    .replace(/<[^>]+>/g, "")
    // Grammar & Article smoothing
    .replace(/\bFather,\s*N\.?A\.?\.*(?:\s*,\s*)?/gi, "Father. ")
    .replace(/\bMother,\s*N\.?A\.?\.*(?:\s*,\s*)?/gi, "Mother. ")
    .replace(/\bemployed with Teacher\b/gi, "employed as a Teacher")
    .replace(/\ban Businessman\b/gi, "a Businessman")
    .replace(/\ba International\b/gi, "an International")
    .replace(/\.{2,}/g, ".")
    .replace(/€\s*/g, "EUR ")
    .replace(/…/g, "...")
    .replace(/[ŁłĐđŒœıẞ]/g, (c) => ({ Ł: "L", ł: "l", Đ: "D", đ: "d", Œ: "OE", œ: "oe", ı: "i", ẞ: "SS" } as Record<string, string>)[c])
    // The built in PDF fonts draw Latin-1 only: keep the letter, drop the accent, never print "?".
    .replace(/[^\u0000-\u00FF]/g, (ch) => ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\u0000-\u00FF]/g, ""))
    .replace(/[ \t]+/g, " ")
    .trim();
}

interface TextToken {
  text: string;
  isBold: boolean;
  isSpace: boolean;
  width: number;
}

function normalizeMarkdownBolding(text: string): string {
  if (!text) return "";
  return text
    // Fix fragmented numbers like 7.** 5** or 7.**5** -> 7.5
    .replace(/(\d+)\.\*\*\s*(\d+)\*\*/g, "**$1.$2**")
    .replace(/\*\*\s*(\d+)\s*\*\*\.\*\*\s*(\d+)\s*\*\*/g, "**$1.$2**")
    // Trailing hyphen before closing bold: "**Angad Deep -**" -> "**Angad Deep**"
    .replace(/\*\*([^*]+?)\s*-\s*\*\*/g, "**$1**")
    // Fix spaces inside asterisks: "** word **" -> "**word**"
    .replace(/\*\*\s+([^*]+?)\s+\*\*/g, " **$1** ")
    .replace(/\*\*\s+([^*]+?)\*\*/g, " **$1**")
    .replace(/\*\*([^*]+?)\s+\*\*/g, "**$1** ")
    // Clean empty bolds
    .replace(/\*\*\s*\*\*/g, "")
    // Clean multiple spaces
    .replace(/[ \t]{2,}/g, " ");
}

function enrichCoverLetterBolding(text: string, studentName?: string): string {
  if (!text) return "";
  let enriched = text;

  // Student Name
  if (studentName && studentName.trim().length > 2) {
    const cleanName = studentName.replace(/\s*-\s*$/, "").trim();
    const escaped = cleanName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`(?<!\\*\\*)\\b${escaped}\\b(?!\\*\\*)`, "gi");
    enriched = enriched.replace(regex, `**${cleanName}**`);
  }

  // Currency amounts: INR xx,xx,xxx and EUR xx,xxx
  enriched = enriched.replace(/(?<!\*\*)\b(INR\s+[\d,]+(?:\s*\([^)]+\))?)(?!\*\*)/g, "**$1**");
  enriched = enriched.replace(/(?<!\*\*)\b(EUR\s+[\d,]+|€[\d,]+)(?!\*\*)/g, "**$1**");
  enriched = enriched.replace(/(?<!\*\*)\b(USD\s+[\d,]+|\$[\d,]+)(?!\*\*)/g, "**$1**");
  enriched = enriched.replace(/(?<!\*\*)\b(1\s+EUR\s+=\s+INR\s+[\d.]+)(?!\*\*)/g, "**$1**");

  return normalizeMarkdownBolding(enriched);
}

function tokenizeRichText(doc: jsPDF, raw: string, baseFontSize: number): TextToken[] {
  const normalized = normalizeMarkdownBolding(raw);
  // Split on bold markdown tags (**word**)
  const parts = normalized.split(/(\*\*[^*]+?\*\*)/g);
  const tokens: TextToken[] = [];

  for (const part of parts) {
    if (!part) continue;
    const isBold = part.startsWith("**") && part.endsWith("**") && part.length >= 4;
    // Strip ** tags from bold text
    let inner = isBold ? part.slice(2, -2).trim() : part;
    // Strip any remaining rogue ** so asterisks NEVER print on the PDF
    inner = inner.replace(/\*\*/g, "");
    if (!inner) continue;

    const chunks = inner.split(/(\s+)/);
    for (const chunk of chunks) {
      if (!chunk) continue;
      const isSpace = /^\s+$/.test(chunk);
      doc.setFont("helvetica", isBold ? "bold" : "normal");
      doc.setFontSize(baseFontSize);
      const width = doc.getTextWidth(chunk);
      tokens.push({ text: chunk, isBold, isSpace, width });
    }
  }

  return tokens;
}

function countRichParagraphLines(doc: jsPDF, raw: string, printableWidth: number, baseFontSize: number): number {
  const tokens = tokenizeRichText(doc, raw, baseFontSize);
  let count = 0;
  let currentLineWidth = 0;
  let lineHasWord = false;

  for (const token of tokens) {
    if (token.isSpace && !lineHasWord) continue;
    if (currentLineWidth + token.width <= printableWidth) {
      currentLineWidth += token.width;
      if (!token.isSpace) lineHasWord = true;
    } else {
      count++;
      if (token.isSpace) {
        currentLineWidth = 0;
        lineHasWord = false;
      } else {
        currentLineWidth = token.width;
        lineHasWord = true;
      }
    }
  }
  if (lineHasWord) count++;
  return count;
}

function renderJustifiedRichParagraph(
  doc: jsPDF,
  rawParagraph: string,
  margin: number,
  startY: number,
  printableWidth: number,
  bodyFontSize: number,
  bodyLineHeight: number
): { finalY: number; lineCount: number } {
  const tokens = tokenizeRichText(doc, rawParagraph, bodyFontSize);
  const lines: TextToken[][] = [];
  let currentLine: TextToken[] = [];
  let currentLineWidth = 0;

  for (const token of tokens) {
    if (token.isSpace && currentLine.length === 0) continue;

    if (currentLineWidth + token.width <= printableWidth) {
      currentLine.push(token);
      currentLineWidth += token.width;
    } else {
      while (currentLine.length > 0 && currentLine[currentLine.length - 1].isSpace) {
        currentLineWidth -= currentLine.pop()!.width;
      }
      if (currentLine.length > 0) {
        lines.push(currentLine);
      }
      if (token.isSpace) {
        currentLine = [];
        currentLineWidth = 0;
      } else {
        currentLine = [token];
        currentLineWidth = token.width;
      }
    }
  }

  while (currentLine.length > 0 && currentLine[currentLine.length - 1].isSpace) {
    currentLine.pop();
  }
  if (currentLine.length > 0) {
    lines.push(currentLine);
  }

  let y = startY;
  for (let lIdx = 0; lIdx < lines.length; lIdx++) {
    const line = lines[lIdx];
    const isLastLine = lIdx === lines.length - 1;
    const words = line.filter((t) => !t.isSpace);
    const spaceCount = words.length - 1;

    let spaceWidth = 0;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(bodyFontSize);
    const normalSpaceWidth = doc.getTextWidth(" ");

    if (!isLastLine && spaceCount > 0) {
      const totalWordWidth = words.reduce((acc, w) => {
        doc.setFont("helvetica", w.isBold ? "bold" : "normal");
        return acc + doc.getTextWidth(w.text);
      }, 0);
      spaceWidth = (printableWidth - totalWordWidth) / spaceCount;
      if (spaceWidth > normalSpaceWidth * 2.8) {
        spaceWidth = normalSpaceWidth;
      }
    } else {
      spaceWidth = normalSpaceWidth;
    }

    let x = margin;
    for (let wIdx = 0; wIdx < words.length; wIdx++) {
      const word = words[wIdx];
      doc.setFont("helvetica", word.isBold ? "bold" : "normal");
      doc.setFontSize(bodyFontSize);
      doc.setTextColor(24, 24, 27);
      doc.text(word.text, x, y);
      x += doc.getTextWidth(word.text) + (wIdx < spaceCount ? spaceWidth : 0);
    }

    y += bodyLineHeight;
  }

  return { finalY: y, lineCount: lines.length };
}


export async function POST(req: NextRequest) {
  try {
    const auth0 = await requireSession(req);
    if (auth0.response) return auth0.response;

    const body = await readJsonBody<ExportPdfPayload>(req, MAX_PDF_BODY_BYTES);
    const auth = await requireSession(req, { studentId: body?.studentId ?? null });
    if (auth.response) return auth.response;
    const { title, studentName, documentType, sections } = body;
    const maxPages = Math.min(Math.max(Math.trunc(Number(body.maxPages) || 2), 1), 10);

    if (!sections || !Array.isArray(sections) || sections.length > MAX_SECTIONS) {
      return NextResponse.json(
        { success: false, error: `Sections array (at most ${MAX_SECTIONS} items) is required for PDF export.` },
        { status: 400 }
      );
    }

    const doc = new jsPDF({
      orientation: "portrait",
      unit: "mm",
      format: "a4",
    });

    const pageWidth = 210;
    const pageHeight = 297;
    const isCoverLetter =
      documentType === "COVER_LETTER" ||
      documentType === "VISA_COVER_LETTER" ||
      (title ? title.toLowerCase().includes("cover letter") : false) ||
      sections.some(
        (s) =>
          s.title.toLowerCase().includes("recipient") ||
          s.title.toLowerCase().includes("consulate") ||
          s.title.toLowerCase().includes("subject line")
      );

    const isSop =
      documentType === "SOP" ||
      documentType === "UNIVERSITY_SOP" ||
      (title ? title.toLowerCase().includes("statement of purpose") : false);

    const margin = isCoverLetter ? 18.0 : 20.0;
    const topMargin = isCoverLetter ? 16.0 : 20.0;
    const printableWidth = pageWidth - margin * 2;
    let currentY = topMargin;
    let currentPage = 1;

    // Helper: Page boundary check. For Cover Letters, single-page budgeting ensures all content
    // fits on page 1 without spilling orphan signatures.
    const checkPageBreak = (neededHeightMm: number) => {
      if (!isCoverLetter && currentY + neededHeightMm > pageHeight - margin - 5) {
        doc.addPage();
        currentPage += 1;
        currentY = margin;
      }
    };

    if (isCoverLetter) {
      // 1. Centered Header: COVER LETTER (10pt bold underlined, matching reference)
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10.0);
      doc.setTextColor(17, 17, 17);
      doc.text("COVER LETTER", pageWidth / 2, currentY, { align: "center" });

      // Draw subtle underline for COVER LETTER
      const textWidth = doc.getTextWidth("COVER LETTER");
      doc.setDrawColor(17, 17, 17);
      doc.setLineWidth(0.25);
      doc.line((pageWidth - textWidth) / 2, currentY + 1.0, (pageWidth + textWidth) / 2, currentY + 1.0);
      currentY += 6.5;

      const { recipient, subject, paragraphs: masterParagraphs, signature } = buildCoverLetterLayout(sections);

      // 2. Measure & dynamically budget typography (Standard 9.25pt font, 3.85mm line height)
      let bodyFontSize = 9.25;
      let bodyLineHeight = 3.85;
      let paraGap = 2.8;

      doc.setFont("helvetica", "normal");
      doc.setFontSize(bodyFontSize);

      const cleanRec = recipient ? cleanTextForPdf(recipient) : "";
      const recLines = cleanRec
        ? cleanRec.split(/\n+/).filter(Boolean).flatMap((line) => doc.splitTextToSize(line, printableWidth) as string[])
        : [];

      const cleanSub = subject ? cleanTextForPdf(subject) : "";
      const subLines = cleanSub ? (doc.splitTextToSize(cleanSub, printableWidth) as string[]) : [];

      const enrichedParas = masterParagraphs
        .map((p) => cleanTextForPdf(p))
        .filter(Boolean)
        .map((p) => enrichCoverLetterBolding(p, studentName));

      const totalBodyLines = enrichedParas.reduce(
        (acc, p) => acc + countRichParagraphLines(doc, p, printableWidth, bodyFontSize),
        0
      );
      const totalEstimatedLines = recLines.length + subLines.length + totalBodyLines + (signature ? 5 : 0);

      // Proportional dynamic auto-scale if letter is exceptionally long
      if (totalEstimatedLines > 56) {
        bodyFontSize = 8.85;
        bodyLineHeight = 3.6;
        paraGap = 2.2;
      }
      if (totalEstimatedLines > 68) {
        bodyFontSize = 8.35;
        bodyLineHeight = 3.3;
        paraGap = 1.6;
      }

      // 3. Recipient Block (Clean 9.25pt normal)
      if (recLines.length > 0) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(bodyFontSize);
        doc.setTextColor(24, 24, 27);
        for (const line of recLines) {
          doc.text(line, margin, currentY);
          currentY += bodyLineHeight;
        }
        currentY += 3.0;
      }

      // 4. Subject Line (Bold, ~9.25pt)
      if (subLines.length > 0) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(bodyFontSize);
        doc.setTextColor(17, 17, 17);
        for (const line of subLines) {
          doc.text(line, margin, currentY);
          currentY += bodyLineHeight + 0.2;
        }
        currentY += 3.2;
      }

      // 5. Master Flowing Paragraphs (Fully Justified with inline bold highlighting)
      for (const pText of enrichedParas) {
        const res = renderJustifiedRichParagraph(
          doc,
          pText,
          margin,
          currentY,
          printableWidth,
          bodyFontSize,
          bodyLineHeight
        );
        currentY = res.finalY + paraGap;
      }

      // 6. Signature Block (Guaranteed on Page 1 with natural breathing space)
      if (signature) {
        const cleanSig = cleanTextForPdf(signature);
        const sigLines = cleanSig
          .split(/\n+/)
          .filter(Boolean)
          .flatMap((line) => (/^email:/i.test(line) ? [line] : (doc.splitTextToSize(line, printableWidth) as string[])));
        currentY += 0.8;
        doc.setFont("helvetica", "normal");
        doc.setFontSize(bodyFontSize);
        for (const line of sigLines) {
          if (line.toLowerCase().startsWith("email:")) {
            const parts = line.split(/(email:\s*)/i);
            const prefix = parts[1] || "Email: ";
            const emailVal = line.replace(/email:\s*/i, "").replace(/\*\*/g, "").trim();
            doc.setTextColor(24, 24, 27);
            doc.text(prefix, margin, currentY);
            const offset = doc.getTextWidth(prefix);
            doc.setTextColor(29, 78, 216); // blue link
            doc.text(emailVal, margin + offset, currentY);
            const emailWidth = doc.getTextWidth(emailVal);
            doc.setDrawColor(29, 78, 216);
            doc.setLineWidth(0.2);
            doc.line(margin + offset, currentY + 0.4, margin + offset + emailWidth, currentY + 0.4);
            doc.setTextColor(24, 24, 27);
          } else {
            const cleanLine = line.replace(/\*\*/g, "").trim();
            doc.setTextColor(24, 24, 27);
            doc.text(cleanLine, margin, currentY);
          }
          currentY += bodyLineHeight;
        }
      }
    } else {
      // Standard SOP / Other Document
      const headerTitle = isSop ? "STATEMENT OF PURPOSE" : title || "OFFICIAL APPLICATION DOCUMENT";
      doc.setFont("times", "bold");
      doc.setFontSize(13);
      doc.text(headerTitle, pageWidth / 2, currentY, { align: "center" });

      if (isSop) {
        const textWidth = doc.getTextWidth(headerTitle);
        doc.setDrawColor(17, 24, 39);
        doc.setLineWidth(0.3);
        doc.line((pageWidth - textWidth) / 2, currentY + 1.2, (pageWidth + textWidth) / 2, currentY + 1.2);
      }
      currentY += isSop ? 11 : 8;

      // SOP follows the approved sample: salutation, plain justified paragraphs (no per-section
      // headings), then "Yours sincerely," and the bold student name.
      const sopBodyFont = isSop ? "helvetica" : "times";
      let sopBodyFontSize = isSop ? 10.5 : 10;
      let sopLineHeight = isSop ? 5.0 : 4.6;
      let sopParaGap = isSop ? 4.0 : 3.5;

      if (isSop) {
        // The SOP must fit on ONE page: shrink the type step by step until the whole letter fits.
        const sopParas = sections.flatMap((s) =>
          cleanTextForPdf(s.content || "")
            .split(/\n+/)
            .filter(Boolean)
            .map((p) => polishSopText(p))
        );
        const available = pageHeight - topMargin - (margin + 5);
        for (let size = 10.5; size >= 7.5; size -= 0.25) {
          const lh = size * (5.0 / 10.5);
          const gap = size * (4.0 / 10.5);
          doc.setFont("helvetica", "normal");
          doc.setFontSize(size);
          const bodyLines = sopParas.reduce(
            (n, p) => n + (doc.splitTextToSize(p, printableWidth) as string[]).length,
            0
          );
          const needed =
            11 + (lh + gap) + bodyLines * lh + sopParas.length * gap + (lh * 2 + 4);
          sopBodyFontSize = size;
          sopLineHeight = lh;
          sopParaGap = gap;
          if (needed <= available) break;
        }
      }

      if (isSop) {
        doc.setFont(sopBodyFont, "normal");
        doc.setFontSize(sopBodyFontSize);
        doc.setTextColor(17, 24, 39);
        doc.text("Dear Admissions Committee,", margin, currentY);
        currentY += sopLineHeight + sopParaGap;
      }

      // The last paragraph keeps room for the sign off, so "Yours sincerely," is never alone on a page.
      const lastSectionWithText = sections.reduce(
        (found, s, i) => (cleanTextForPdf(s.content || "") ? i : found),
        -1
      );
      for (const [sectionIndex, section] of sections.entries()) {
        // A section with no text must never trigger a page break (that would leave a blank page).
        if (!cleanTextForPdf(section.content || "")) continue;
        checkPageBreak(12);

        if (
          !isSop &&
          section.title &&
          section.title.toLowerCase() !== headerTitle.toLowerCase() &&
          !section.title.toLowerCase().includes("statement of purpose")
        ) {
          doc.setFont("times", "bold");
          doc.setFontSize(11);
          doc.text(section.title, margin, currentY);
          currentY += 5;
        }

        const rawText = cleanTextForPdf(section.content || "");
        const paragraphs = rawText.split(/\n+/).filter(Boolean);

        doc.setFont(sopBodyFont, "normal");
        doc.setFontSize(sopBodyFontSize);
        doc.setTextColor(17, 24, 39);

        const sopLineHeightFactor = (sopLineHeight * (72 / 25.4)) / sopBodyFontSize;

        for (const [paragraphIndex, p] of paragraphs.entries()) {
          const cleanP = isSop ? polishSopText(p) : p.replace(/\*\*/g, "");
          const isLastParagraph = sectionIndex === lastSectionWithText && paragraphIndex === paragraphs.length - 1;
          const lines = doc.splitTextToSize(cleanP, printableWidth) as string[];
          if (isSop) {
            // Flow the paragraph over as many pages as it needs. Never fewer than 2 lines are left
            // at the bottom of a page or carried to the next (widows and orphans), and nothing is
            // ever drawn past the bottom margin.
            const bottom = pageHeight - margin - 5 - (isLastParagraph ? sopLineHeight * 2 + 4 : 0);
            let index = 0;
            while (index < lines.length) {
              let fit = Math.floor((bottom - currentY) / sopLineHeight);
              const remaining = lines.length - index;
              if (fit < Math.min(2, remaining) || (remaining > fit && remaining - fit < 2 && fit > 2)) {
                if (fit < Math.min(2, remaining)) {
                  doc.addPage();
                  currentPage += 1;
                  currentY = margin;
                  fit = Math.floor((bottom - currentY) / sopLineHeight);
                } else {
                  fit -= 1; // leave two lines for the next page
                }
              }
              const take = Math.max(1, Math.min(fit, remaining));
              const chunk = lines.slice(index, index + take);
              doc.setFont(sopBodyFont, "normal");
              doc.setFontSize(sopBodyFontSize);
              // jsPDF leaves the last line of a block unjustified. A chunk that continues on the next
              // page is padded with an empty line so its real last line is justified like the rest.
              const isFinalChunk = index + take >= lines.length;
              doc.text(isFinalChunk ? chunk : [...chunk, ""], margin, currentY, {
                align: "justify",
                maxWidth: printableWidth,
                lineHeightFactor: sopLineHeightFactor,
              });
              currentY += chunk.length * sopLineHeight;
              index += take;
              if (index < lines.length) {
                doc.addPage();
                currentPage += 1;
                currentY = margin;
              }
            }
            currentY += sopParaGap;
            continue;
          }
          const paragraphHeight = lines.length * sopLineHeight;
          checkPageBreak(paragraphHeight + 2);
          doc.text(lines, margin, currentY, {
            align: "justify",
            maxWidth: printableWidth,
            lineHeightFactor: sopLineHeightFactor,
          });
          currentY += lines.length * sopLineHeight + sopParaGap;
        }

        if (!isSop) currentY += 2;
      }

      if (isSop) {
        checkPageBreak(sopLineHeight * 2 + 4);
        const signerName = toDisplayName(studentName) || toDisplayName((title || "").split(/\s[–—-]\s/)[0].trim());
        doc.setFont(sopBodyFont, "normal");
        doc.setFontSize(sopBodyFontSize);
        doc.setTextColor(17, 24, 39);
        doc.text("Yours sincerely,", margin, currentY);
        currentY += sopLineHeight;
        if (signerName && !/statement of purpose/i.test(signerName)) {
          doc.setFont(sopBodyFont, "bold");
          doc.text(cleanTextForPdf(signerName), margin, currentY);
        }
      }
    }

    // Output Binary Buffer
    const arrayBuffer = doc.output("arraybuffer");

    return new NextResponse(new Uint8Array(arrayBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": attachmentDisposition(`${studentName || "Student"}_${documentType || "Document"}_Vector`, "pdf"),
        "X-Page-Count": String(currentPage),
        "X-Exceeds-Page-Limit": currentPage > maxPages ? "true" : "false",
      },
    });
  } catch (err: unknown) {
    if (err instanceof RequestTooLargeError) {
      return NextResponse.json({ success: false, error: err.message }, { status: 413 });
    }
    if (err instanceof InvalidJsonError) {
      return NextResponse.json({ success: false, error: err.message }, { status: 400 });
    }
    console.error("[export/pdf] generation failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ success: false, error: "PDF export failed." }, { status: 500 });
  }
}
