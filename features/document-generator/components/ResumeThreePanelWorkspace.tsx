"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { DocumentData } from "@/types";
import { getCompleteSectionOrder, findCustomSection, customHiddenKey } from "../lib/customSections";
import type { GuidanceResult } from "../guidance/types";
import { CvTemplateRenderer } from "@/templates/CvTemplateRenderer";
import { A4_HEIGHT_PX, A4_WIDTH_PX } from "../preview/PreviewScaler";
import { ResumeSectionSidebar, RESUME_SECTION_METADATA } from "./ResumeSectionSidebar";
import { ResumeSectionEditor } from "./ResumeSectionEditor";
import { useDocumentState } from "../hooks/useDocumentState";
import { prepareExportData } from "@/lib/export/prepareExportData";
import {
  getProfileCompletion,
  getSectionStatus,
  type SectionSource,
} from "../lib/sectionStatus";

interface Props {
  data: DocumentData;
  guidance: GuidanceResult | null;
  selectedSectionId: string;
  onSelectSection: (id: string) => void;
  studentName?: string | null;
  onOpenAddContent: () => void;
}

const SOURCE_LABEL: Record<SectionSource, { text: string; cls: string }> = {
  crm: { text: "CRM populated", cls: "bg-sky-50 text-sky-700 border-sky-200" },
  edited: { text: "Manually edited", cls: "bg-violet-50 text-violet-700 border-violet-200" },
  ai: { text: "AI generated", cls: "bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200" },
  manual: { text: "Manual entry", cls: "bg-slate-100 text-slate-600 border-slate-200" },
  missing: { text: "Missing", cls: "bg-amber-50 text-amber-700 border-amber-200" },
};
// An empty section with no required fields is just optional, not a problem.
const OPTIONAL_LABEL = { text: "Optional · empty", cls: "bg-slate-100 text-slate-500 border-slate-200" };

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5];

/** A4 live preview with zoom, page navigation and expand. Never interactive. */
function LivePreview({ data, expanded, onToggleExpand }: { data: DocumentData; expanded: boolean; onToggleExpand: () => void }) {
  const viewData = useMemo(() => prepareExportData(data, "preview"), [data]);
  const boxRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [boxWidth, setBoxWidth] = useState(0);
  const [naturalHeight, setNaturalHeight] = useState(A4_HEIGHT_PX);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setBoxWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e.contentRect.height > 0 && setNaturalHeight(e.contentRect.height));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fit = boxWidth > 0 ? Math.max(0.2, (boxWidth - 24) / A4_WIDTH_PX) : 0.5;
  const scale = fit * zoom;
  const pages = Math.max(1, Math.round(naturalHeight / A4_HEIGHT_PX));

  function goToPage(n: number) {
    boxRef.current?.scrollTo({ top: (n - 1) * A4_HEIGHT_PX * scale, behavior: "smooth" });
  }
  const stepZoom = (dir: 1 | -1) => {
    const i = ZOOMS.indexOf(zoom);
    setZoom(ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, i + dir))]);
  };

  return (
    <section className="flex flex-col h-full min-h-0 bg-[#E2E6EE]" aria-label="Live CV preview">
      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-white border-b border-slate-200 text-xs flex-shrink-0">
        <span className="font-semibold text-slate-700">Live preview · A4</span>
        <div className="flex items-center gap-1">
          <button type="button" className="px-1.5 py-0.5 rounded border border-slate-200 hover:bg-slate-50 cursor-pointer" onClick={() => stepZoom(-1)} aria-label="Zoom out">−</button>
          <span className="w-10 text-center tabular-nums" data-testid="zoom-level">{Math.round(zoom * 100)}%</span>
          <button type="button" className="px-1.5 py-0.5 rounded border border-slate-200 hover:bg-slate-50 cursor-pointer" onClick={() => stepZoom(1)} aria-label="Zoom in">+</button>
          <span className="mx-1 h-3.5 w-px bg-slate-200" />
          <button type="button" className="px-1.5 py-0.5 rounded border border-slate-200 hover:bg-slate-50 cursor-pointer" onClick={() => goToPage(1)} aria-label="First page">⏮</button>
          <span className="tabular-nums text-slate-500" data-testid="page-count">{pages} {pages === 1 ? "page" : "pages"}</span>
          {Array.from({ length: Math.min(pages, 6) }, (_, i) => (
            <button key={i} type="button" className="px-1.5 py-0.5 rounded border border-slate-200 hover:bg-slate-50 cursor-pointer" onClick={() => goToPage(i + 1)}>
              {i + 1}
            </button>
          ))}
          <span className="mx-1 h-3.5 w-px bg-slate-200" />
          <button type="button" className="px-2 py-0.5 rounded border border-slate-200 hover:bg-slate-50 cursor-pointer" onClick={onToggleExpand}>
            {expanded ? "Close" : "Expand"}
          </button>
        </div>
      </div>
      <div ref={boxRef} className="flex-1 min-h-0 overflow-auto py-3 px-3">
        <div aria-hidden="true" style={{ width: A4_WIDTH_PX * scale, height: naturalHeight * scale, margin: "0 auto" }}>
          <div
            ref={contentRef}
            style={{ width: A4_WIDTH_PX, transform: `scale(${scale})`, transformOrigin: "top left" }}
          >
            <CvTemplateRenderer data={viewData} isInteractive={false} />
          </div>
        </div>
      </div>
    </section>
  );
}

export function ResumeThreePanelWorkspace({
  data,
  guidance,
  selectedSectionId,
  onSelectSection,
  studentName,
  onOpenAddContent,
}: Props) {
  const { setMeta } = useDocumentState();
  const [tab, setTab] = useState<"sections" | "edit" | "preview">("edit");
  const [expanded, setExpanded] = useState(false);

  const order = useMemo(
    () => ["personalDetails", ...getCompleteSectionOrder({ sectionOrder: data.sectionOrder, customSections: data.customSections })],
    [data.sectionOrder, data.customSections]
  );
  const completion = useMemo(() => getProfileCompletion(data, order), [data, order]);
  const status = useMemo(() => getSectionStatus(data, selectedSectionId), [data, selectedSectionId]);
  const exportData = useMemo(() => prepareExportData(data, "preview"), [data]);
  const customEntry = findCustomSection(data, selectedSectionId);
  // Custom sections are hidden by title (the export filter matches `custom:<title>`).
  const hideKey = customEntry ? customHiddenKey(customEntry) : selectedSectionId;
  const hidden = (data.meta?.hiddenSections ?? []).includes(hideKey);
  // The declaration is always part of the CV, so it cannot be hidden.
  const canHide = selectedSectionId !== "personalDetails" && selectedSectionId !== "declaration";
  const title = customEntry
    ? customEntry.title.trim() || "Untitled section"
    : RESUME_SECTION_METADATA[selectedSectionId]?.title ?? selectedSectionId;
  const src = status.source === "missing" && status.validity === "ok" ? OPTIONAL_LABEL : SOURCE_LABEL[status.source];

  function toggleHidden() {
    const cur = data.meta?.hiddenSections ?? [];
    setMeta({
      hiddenSections: hidden ? cur.filter((s) => s !== hideKey) : [...cur, hideKey],
    });
  }

  const select = (id: string) => {
    onSelectSection(id);
    setTab("edit");
  };

  const panel = (key: typeof tab, cls: string, children: ReactNode) => (
    <div className={`${tab === key ? "flex" : "hidden"} lg:flex flex-col min-h-0 min-w-0 ${cls}`}>{children}</div>
  );

  return (
    <div className="flex-1 flex flex-col min-h-0 min-w-0" data-testid="three-panel-workspace">
      {/*
        Unscaled, off-screen copy used only for PDF capture. html2canvas cannot
        capture pages under the preview's CSS scale transform, so the export
        reads this copy (it comes first in the DOM; the scaled preview is aria-hidden).
      */}
      <div
        data-testid="pdf-export-root"
        style={{ position: "fixed", left: -10000, top: 0, width: A4_WIDTH_PX, pointerEvents: "none" }}
      >
        <CvTemplateRenderer data={exportData} isInteractive={false} />
      </div>
      {/* Tablet / mobile panel switch */}
      <div className="lg:hidden flex border-b border-slate-200 bg-white text-xs flex-shrink-0" role="tablist">
        {(["sections", "edit", "preview"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`flex-1 py-2 font-medium cursor-pointer ${tab === t ? "text-slate-900 border-b-2 border-slate-900" : "text-slate-500"}`}
          >
            {t === "sections" ? "Sections" : t === "edit" ? "Edit" : "Preview"}
          </button>
        ))}
      </div>

      <div className="flex-1 min-h-0 flex lg:grid lg:grid-cols-[20%_45%_35%]">
        {/* ── Left 20%: identity, completion, navigation ── */}
        {panel(
          "sections",
          "w-full lg:w-auto bg-[#FAFBFD] border-r border-slate-200 overflow-hidden",
          <>
            <div className="p-3 border-b border-slate-200 bg-white flex-shrink-0" data-testid="student-identity">
              <p className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Candidate</p>
              <p className="text-sm font-semibold text-slate-900 truncate">{studentName || data.personal?.fullName || "No student selected"}</p>
              <div className="mt-2" aria-label="Profile completion">
                <div className="flex justify-between text-[10px] text-slate-500">
                  <span>Profile completion</span>
                  <span data-testid="completion-percent">{completion.percent}%</span>
                </div>
                <div className="h-1.5 rounded bg-slate-200 overflow-hidden">
                  <div className="h-full bg-emerald-500" style={{ width: `${completion.percent}%` }} />
                </div>
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto [&>aside]:w-full [&>aside]:border-r-0">
              <ResumeSectionSidebar data={data} guidance={guidance} selectedSectionId={selectedSectionId} onSelectSection={select} />
            </div>
            <button
              type="button"
              onClick={onOpenAddContent}
              className="m-2 py-2 rounded-lg border border-dashed border-slate-300 text-xs font-semibold text-slate-600 hover:bg-white cursor-pointer flex-shrink-0"
            >
              + Add section
            </button>
          </>
        )}

        {/* ── Centre 45%: forms ── */}
        {panel(
          "edit",
          "w-full lg:w-auto bg-white overflow-hidden",
          <>
            <div className="flex flex-wrap items-center gap-2 px-4 py-2 border-b border-slate-100 text-[11px] flex-shrink-0" data-testid="section-status">
              <span className="font-semibold text-slate-700">{title}</span>
              <span className={`px-1.5 py-0.5 rounded border ${src.cls}`} data-testid="source-badge">{src.text}</span>
              {status.validity === "invalid" && <span className="px-1.5 py-0.5 rounded border bg-red-50 text-red-700 border-red-200">Invalid</span>}
              {status.validity === "missing" && <span className="px-1.5 py-0.5 rounded border bg-amber-50 text-amber-700 border-amber-200">Missing fields</span>}
              {canHide && (
                <button type="button" onClick={toggleHidden} className="ml-auto px-2 py-0.5 rounded border border-slate-200 hover:bg-slate-50 cursor-pointer">
                  {hidden ? "Show in CV" : "Hide from CV"}
                </button>
              )}
            </div>
            {status.messages.length > 0 && (
              <ul className="px-4 py-1.5 text-[11px] text-amber-800 bg-amber-50/60 border-b border-amber-100 space-y-0.5 flex-shrink-0 max-h-24 overflow-y-auto" data-testid="section-messages">
                {status.messages.map((m) => <li key={m}>{m}</li>)}
              </ul>
            )}
            {hidden && (
              <p className="px-4 py-1.5 text-[11px] text-slate-600 bg-slate-50 border-b border-slate-100 flex-shrink-0">
                This section is hidden from the preview and PDF. Its content is kept.
              </p>
            )}
            <ResumeSectionEditor selectedSectionId={selectedSectionId} guidance={guidance} onSelectSection={select} />
          </>
        )}

        {/* ── Right 35%: live preview ── */}
        {panel("preview", "w-full lg:w-auto", <LivePreview data={data} expanded={false} onToggleExpand={() => setExpanded(true)} />)}
      </div>

      {expanded && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4" role="dialog" aria-label="Expanded preview">
          <div className="w-full max-w-4xl h-full bg-white rounded-xl overflow-hidden shadow-2xl">
            <LivePreview data={data} expanded onToggleExpand={() => setExpanded(false)} />
          </div>
        </div>
      )}
    </div>
  );
}
