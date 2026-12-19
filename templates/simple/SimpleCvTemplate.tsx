"use client";

/**
 * templates/simple/SimpleCvTemplate.tsx
 *
 * Plain single-column A4 CV (no Europass branding, no photo). Renders the shared
 * `buildSimpleCvModel` output, so what you see here is exactly what the DOCX contains.
 *
 * Pagination: every block is measured in a hidden sandbox and packed onto A4 pages. Pages carry
 * `data-pdf-page="true"` inside a `templateContainer` element, which is the contract the PDF
 * generator captures — no PDF-specific code is needed.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { DocumentData } from "@/types";
import styles from "./simple.module.css";
import { paginate, USABLE_PX } from "./paginate";
import { normalizePdfUrl } from "@/features/document-generator/utils/linkUtils";
import { resolveSimpleTheme, themeCssVars } from "./themes";
import { buildSimpleCvModel, type SimpleCvEntry, type SimpleCvLine, type SimpleCvModel } from "./buildSimpleCvModel";

/**
 * Real <a> elements are what the PDF generator turns into clickable link annotations
 * (`a[href], [data-pdf-link]`). Plain text URLs only work in viewers that auto-detect them
 * (e.g. WhatsApp), not in browser PDF viewers.
 */
const AUTO_LINK_RE = new RegExp(
  "(" +
    [
      // explicit protocol or www.
      "https?:\\/\\/[^\\s<>\"]+",
      "www\\.[^\\s<>\"]+",
      // email addresses
      "[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)+",
      // bare domains such as "school.edu" or "iitb.ac.in/admissions" (common TLDs only, to avoid
      // false positives like "Node.js")
      "(?<![\\w@./-])(?:[a-z0-9-]+\\.)+(?:com|org|net|edu|gov|io|co|in|ac|uk|us|ca|au|de|fr|info|dev|app|ai|me|ly|ae|sg|nz|ie)(?![\\w@-])(?::\\d+)?(?:\\/[^\\s<>\"]*)?",
    ].join("|") +
    ")",
  "gi",
);

/** A meta line that is just a website without a protocol, e.g. "school.edu". */
const BARE_DOMAIN_RE = /^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:\/\S*)?$/i;

function Anchor({ text, href }: { text: string; href: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" data-pdf-link={href}>
      {text}
    </a>
  );
}

/** Wraps URLs / emails found inside free text in anchors. */
function Linkified({ text }: { text: string }) {
  const parts = text.split(AUTO_LINK_RE);
  if (parts.length === 1) return <>{text}</>;
  return (
    <>
      {parts.map((part, i) => {
        if (i % 2 === 0) return part;
        // Keep trailing sentence punctuation outside the link.
        const m = part.match(/^(.*?)([.,;:!?)\]]*)$/);
        const url = m?.[1] || part;
        const tail = m?.[2] || "";
        const href = normalizePdfUrl(url);
        return (
          <span key={i}>
            <Anchor text={url} href={href} />
            {tail}
          </span>
        );
      })}
    </>
  );
}

/** A value known to be a URL (portfolio, LinkedIn, ...): always a link, even without a protocol. */
function UrlLink({ text }: { text: string }) {
  const href = normalizePdfUrl(text);
  return /^(https?:|mailto:)/i.test(href) ? <Anchor text={text} href={href} /> : <>{text}</>;
}

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

interface Block {
  key: string;
  keepWithNext?: boolean;
  end?: boolean;
  node: ReactNode;
}

function Line({ line }: { line: SimpleCvLine }) {
  return <p className={line.bullet ? styles.bullet : styles.paragraph}><Linkified text={line.text} /></p>;
}

function entryBlocks(sectionId: string, idx: number, e: SimpleCvEntry): Block[] {
  const [firstLine, ...restLines] = e.body;
  const head: Block = {
    key: `${sectionId}-${idx}-head`,
    end: e.body.length === 0,
    node: (
      <>
        <div className={styles.entryHead}>
          <span className={styles.entryTitle}>{e.title || e.subtitle}</span>
          {e.dates && <span className={styles.entryDates}>{e.dates}</span>}
        </div>
        {e.title && e.subtitle && (
          <div className={styles.entrySubtitle}>
            <Linkified text={e.subtitle} />
          </div>
        )}
        {e.meta.map((m, i) => (
          <div key={i} className={styles.entryMeta}>
            {BARE_DOMAIN_RE.test(m) ? <UrlLink text={m} /> : <Linkified text={m} />}
          </div>
        ))}
        {firstLine && <Line line={firstLine} />}
      </>
    ),
  };
  const rest: Block[] = restLines.map((l, i) => ({
    key: `${sectionId}-${idx}-l${i}`,
    end: i === restLines.length - 1,
    node: <Line line={l} />,
  }));
  // A single-line body ends on the head block.
  if (firstLine && restLines.length === 0) head.end = true;
  return [head, ...rest];
}

export function buildSimpleCvBlocks(model: SimpleCvModel): Block[] {
  const blocks: Block[] = [];
  blocks.push({
    key: "header",
    end: true,
    node: (
      <>
        <h1 className={styles.name}>{model.name || "Your Name"}</h1>
        {model.contact.length > 0 && (
          <p className={styles.contactLine}>
            {model.contact.map((c, i) => (
              <span key={i}>
                {i > 0 && "  |  "}
                <Linkified text={c} />
              </span>
            ))}
          </p>
        )}
        {model.links.length > 0 && (
          <p className={styles.contactLine}>
            {model.links.map((l, i) => (
              <span key={i}>
                {i > 0 && "  |  "}
                <UrlLink text={l} />
              </span>
            ))}
          </p>
        )}
        <hr className={styles.headerRule} />
      </>
    ),
  });

  for (const s of model.sections) {
    blocks.push({
      key: `${s.id}-title`,
      keepWithNext: true,
      node: <h2 className={styles.sectionTitle}>{s.title}</h2>,
    });
    if (s.kind === "text") {
      s.lines.forEach((l, i) => blocks.push({ key: `${s.id}-t${i}`, end: i === s.lines.length - 1, node: <Line line={l} /> }));
    } else if (s.kind === "entries") {
      s.entries.forEach((e, i) => blocks.push(...entryBlocks(s.id, i, e)));
    } else if (s.kind === "inline") {
      blocks.push({ key: `${s.id}-inline`, end: true, node: <p className={styles.paragraph}>{s.items.join("  •  ")}</p> });
    } else {
      s.rows.forEach((r, i) =>
        blocks.push({
          key: `${s.id}-r${i}`,
          end: i === s.rows.length - 1,
          node: (
            <div className={styles.row}>
              <span className={styles.rowLabel}>{r.label}</span>
              <span className={styles.rowValue}>
                <Linkified text={r.value} />
              </span>
            </div>
          ),
        })
      );
    }
  }
  return blocks;
}

interface SimpleCvTemplateProps {
  data: DocumentData;
  /** Accepted for parity with EuropassTemplate; the simple layout is edited through the forms. */
  isInteractive?: boolean;
  activeSectionId?: string;
  onSelectSection?: (id: string) => void;
}

export function SimpleCvTemplate({ data }: SimpleCvTemplateProps) {
  const model = useMemo(() => buildSimpleCvModel(data), [data]);
  const blocks = useMemo(() => buildSimpleCvBlocks(model), [model]);
  const theme = resolveSimpleTheme(data.meta?.theme);
  const themeStyle = themeCssVars(theme) as CSSProperties;
  const headingClass = { rule: styles.headingRule, "accent-rule": styles.headingAccentRule, bar: styles.headingBar, plain: styles.headingPlain }[theme.heading];
  const measureRef = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<number[][]>(() => [blocks.map((_, i) => i)]);

  useIsoLayoutEffect(() => {
    let cancelled = false;
    const run = () => {
      const root = measureRef.current;
      if (!root || cancelled) return;
      const heights = blocks.map((_, i) => root.querySelector<HTMLElement>(`[data-blk="${i}"]`)?.offsetHeight ?? 0);
      const next = paginate(
        heights,
        blocks.map((b) => Boolean(b.keepWithNext)),
        USABLE_PX
      );
      setPages((prev) => {
        const sig = (p: number[][]) => p.map((x) => x.join(",")).join("|");
        return sig(prev) === sig(next) ? prev : next;
      });
    };
    run();
    if (typeof document !== "undefined" && document.fonts?.ready) {
      void document.fonts.ready.then(run);
    }
    return () => {
      cancelled = true;
    };
  }, [blocks, theme.id]);

  const total = pages.length;
  return (
    <>
      <div className={`${styles.templateContainer} ${headingClass}`} style={themeStyle} data-template="simple" data-theme={theme.id}>
        {pages.map((idxs, p) => (
          <article key={p} className={styles.page} data-pdf-page="true" data-page-number={p + 1} aria-label={`Document Page ${p + 1}`}>
            <div className={styles.pageContent}>
              {idxs.map((i) => (
                <div key={blocks[i]?.key ?? i} className={`${styles.block} ${blocks[i]?.end ? styles.blockEnd : ""}`}>
                  {blocks[i]?.node}
                </div>
              ))}
            </div>
            {total > 1 && (
              <div className={styles.pageNumberFooter} aria-hidden="true">
                Page {p + 1} / {total}
              </div>
            )}
          </article>
        ))}
      </div>
      <div ref={measureRef} className={`${styles.measure} ${headingClass}`} style={themeStyle} aria-hidden="true" data-html2canvas-ignore="true">
        {blocks.map((b, i) => (
          <div key={b.key} data-blk={i} className={`${styles.block} ${b.end ? styles.blockEnd : ""}`}>
            {b.node}
          </div>
        ))}
      </div>
    </>
  );
}
