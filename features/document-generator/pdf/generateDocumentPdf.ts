/**
 * generateDocumentPdf.ts
 *
 * Client-side PDF generation utility.
 *
 * Strategy:
 *  1. Find every rendered A4 page element by the selector [data-pdf-page="true"].
 *  2. Temporarily strip box-shadow (screen-only style) so pages look clean in PDF.
 *  3. Capture each page with html2canvas at 2× DPI for sharp output.
 *  4. Insert each canvas image into its own A4 jsPDF page (210mm × 297mm).
 *  5. Trigger browser download.
 *
 * This function NEVER re-renders the template — it captures the existing DOM
 * nodes that power the live preview, so the PDF always reflects the current
 * DocumentData state.
 */

import type { DocumentData } from "@/types";
import { prepareExportData } from "@/lib/export/prepareExportData";
import { encodeEmbeddedData, type EmbeddedPdfPayload } from "@/services/pdf/pdfMetadata";
import { normalizePdfUrl } from "../utils/linkUtils";

/** A4 dimensions in millimetres. */
const A4_W_MM = 210;
const A4_H_MM = 297;

/** Capture scale — 2× gives ~150 DPI equivalent inside the PDF. */
const CAPTURE_SCALE = 2.5;

/**
 * Options for configuring the generated PDF filename.
 */
export interface PdfNamingOptions {
  /** Target destination country (e.g. "Italy", "United Kingdom"). */
  country?: string;
  /** Year of application or intake (defaults to current year e.g. 2026). */
  year?: number | string;
  /** Document type label (defaults to "Resume"). */
  documentType?: string;
  /** Optional explicit filename (e.g. "Student_Name_CV.pdf"). */
  customFilename?: string;
  /** Set to false to build the PDF without triggering a browser download (default true). */
  download?: boolean;
  /**
   * Embed the structured CV in the PDF metadata so it can be re-imported for editing.
   * OFF by default: a standard PDF carries no recoverable CV data. When enabled, the
   * payload is passed through prepareExportData(…, "embed"), so hidden sections and
   * unprinted sensitive fields are still excluded. The UI must disclose this to the user.
   */
  embedEditableData?: boolean;
}

/**
 * Document properties for a generated PDF. Pure so it can be unit-tested.
 * Standard exports contain only title/author/creator; editable exports add the data payload.
 */
export function buildPdfProperties(
  data: DocumentData,
  filename: string,
  options?: PdfNamingOptions,
  now: Date = new Date()
): { title: string; subject?: string; author: string; keywords: string; creator: string } {
  const props: { title: string; subject?: string; author: string; keywords: string; creator: string } = {
    title: filename,
    author: data.personal?.fullName?.trim() || "Candidate",
    keywords: "templete-generator,resume,v1",
    creator: "TempleteGenerator",
  };
  if (options?.embedEditableData === true) {
    const payload: EmbeddedPdfPayload<DocumentData> = {
      generator: "templete-generator",
      version: 1,
      type: options?.documentType || "Resume",
      timestamp: now.toISOString(),
      data: prepareExportData(data, "embed"),
    };
    props.subject = encodeEmbeddedData(payload);
  }
  return props;
}

/**
 * Sanitise a string segment so it can be safely used in a hyphen-delimited filename.
 * Strips title prefixes, non-alphanumeric punctuation, collapses multiple hyphens,
 * and strips leading/trailing hyphens.
 */
export function safeFilenamePart(part: string): string {
  return part
    .trim()
    .replace(/[^a-zA-Z0-9\u0080-\uFFFF]+/g, "_")
    .replace(/_{2,}/g, "_")
    .replace(/^_+|_+$/g, "");
}

/**
 * Derive a human-readable PDF filename following the format:
 *   [Name]_[DocumentType]_[Country]_[Year].pdf
 *
 * Example:
 *   Zohaib_Resume_Italy_2026.pdf
 */
export function buildFilename(
  data: DocumentData,
  options?: PdfNamingOptions
): string {
  if (options?.customFilename && typeof options.customFilename === "string" && options.customFilename.trim()) {
    const fn = options.customFilename.trim();
    return fn.toLowerCase().endsWith(".pdf") ? fn : `${fn}.pdf`;
  }
  const rawName = data.personal?.fullName?.trim() || "";
  const namePart = safeFilenamePart(rawName) || "Candidate";

  const docTypePart = safeFilenamePart(options?.documentType || "Resume");

  const rawCountry =
    options?.country?.trim() ||
    (data.personal as unknown as { targetCountry?: string })?.targetCountry?.trim() ||
    data.personal?.nationality?.trim() ||
    "";
  const countryPart = safeFilenamePart(rawCountry);

  const yearPart =
    options?.year?.toString().trim() || new Date().getFullYear().toString();

  const parts = [namePart, docTypePart, countryPart, yearPart].filter(Boolean);
  return `${parts.join("_")}.pdf`;
}

/**
 * Converts an external image URL to a Base64 data URI using our local proxy.
 * If already a data URI or blob, returns it as is.
 */
async function fetchImageAsDataUri(url: string): Promise<string | null> {
  if (!url || url.startsWith("data:")) return url;

  try {
    const proxyUrl = `/api/proxy-image?url=${encodeURIComponent(url)}`;
    const res = await fetch(proxyUrl);
    if (!res.ok) {
      console.warn(`[generateDocumentPdf] Image proxy returned HTTP ${res.status} for ${url}`);
      return null;
    }

    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === "string") {
          resolve(reader.result);
        } else {
          reject(new Error("Failed to convert image to data URI"));
        }
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch (err) {
    console.warn("[generateDocumentPdf] Failed to convert image to Data URI:", err);
    return null;
  }
}

/**
 * Finds all <img> elements with external http/https src, converts them to Base64 Data URIs,
 * and swaps their src temporarily. Returns a cleanup function that restores original src.
 */
async function inlineExternalImages(elements: HTMLElement[]): Promise<() => void> {
  const imageReplacements: Array<{ img: HTMLImageElement; originalSrc: string }> = [];

  const allImgs: HTMLImageElement[] = [];
  for (const el of elements) {
    allImgs.push(...Array.from(el.querySelectorAll<HTMLImageElement>("img")));
  }

  await Promise.all(
    allImgs.map(async (img) => {
      const src = img.currentSrc || img.src;
      // Only proxy external http/https URLs (e.g. S3 buckets)
      if (src && /^https?:\/\//i.test(src) && !src.includes(window.location.origin)) {
        const dataUri = await fetchImageAsDataUri(src);
        if (dataUri) {
          imageReplacements.push({ img, originalSrc: img.src });
          img.src = dataUri;
        }
      }
    })
  );

  return () => {
    // Restore original URLs so live DOM preview is unmodified
    for (const { img, originalSrc } of imageReplacements) {
      img.src = originalSrc;
    }
  };
}

/**
 * Wait for all <img> elements inside a root element to finish loading.
 */
async function waitForImages(root: HTMLElement): Promise<void> {
  const images = Array.from(root.querySelectorAll<HTMLImageElement>("img"));
  await Promise.all(
    images.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) {
            resolve();
          } else {
            img.addEventListener("load", () => resolve(), { once: true });
            img.addEventListener("error", () => resolve(), { once: true });
          }
        })
    )
  );
}

/**
 * Sanitizes CSS text by replacing modern CSS Color Level 4 functions (oklab, oklch, lab, lch, color-mix)
 * with legacy-compatible rgba/rgb fallback values.
 *
 * html2canvas 1.4.1 throws an unhandled exception when parsing stylesheets or computed styles
 * that contain oklab/oklch functions generated by Tailwind CSS v4.
 */
function sanitizeModernColorFunctions(cssText: string): string {
  if (!cssText || !/(?:color-mix|oklab|oklch|lab|lch)\s*\(/.test(cssText)) {
    return cssText;
  }

  let result = cssText;

  // 1. Replace balanced color-mix calls (which often contain nested functions like var() or oklch())
  const colorMixRegex = /\bcolor-mix\s*\(/g;
  let match: RegExpExecArray | null;

  while ((match = colorMixRegex.exec(result)) !== null) {
    const start = match.index;
    let depth = 1;
    let end = -1;
    for (let i = start + match[0].length; i < result.length; i++) {
      if (result[i] === "(") {
        depth++;
      } else if (result[i] === ")") {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }

    if (end !== -1) {
      const replacement = "rgba(0, 0, 0, 0.05)";
      result = result.substring(0, start) + replacement + result.substring(end + 1);
      colorMixRegex.lastIndex = start + replacement.length;
    } else {
      break;
    }
  }

  // 2. Replace oklab, oklch, lab, lch
  for (const fn of ["oklab", "oklch", "lab", "lch"]) {
    const fnRegex = new RegExp(`\\b${fn}\\s*\\(`, "g");
    while ((match = fnRegex.exec(result)) !== null) {
      const start = match.index;
      let depth = 1;
      let end = -1;
      for (let i = start + match[0].length; i < result.length; i++) {
        if (result[i] === "(") {
          depth++;
        } else if (result[i] === ")") {
          depth--;
          if (depth === 0) {
            end = i;
            break;
          }
        }
      }

      if (end !== -1) {
        const replacement = "rgba(17, 24, 39, 0.95)";
        result = result.substring(0, start) + replacement + result.substring(end + 1);
        fnRegex.lastIndex = start + replacement.length;
      } else {
        break;
      }
    }
  }

  // 3. Fallback regex sweep for any remaining single-level instances
  result = result
    .replace(/color-mix\([^;}]*\)/g, "rgba(0, 0, 0, 0.05)")
    .replace(/oklab\([^;}]*\)/g, "rgba(17, 24, 39, 0.95)")
    .replace(/oklch\([^;}]*\)/g, "rgba(17, 24, 39, 0.95)")
    .replace(/lab\([^;}]*\)/g, "rgba(17, 24, 39, 0.95)")
    .replace(/lch\([^;}]*\)/g, "rgba(17, 24, 39, 0.95)");

  return result;
}

/**
 * Cleanly extracts printable text from an A4 page element by cloning it and
 * stripping all editor UI toolbars, action buttons, and ignore elements.
 */
/**
 * Client rects for a link, measured on its text (Range) rather than its element box. Links inside
 * flex wrappers (e.g. the Europass education "Website:" item) have an element box taller than and
 * vertically offset from the glyphs, which put the clickable area partly on the next line. Each
 * rect is then padded a little so thin one-line links are easy to hit in every viewer.
 */
function getLinkTextRects(el: HTMLElement): DOMRect[] {
  let rects: DOMRect[] = [];
  try {
    const range = el.ownerDocument.createRange();
    range.selectNodeContents(el);
    rects = Array.from(range.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
  } catch {
    // fall through to element rects
  }
  if (rects.length === 0) {
    rects = Array.from(el.getClientRects());
    if (rects.length === 0) rects = [el.getBoundingClientRect()];
  }
  const PAD_X = 1;
  const PAD_TOP = 1;
  const PAD_BOTTOM = 3;
  return rects
    .filter((r) => r.width > 0 && r.height > 0)
    .map(
      (r) =>
        new DOMRect(
          r.left - PAD_X,
          r.top - PAD_TOP,
          r.width + PAD_X * 2,
          r.height + PAD_TOP + PAD_BOTTOM
        )
    );
}

function extractSanitizedPageText(pageEl: HTMLElement): string {
  if (!pageEl) return "";
  const clone = pageEl.cloneNode(true) as HTMLElement;
  const elementsToStrip = clone.querySelectorAll(
    '[data-html2canvas-ignore="true"], [data-no-print="true"], [data-pdf-ignore="true"], button'
  );
  elementsToStrip.forEach((el) => el.remove());

  // `innerText` on a detached node falls back to `textContent`, which has no line breaks between
  // blocks ("…7739736690Email address: …comHome: …"). That flattened text is what re-import reads
  // back, so it corrupted phone/email/sections. Attach the clone off-screen so the browser applies
  // layout and emits real line breaks.
  const host = pageEl.ownerDocument.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText =
    "position:fixed;left:-100000px;top:0;width:794px;pointer-events:none;opacity:0;";
  clone.style.transform = "none";
  clone.style.width = "794px";
  host.appendChild(clone);
  pageEl.ownerDocument.body.appendChild(host);
  try {
    return (clone.innerText || clone.textContent || "").replace(/\n{3,}/g, "\n\n");
  } finally {
    host.remove();
  }
}

/**
 * Generate and immediately download a PDF from the currently-rendered A4
 * document pages on the page.
 *
 * @param data - Current DocumentData, used to derive candidate name and fallback info.
 * @param options - Optional naming options (country, year, documentType).
 * @throws   If no document pages are found or capture fails.
 */
export async function generateDocumentPdf(
  data: DocumentData,
  options?: PdfNamingOptions
): Promise<{ filename: string; pdfBase64: string }> {
  // Dynamically import heavy libs only when the user actually clicks the button
  const [{ default: html2canvas }, { default: jsPDF }] = await Promise.all([
    import("html2canvas"),
    import("jspdf"),
  ]);

  // --- 1. Locate active document page elements --------------------------------
  const activeContainer =
    document.querySelector<HTMLElement>('[data-document-studio-canvas="true"]') ||
    document.querySelector<HTMLElement>('[class*="templateContainer"]') ||
    document;

  const rawPages = Array.from(
    activeContainer.querySelectorAll<HTMLElement>('[data-pdf-page="true"]')
  );

  // Filter out any hidden measurement nodes, zero-size pages, or aria-hidden elements
  const pageElements = rawPages.filter((el) => {
    if (el.closest('[aria-hidden="true"]')) return false;
    const style = window.getComputedStyle(el);
    return style.display !== "none" && style.visibility !== "hidden";
  });

  if (pageElements.length === 0) {
    throw new Error(
      "No document pages found. Make sure EuropassPage renders with data-pdf-page=\"true\"."
    );
  }

  // --- 2. Inline external images to Base64 to bypass canvas CORS restrictions --
  const restoreImages = await inlineExternalImages(pageElements);

  try {
    // --- 3. Wait for fonts & images ---------------------------------------------
    await document.fonts.ready;
    await Promise.all(pageElements.map((page) => waitForImages(page)));

    // --- 4. Create PDF ----------------------------------------------------------
    const pdf = new jsPDF({
      orientation: "portrait",
      unit: "mm",
      format: "a4",
      compress: true,
    });

    // --- 4. Capture each page (in parallel — captures are independent DOM
    // reads/canvas draws per element, only the jsPDF page insertion below
    // needs to stay in order) ------------------------------------------------
    const A4_WIDTH_PX = 794;
    const A4_HEIGHT_PX = 1123;

    // Link boxes measured in the *cloned* DOM (the layout that is actually rasterised into the
    // page image), in CSS px relative to the cloned page. The live DOM can differ (preview scale,
    // removed edit controls, stripped badges), which would put clickable areas in the wrong place.
    const pageLinkBoxes: Array<Array<{ url: string; x: number; y: number; w: number; h: number }>> =
      pageElements.map(() => []);

    const imageDatas = await Promise.all(
      pageElements.map(async (pageEl, pageIdx) => {
        // Temporarily remove box-shadow (screen-only decoration)
        const originalBoxShadow = pageEl.style.boxShadow;
        pageEl.style.boxShadow = "none";

        let canvas: HTMLCanvasElement;
        try {
          canvas = await html2canvas(pageEl, {
            scale: CAPTURE_SCALE,
            useCORS: true,
            allowTaint: false,
            backgroundColor: "#ffffff",
            logging: false,
            width: A4_WIDTH_PX,
            height: A4_HEIGHT_PX,
            windowWidth: A4_WIDTH_PX,
            windowHeight: A4_HEIGHT_PX,
            scrollX: 0,
            scrollY: 0,
            onclone: (clonedDoc, clonedElement) => {
              clonedDoc
                .querySelectorAll('[data-pdf-page="true"]')
                .forEach((el) => el.setAttribute("data-pdf-export", "true"));

              // 1a. Reveal print-only layouts that are hidden while editing
              clonedDoc
                .querySelectorAll<HTMLElement>('[data-pdf-only="true"]')
                .forEach((el) => {
                  el.style.display = "block";
                });

              // 1. Explicitly remove any screen-only elements marked for exclusion
              clonedDoc
                .querySelectorAll(
                  '[data-html2canvas-ignore="true"], [data-no-print="true"], [data-pdf-ignore="true"]'
                )
                .forEach((el) => el.remove());

              // 1b. Clean up any empty datesBadge brackets e.g. "[ ]", "[]", "[ - ]", "[ – ]"
              clonedElement
                .querySelectorAll<HTMLElement>('[class*="datesBadge"]')
                .forEach((badge) => {
                  const text = badge.textContent?.trim() || "";
                  if (
                    !text ||
                    text === "[]" ||
                    text === "[ ]" ||
                    text === "[-]" ||
                    text === "[ - ]" ||
                    text === "[ – ]" ||
                    text.includes("Add dates") ||
                    /^\[\s*[-–—\s]*\]$/.test(text)
                  ) {
                    badge.remove();
                  }
                });

              // Clean up any inputs or interactive edit elements in the cloned DOM for pure vector presentation
              clonedElement
                .querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input[data-editable="true"], textarea[data-editable="true"]')
                .forEach((input) => {
                  const span = clonedDoc.createElement("span");
                  span.textContent = input.value || "";
                  span.className = input.className;
                  input.parentNode?.replaceChild(span, input);
                });

              // Strip interactive dashed borders & focus styles from cloned export DOM
              clonedElement
                .querySelectorAll<HTMLElement>("*")
                .forEach((el) => {
                  if (el.style.borderBottomStyle === "dashed" || el.style.borderBottom?.includes("dashed")) {
                    el.style.borderBottom = "none";
                  }
                });

              // Strip empty bullet rows with trailing hyphens e.g. "• Listening - "
              clonedElement
                .querySelectorAll<HTMLElement>('[class*="bulletItem"]')
                .forEach((item) => {
                  const text = item.textContent?.replace(/^[•\s*-]+/, "").trim() || "";
                  if (text.endsWith("-") || text.endsWith(":") || !text) {
                    item.remove();
                  }
                });

              // Precise optical vertical alignment for Europass contact icons in html2canvas
              // html2canvas FontMetrics places text baseline ~21px below range top, drawing
              // text ~1.7mm lower than inline SVGs. position:relative shifts the SVG bounds
              // precisely into optical cap-height center without expanding the row.
              const contactRows = clonedElement.querySelectorAll<HTMLElement>('[class*="identityIconRow"]');
              contactRows.forEach((row) => {
                const svg = row.querySelector<SVGElement | HTMLElement>('svg');
                if (svg) {
                  svg.style.position = "relative";
                  svg.style.top = "1.7mm";
                }
              });

              // 2. Strip interactive section wrapper styles (drop rings, hover tints, borders)
              clonedElement
                .querySelectorAll<HTMLElement>('[data-section-id]')
                .forEach((node) => {
                  node.style.boxShadow = "none";
                  node.style.outline = "none";
                  node.style.backgroundColor = "transparent";
                  node.className = "relative";
                });

              // 3. Strip preview scaling transforms from ancestor elements so the
              // page renders at true 1:1 unscaled dimensions (not shrunken by PreviewScaler)
              let parent: HTMLElement | null = clonedElement.parentElement;
              while (parent && parent !== clonedDoc.body) {
                parent.style.transform = "none";
                parent.style.webkitTransform = "none";
                parent.style.margin = "0";
                parent.style.padding = "0";
                parent.style.position = "static";
                parent.style.width = "auto";
                parent.style.maxWidth = "none";
                parent.style.height = "auto";
                parent = parent.parentElement;
              }

              // Also reset any other scaled containers in cloned document
              clonedDoc
                .querySelectorAll<HTMLElement>('[style*="transform"]')
                .forEach((el) => {
                  el.style.transform = "none";
                  el.style.webkitTransform = "none";
                });

              // 4. Lock body and root margins
              clonedDoc.documentElement.style.margin = "0";
              clonedDoc.documentElement.style.padding = "0";
              clonedDoc.body.style.margin = "0";
              clonedDoc.body.style.padding = "0";

              // 5. Force clonedElement to natural 1:1 A4 pixel dimensions (794px × 1123px)
              // and eliminate any box-shadow or margins
              clonedElement.style.boxShadow = "none";
              clonedElement.style.textShadow = "none";
              clonedElement.style.transform = "none";
              clonedElement.style.margin = "0";
              clonedElement.style.position = "relative";
              clonedElement.style.width = `${A4_WIDTH_PX}px`;
              clonedElement.style.minWidth = `${A4_WIDTH_PX}px`;
              clonedElement.style.maxWidth = `${A4_WIDTH_PX}px`;
              clonedElement.style.height = `${A4_HEIGHT_PX}px`;
              clonedElement.style.minHeight = `${A4_HEIGHT_PX}px`;
              clonedElement.style.maxHeight = `${A4_HEIGHT_PX}px`;
              clonedElement.style.boxSizing = "border-box";
              clonedElement.style.overflow = "hidden";

              // 6. Strip box-shadows & text-shadows on all cloned nodes
              const allNodes = Array.from(clonedElement.querySelectorAll<HTMLElement>("*"));
              for (const node of allNodes) {
                if (node.style) {
                  if (node.style.boxShadow) node.style.boxShadow = "none";
                  if (node.style.textShadow) node.style.textShadow = "none";
                }
              }

              // 7. Sanitize all modern CSS color functions in cloned style tags (Tailwind v4 compatibility)
              const styleElements = Array.from(clonedDoc.querySelectorAll("style"));
              styleElements.forEach((styleTag) => {
                if (styleTag.textContent) {
                  styleTag.textContent = sanitizeModernColorFunctions(styleTag.textContent);
                }
              });

              // 8. Transfer CSS variables from document root
              const rootStyle = window.getComputedStyle(document.documentElement);
              const fontVar = rootStyle.getPropertyValue("--font-open-sans");
              if (fontVar) {
                clonedDoc.documentElement.style.setProperty(
                  "--font-open-sans",
                  fontVar
                );
              }

              // 9. Transfer loaded font faces to cloned document
              document.fonts.forEach((font) => {
                try {
                  clonedDoc.fonts.add(font);
                } catch {
                  // Ignore if font already added
                }
              });

              // 10. Strip any interactive toolbars or editor buttons from cloned element
              clonedElement
                .querySelectorAll(
                  '[data-html2canvas-ignore="true"], [data-no-print="true"], [data-pdf-ignore="true"], button'
                )
                .forEach((btn) => btn.remove());

              // 11. Enforce font rendering stability and strip modern shadows via high-priority style tag
              const style = clonedDoc.createElement("style");
              style.textContent = `
              *, *::before, *::after {
                font-variant-ligatures: none !important;
                font-feature-settings: "liga" 0 !important;
                box-shadow: none !important;
                text-shadow: none !important;
              }
              body, article, div, p, span, h1, h2, h3, h4, li, a {
                letter-spacing: 0.02px !important;
                word-spacing: normal !important;
              }
              a {
                color: #0c56a5 !important;
                text-decoration: underline !important;
                text-decoration-color: #0c56a5 !important;
                text-underline-offset: 2.2px !important;
                text-decoration-thickness: 0.55pt !important;
              }
            `;
              clonedDoc.head.appendChild(style);

              // 12. Measure link boxes in the final cloned layout (after all style/DOM changes).
              try {
                const cloneRect = clonedElement.getBoundingClientRect();
                if (cloneRect.width > 0 && cloneRect.height > 0) {
                  const boxes: typeof pageLinkBoxes[number] = [];
                  clonedElement
                    .querySelectorAll<HTMLElement>("a[href], [data-pdf-link]")
                    .forEach((el) => {
                      const rawHref = el.getAttribute("data-pdf-link") || el.getAttribute("href");
                      if (!rawHref || rawHref === "#" || rawHref.startsWith("javascript:")) return;
                      const url = normalizePdfUrl(rawHref);
                      if (!url) return;
                      getLinkTextRects(el).forEach((r) => {
                        if (r.width > 0 && r.height > 0) {
                          boxes.push({
                            url,
                            x: (r.left - cloneRect.left) / cloneRect.width,
                            y: (r.top - cloneRect.top) / cloneRect.height,
                            w: r.width / cloneRect.width,
                            h: r.height / cloneRect.height,
                          });
                        }
                      });
                    });
                  pageLinkBoxes[pageIdx] = boxes;
                }
              } catch {
                // Fall back to live-DOM measurement below.
              }
            },
          });
        } finally {
          // Always restore the box-shadow
          pageEl.style.boxShadow = originalBoxShadow;
        }

        return canvas.toDataURL("image/jpeg", 0.98);
      })
    );

    // --- 5. Assemble the PDF pages in order --------------------------------------
    imageDatas.forEach((imgData, i) => {
      // Add a new PDF page for every page after the first
      if (i > 0) {
        pdf.addPage("a4", "portrait");
      }

      const pageEl = pageElements[i];

      // 5a. Embed sanitized, selectable text layer positioned across the page for ATS & copy-paste
      const pageText = extractSanitizedPageText(pageEl);
      if (pageText.trim()) {
        // Hidden (white, under the page image) layer: keep it compact so that, now that every
        // block is its own line, a dense page's text is not cut off at the bottom.
        pdf.setFontSize(5);
        pdf.setTextColor(255, 255, 255);
        const lines = pdf.splitTextToSize(pageText, A4_W_MM - 18.1);
        const lineHeightMm = 2.2;
        let curY = 8;
        for (const line of lines) {
          if (curY > A4_H_MM - 12) break;
          pdf.text(line, 9.2, curY);
          curY += lineHeightMm;
        }
      }

      // 5b. Fill the entire A4 PDF page with the captured image (bicubic interpolation)
      pdf.addImage(imgData, "JPEG", 0, 0, A4_W_MM, A4_H_MM, "", "SLOW");

      // 5c. Attach real, clickable PDF hyperlinks on top of the image.
      // Prefer boxes measured in the cloned layout (matches the image exactly).
      const clonedBoxes = pageLinkBoxes[i];
      if (clonedBoxes && clonedBoxes.length > 0) {
        clonedBoxes.forEach((b) => {
          pdf.link(b.x * A4_W_MM, b.y * A4_H_MM, b.w * A4_W_MM, b.h * A4_H_MM, { url: b.url });
        });
        return;
      }

      const linkElements = Array.from(
        pageEl.querySelectorAll<HTMLElement>("a[href], [data-pdf-link]")
      );
      const pageRect = pageEl.getBoundingClientRect();
      if (pageRect.width > 0 && pageRect.height > 0) {
        linkElements.forEach((el) => {
          const rawHref =
            el.getAttribute("data-pdf-link") || el.getAttribute("href");
          if (!rawHref || rawHref === "#" || rawHref.startsWith("javascript:"))
            return;

          const normalizedUrl = normalizePdfUrl(rawHref);
          if (!normalizedUrl) return;

          getLinkTextRects(el).forEach((rect) => {
            if (rect.width > 0 && rect.height > 0) {
              const relX = (rect.left - pageRect.left) * (A4_W_MM / pageRect.width);
              const relY = (rect.top - pageRect.top) * (A4_H_MM / pageRect.height);
              const relW = rect.width * (A4_W_MM / pageRect.width);
              const relH = rect.height * (A4_H_MM / pageRect.height);
              if (relW > 0 && relH > 0) {
                pdf.link(relX, relY, relW, relH, { url: normalizedUrl });
              }
            }
          });
        });
      }
    });

    // --- 6. Set Metadata & Download ---------------------------------------------
    const filename = buildFilename(data, options);
    pdf.setProperties(buildPdfProperties(data, filename, options));

    const pdfBase64 = pdf.output("datauristring");
    if (options?.download !== false) pdf.save(filename);
    return { filename, pdfBase64 };
  } finally {
    restoreImages();
  }
}
