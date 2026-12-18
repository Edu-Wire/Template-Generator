/**
 * templates/simple/themes.ts
 *
 * Theme tokens for the Simple CV. One table drives the on-screen page (CSS variables), the PDF
 * (a capture of that page) and the Word export, so a theme looks the same everywhere.
 * Themes change presentation only — never content.
 */

import type { CvThemeId } from "@/types";

export interface SimpleCvTheme {
  id: CvThemeId;
  label: string;
  description: string;
  /** Hex without "#". */
  ink: string;
  muted: string;
  accent: string;
  /** Section heading rule colour. */
  rule: string;
  cssFont: string;
  docxFont: string;
  /** Body size in points. */
  basePt: number;
  namePt: number;
  nameAlign: "left" | "center";
  /** "rule" = underline, "accent-rule" = thick accent underline, "bar" = accent bar on the left, "plain" = no line. */
  heading: "rule" | "accent-rule" | "bar" | "plain";
  headingColor: "ink" | "accent";
  /** Vertical rhythm multiplier. */
  density: number;
}

const SANS = 'Arial, Helvetica, "Liberation Sans", sans-serif';
const SERIF = 'Georgia, "Times New Roman", Times, serif';

export const SIMPLE_CV_THEMES: Record<CvThemeId, SimpleCvTheme> = {
  classic: {
    id: "classic", label: "Classic", description: "Black and grey, thin rules. Safe for any application.",
    ink: "111827", muted: "4B5563", accent: "111827", rule: "9CA3AF", cssFont: SANS, docxFont: "Arial",
    basePt: 10, namePt: 22, nameAlign: "left", heading: "rule", headingColor: "ink", density: 1,
  },
  modern: {
    id: "modern", label: "Modern", description: "Teal accent, bold headings with a colour bar.",
    ink: "111827", muted: "4B5563", accent: "0F766E", rule: "0F766E", cssFont: SANS, docxFont: "Arial",
    basePt: 10, namePt: 24, nameAlign: "left", heading: "bar", headingColor: "accent", density: 1,
  },
  elegant: {
    id: "elegant", label: "Elegant", description: "Serif type, centred name, navy accent.",
    ink: "1F2937", muted: "4B5563", accent: "1F3A5F", rule: "1F3A5F", cssFont: SERIF, docxFont: "Georgia",
    basePt: 10.5, namePt: 24, nameAlign: "center", heading: "accent-rule", headingColor: "accent", density: 1.05,
  },
  minimal: {
    id: "minimal", label: "Minimal", description: "No rules, generous white space, quiet headings.",
    ink: "1F2937", muted: "6B7280", accent: "374151", rule: "E5E7EB", cssFont: SANS, docxFont: "Arial",
    basePt: 10, namePt: 22, nameAlign: "left", heading: "plain", headingColor: "accent", density: 1.12,
  },
  compact: {
    id: "compact", label: "Compact", description: "Smaller type and tighter spacing to fit more on a page.",
    ink: "111827", muted: "4B5563", accent: "111827", rule: "9CA3AF", cssFont: SANS, docxFont: "Arial",
    basePt: 9, namePt: 19, nameAlign: "left", heading: "rule", headingColor: "ink", density: 0.8,
  },
};

export const SIMPLE_CV_THEME_IDS = Object.keys(SIMPLE_CV_THEMES) as CvThemeId[];

/** Unknown / absent theme falls back to Classic so older documents keep their look. */
export function resolveSimpleTheme(id: unknown): SimpleCvTheme {
  return SIMPLE_CV_THEMES[(typeof id === "string" ? id : "") as CvThemeId] ?? SIMPLE_CV_THEMES.classic;
}

/** CSS custom properties the template stylesheet reads. */
export function themeCssVars(t: SimpleCvTheme): Record<string, string> {
  return {
    "--cv-ink": `#${t.ink}`,
    "--cv-muted": `#${t.muted}`,
    "--cv-accent": `#${t.accent}`,
    "--cv-rule": `#${t.rule}`,
    "--cv-font": t.cssFont,
    "--cv-base": `${t.basePt}pt`,
    "--cv-small": `${Math.max(t.basePt - 0.5, 8)}pt`,
    "--cv-name": `${t.namePt}pt`,
    "--cv-name-align": t.nameAlign,
    "--cv-density": String(t.density),
    "--cv-heading-color": t.headingColor === "accent" ? `#${t.accent}` : `#${t.ink}`,
  };
}
