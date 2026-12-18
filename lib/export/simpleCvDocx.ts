/**
 * lib/export/simpleCvDocx.ts
 *
 * Word export for the Simple CV template. It renders the same `buildSimpleCvModel` output as the
 * on-screen template, so the two cannot drift apart.
 */

import { AlignmentType, BorderStyle, Paragraph, TabStopType, TextRun } from "docx";
import type { DocumentData } from "@/types/document";
import { buildSimpleCvModel, type SimpleCvLine } from "@/templates/simple/buildSimpleCvModel";
import { resolveSimpleTheme, type SimpleCvTheme } from "@/templates/simple/themes";

/** A4 (11908) minus the 0.6in margins the export route applies on both sides. */
const CONTENT_WIDTH_TWIPS = 11908 - 2 * 864;

function bodyParagraph(line: SimpleCvLine, font: string, size: number, d: number): Paragraph {
  return line.bullet
    ? new Paragraph({
        spacing: { after: Math.round(30 * d), line: 250 },
        indent: { left: 360, hanging: 180 },
        children: [new TextRun({ text: "• ", font, size }), new TextRun({ text: line.text, font, size })],
      })
    : new Paragraph({ spacing: { after: Math.round(40 * d), line: 250 }, children: [new TextRun({ text: line.text, font, size })] });
}

export function buildSimpleCvDocxElements(cvData: DocumentData, fallbackName = "", requestedFont = "Arial"): Paragraph[] {
  const model = buildSimpleCvModel(cvData);
  const theme: SimpleCvTheme = resolveSimpleTheme(cvData.meta?.theme);
  // Sans themes honour the font the user picked for the export; the serif theme brings its own.
  const font = theme.docxFont === "Arial" ? requestedFont : theme.docxFont;
  const size = Math.round(theme.basePt * 2);
  const small = Math.max(size - 1, 16);
  const d = theme.density;
  const INK = theme.ink;
  const MUTED = theme.muted;
  const titleColor = theme.headingColor === "accent" ? theme.accent : theme.ink;
  const align = theme.nameAlign === "center" ? AlignmentType.CENTER : AlignmentType.LEFT;
  const out: Paragraph[] = [];

  out.push(
    new Paragraph({
      alignment: align,
      spacing: { after: 60 },
      children: [new TextRun({ text: model.name || fallbackName || "Your Name", bold: true, font, size: Math.round(theme.namePt * 2), color: titleColor })],
    })
  );
  const headerLines = [model.contact, model.links].filter((l) => l.length > 0);
  const headerRule = { bottom: { style: BorderStyle.SINGLE, size: 10, color: theme.accent, space: 6 } };
  headerLines.forEach((parts, i) => {
    out.push(
      new Paragraph({
        alignment: align,
        spacing: { after: 20 },
        border: i === headerLines.length - 1 ? headerRule : undefined,
        children: [new TextRun({ text: parts.join("  |  "), font, size: small, color: MUTED })],
      })
    );
  });
  if (headerLines.length === 0) out.push(new Paragraph({ spacing: { after: 20 }, border: headerRule, children: [] }));

  const headingBorder = (): Pick<ConstructorParameters<typeof Paragraph>[0] & object, "border"> => {
    if (theme.heading === "rule") return { border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: theme.rule, space: 2 } } };
    if (theme.heading === "accent-rule") return { border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: theme.rule, space: 2 } } };
    if (theme.heading === "bar") return { border: { left: { style: BorderStyle.SINGLE, size: 24, color: theme.rule, space: 6 } } };
    return {};
  };

  for (const s of model.sections) {
    out.push(
      new Paragraph({
        keepNext: true,
        spacing: { before: Math.round(220 * d), after: Math.round(80 * d) },
        ...headingBorder(),
        children: [new TextRun({ text: s.title.toUpperCase(), bold: true, font, size: size + 1, color: titleColor, characterSpacing: theme.heading === "plain" ? 24 : 12 })],
      })
    );

    if (s.kind === "text") {
      s.lines.forEach((l) => out.push(bodyParagraph(l, font, size, d)));
    } else if (s.kind === "inline") {
      out.push(new Paragraph({ spacing: { after: Math.round(40 * d), line: 250 }, children: [new TextRun({ text: s.items.join("  •  "), font, size })] }));
    } else if (s.kind === "rows") {
      s.rows.forEach((r) =>
        out.push(
          new Paragraph({
            spacing: { after: Math.round(40 * d), line: 250 },
            indent: { left: 1900, hanging: 1900 },
            tabStops: [{ type: TabStopType.LEFT, position: 1900 }],
            children: [
              new TextRun({ text: r.label, bold: true, font, size, color: INK }),
              new TextRun({ text: `\t${r.value}`, font, size }),
            ],
          })
        )
      );
    } else {
      for (const e of s.entries) {
        out.push(
          new Paragraph({
            keepNext: true,
            spacing: { before: Math.round(80 * d), after: 10 },
            tabStops: [{ type: TabStopType.RIGHT, position: CONTENT_WIDTH_TWIPS }],
            children: [
              new TextRun({ text: e.title || e.subtitle, bold: true, font, size, color: INK }),
              ...(e.dates ? [new TextRun({ text: `\t${e.dates}`, font, size: small, color: MUTED })] : []),
            ],
          })
        );
        if (e.title && e.subtitle) {
          out.push(new Paragraph({ spacing: { after: 10 }, children: [new TextRun({ text: e.subtitle, italics: true, font, size, color: MUTED })] }));
        }
        e.meta.forEach((m) => out.push(new Paragraph({ spacing: { after: 10 }, children: [new TextRun({ text: m, font, size: small, color: MUTED })] })));
        e.body.forEach((l) => out.push(bodyParagraph(l, font, size, d)));
      }
    }
  }
  return out;
}
