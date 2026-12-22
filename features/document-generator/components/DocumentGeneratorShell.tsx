"use client";

import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { DocumentProvider, getResumeSessionStorageKey } from "../state/DocumentContext";
import { AppHeader } from "@/components/common/AppHeader";
import { useDocumentState } from "../hooks/useDocumentState";
import { testStudentData } from "../utils/testStudentData";
import type { ResumeDraftRecord } from "../types/draft";
import { ResumeDraftsModal } from "./ResumeDraftsModal";
import {
  createSwitchGate,
  pickDraftForApplication,
  runApplicationSwitch,
  type SaveFailureChoice,
} from "../lib/applicationSwitch";
import { findLocalDraftsForStudent, getAllResumeDrafts, saveResumeDraftVerified } from "../lib/resumeDraftStorage";
import { applyCrmRefresh, captureCrmBaseline, planCrmRefresh, type ConflictResolution, type RefreshPlan } from "../lib/crmRefresh";
import { CrmRefreshDialog } from "./CrmRefreshDialog";
import { findCustomSection } from "../lib/customSections";
import { usePdfGenerator } from "../hooks/usePdfGenerator";
import { useGlobalStudent } from "@/lib/context/GlobalStudentContext";
import { mapCrmToNormalizedStudent, mapNormalizedToResume } from "@/services/normalization";
import type { NormalizedAppliedProgram, NormalizedQualification } from "@/types/normalizedStudent";
import type { CrmSnapshot } from "@/types/crmSnapshot";
import { useAcademicAlignment } from "@/features/academic-alignment/hooks/useAcademicAlignment";
import type { TransitionContext } from "@/services/academicAlignment/types";

// Guidance system
import type { ApplicationTarget } from "../guidance/types";
import { getAdmissionsGuidance } from "../guidance/getAdmissionsGuidance";

// Redesigned components
import { ResumeWorkspaceHeader } from "./ResumeWorkspaceHeader";
import { ResumeSectionSidebar, RESUME_SECTION_METADATA } from "./ResumeSectionSidebar";
import { ResumeSectionEditor } from "./ResumeSectionEditor";
import { ResumeDocumentWorkspace } from "./ResumeDocumentWorkspace";
import { ResumeThreePanelWorkspace } from "./ResumeThreePanelWorkspace";
import { prepareExportData } from "@/lib/export/prepareExportData";
import { buildFlatSectionsFromCv } from "@/features/dashboard/utils/documentStudioSync";
import { ResumeEditDrawer } from "./ResumeEditDrawer";
import { AddContentModal } from "./AddContentModal";
import { RearrangeSectionsModal } from "./RearrangeSectionsModal";
import {
  SECTION_EDITOR_OPEN_EVENT,
  type SectionEditorOpenDetail,
} from "@/templates/europass/sections/PendingSectionForm";
import { ResumeSectionsDrawer } from "./ResumeSectionsDrawer";
import { AcademicProfileProvider } from "../context/AcademicProfileContext";
import { ResumeContextPanel } from "./ResumeContextPanel";
import { ResumeStudentDetailsModal } from "./ResumeStudentDetailsModal";
import { ResumeDeveloperToolsModal } from "./ResumeDeveloperToolsModal";
import { ResumeImportModal } from "./ResumeImportModal";
import { StudentSelectModal } from "@/features/sop-generator/components/StudentSelectModal";
import { PreviewScaler } from "../preview/PreviewScaler";
import { EuropassTemplate } from "@/templates/europass/EuropassTemplate";
import { syncFinalizedPdf } from "@/lib/export/syncFinalizedPdf";
import { resolveSimpleTheme } from "@/templates/simple/themes";
import type { CvThemeId } from "@/types";

/**
 * Inner shell — rendered inside DocumentProvider so it can read and update context.
 */
function GeneratorLayout() {
  const {
    data,
    loadStudent,
    setMeta,
    reset,
    addEducation,
    addEmployment,
    addInternship,
    addAcademicProject,
    addCertification,
    addAcademicInterest,
    addAchievement,
    addLeadershipActivity,
    addVolunteering,
    addLanguage,
    addSkill,
    addHobby,
    addRecommendation,
    deleteSection,
  } = useDocumentState();
  const {
    selectedStudentData,
    selectedStudentId,
    selectStudent,
    clearStudent: clearGlobalStudent,
    applicationTarget,
    setApplicationTarget,
    lastLoadedStudentId,
    setLastLoadedStudentId,
  } = useGlobalStudent();

  // ── CV layout (Europass | Simple) ───────────────────────────────────────────
  // A presentation choice that travels with the document (`meta.template`). The ref remembers the
  // counsellor's choice so a CRM load / application switch keeps the layout while the CONTENT is
  // still replaced; restoring a saved draft adopts that draft's own layout.
  const templatePrefRef = useRef<"europass" | "simple">("europass");
  const themePrefRef = useRef<CvThemeId>("classic");
  const withTemplatePref = (meta: NonNullable<typeof data.meta>) =>
    templatePrefRef.current === "simple"
      ? { ...meta, template: "simple" as const, theme: themePrefRef.current !== "classic" ? themePrefRef.current : undefined }
      : meta;
  const cvTemplate: "europass" | "simple" = data.meta?.template === "simple" ? "simple" : "europass";
  function handleCvTemplateChange(next: "europass" | "simple") {
    templatePrefRef.current = next;
    setMeta({ template: next === "simple" ? "simple" : undefined });
  }
  const cvTheme: CvThemeId = resolveSimpleTheme(data.meta?.theme).id;
  function handleCvThemeChange(next: CvThemeId) {
    themePrefRef.current = next;
    setMeta({ theme: next === "classic" ? undefined : next });
  }
  // `/resume-builder?template=simple` (the dashboard's "Simple CV" card) starts in the simple layout.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("template") === "simple") {
      templatePrefRef.current = "simple";
      queueMicrotask(() => setMeta({ template: "simple" }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Active Section Selection in Resume Structure ───────────────────────────
  const [selectedSectionId, setSelectedSectionId] = useState<string>("personalDetails");

  // ── Draft management state (initialized lazily to avoid setState in effect) ──
  // Starts at 0 on server and client; the real count is read from storage after hydration.
  const [draftCount, setDraftCount] = useState<number>(0);
  useEffect(() => {
    queueMicrotask(() => setDraftCount(getAllResumeDrafts().length));
  }, []);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [activeDraftStudentName, setActiveDraftStudentName] = useState<string | null>(null);
  const [activeDraftScope, setActiveDraftScope] = useState<{ studentId: string | null; programId: string | null }>({
    studentId: null,
    programId: null,
  });
  const [draftsModalOpen, setDraftsModalOpen] = useState(false);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [savedNoticeText, setSavedNoticeText] = useState<string | null>(null);
  // Persistent save status for the header button (the notice above disappears after a few seconds).
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);

  // ── Modals state ───────────────────────────────────────────────────────────
  const [studentSelectOpen, setStudentSelectOpen] = useState(false);
  const [studentDetailsOpen, setStudentDetailsOpen] = useState(false);
  const [devToolsOpen, setDevToolsOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  // Manual CV without CRM: opens the workspace with empty fields (no placeholder data).
  const [manualStarted, setManualStarted] = useState(false);

  // ── Document-First Modals and Drawers state ──────────────────────────────
  const [isEditDrawerOpen, setIsEditDrawerOpen] = useState(false);
  const [isAddContentOpen, setIsAddContentOpen] = useState(false);
  const [isRearrangeOpen, setIsRearrangeOpen] = useState(false);
  const [isSectionsDrawerOpen, setIsSectionsDrawerOpen] = useState(false);

  // ── Collapsible sidebars & responsive layout state ─────────────────────────
  const [isContextOpen, setIsContextOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [viewMode, setViewMode] = useState<"edit" | "preview" | "split" | "editor">("split");

  // ── Application Target is read & synced directly from GlobalStudentContext ──

  const guidance = useMemo(
    () => getAdmissionsGuidance(applicationTarget),
    [applicationTarget]
  );

  // ── CRM Snapshot & Multi-Program State ─────────────────────────────────────
  const [currentSnapshot, setCurrentSnapshot] = useState<CrmSnapshot | null>(null);
  const [availablePrograms, setAvailablePrograms] = useState<NormalizedAppliedProgram[]>([]);
  const [selectedProgramId, setSelectedProgramId] = useState<string>("");

  // Track the last loaded student ID to prevent re-processing identical payloads
  const lastLoadedStudentIdRef = useRef<string | null>(null);

  const studentFullName = data.personal?.fullName?.trim() || "";

  // ── Normalized Qualifications from Resume data ────────────────────────────
  const qualifications: NormalizedQualification[] = useMemo(() => {
    return (data.education ?? []).map((edu, idx) => {
      const extractedSubjects =
        edu.description?.match(/Subjects:\s*([^|]+)/i)?.[1]?.trim() || undefined;

      const is12th = /\b(12th|higher\s*secondary|senior\s*secondary)\b/i.test(edu.qualification || "");
      const is10th = /\b(10th|secondary)\b/i.test(edu.qualification || "");
      const levelOfStudy = is12th ? "12th" : is10th ? "10th" : undefined;

      return {
        id: edu.id || `edu-${idx}`,
        qualification: edu.qualification || "Degree",
        fieldOfStudy: edu.fieldOfStudy || edu.qualification || "General",
        institution: edu.institution,
        levelOfStudy,
        subjects: extractedSubjects,
        completionYear: edu.endDate ? edu.endDate.slice(0, 4) : undefined,
      };
    });
  }, [data.education]);

  // ── Target Program from application target or selected program ────────────
  const targetProgram: NormalizedAppliedProgram | null = useMemo(() => {
    if (!applicationTarget.intendedCourse && !applicationTarget.universityName) {
      return null;
    }
    return {
      id: selectedProgramId || "resume-target-program",
      university: applicationTarget.universityName || "Target University",
      course: applicationTarget.intendedCourse || "Target Course",
      country: applicationTarget.destinationCountry || "Target Country",
      degreeLevel: applicationTarget.degreeLevel || "Master's",
      courseCategory: applicationTarget.courseCategory || "Other",
    };
  }, [applicationTarget, selectedProgramId]);

  const effectiveStudentId =
    selectedStudentId ||
    (studentFullName ? `student-${studentFullName.toLowerCase().replace(/\s+/g, "-")}` : null);
  const effectiveProgramId = selectedProgramId || targetProgram?.id || null;

  // ── Sanitized Evidence for Academic Alignment ─────────────────────────────
  const availableCertifications = useMemo(() => {
    return (data.certifications ?? [])
      .filter((c): c is typeof c & { name: string } => Boolean(c.name && c.name.trim()))
      .map((c) => ({ id: c.id, name: c.name, issuer: c.provider }));
  }, [data.certifications]);

  const availableProjects = useMemo(() => {
    return (data.academicProjects ?? [])
      .filter((p): p is typeof p & { title: string } => Boolean(p.title && p.title.trim()))
      .map((p) => ({ id: p.id, title: p.title, description: p.description }));
  }, [data.academicProjects]);

  const availableSkills = useMemo(() => {
    return (data.skills ?? [])
      .filter((s): s is typeof s & { name: string } => Boolean(s.name && s.name.trim()))
      .map((s) => ({ id: s.id, name: s.name }));
  }, [data.skills]);

  const availableInternships = useMemo(() => {
    // Alignment evidence covers professional employment and internships alike.
    return [...(data.employment ?? []), ...(data.internships ?? [])]
      .filter((i): i is typeof i & { role: string } => Boolean(i.role && i.role.trim()))
      .map((i) => ({
        id: i.id,
        role: i.role,
        organization: i.company,
        description: i.description,
      }));
  }, [data.employment, data.internships]);

  // ── Academic Alignment Hook (Non-blocking Informational Engine) ───────────
  const {
    result: alignmentResult,
    isStale: isAlignmentStale,
    staleReason: alignmentStaleReason,
    confirmIntentionalTransition,
    resetResolution,
  } = useAcademicAlignment({
    studentId: effectiveStudentId,
    programId: effectiveProgramId,
    targetProgram,
    qualifications,
    workExperience: availableInternships.map((intern) => ({
      id: intern.id,
      jobTitle: intern.role,
      employer: intern.organization,
      description: intern.description,
    })),
    certifications: availableCertifications,
    academicProjects: availableProjects,
    skills: availableSkills,
    internships: availableInternships,
  });

  const REPEATABLE_SECTION_IDS = [
    "education",
    "employment",
    "internships",
    "academicProjects",
    "certifications",
    "academicInterests",
    "achievements",
    "leadershipActivities",
    "volunteering",
    "languages",
    "skills",
    "hobbies",
    "recommendations",
  ];

  const [isConfirmingTransition, setIsConfirmingTransition] = useState(false);
  const handleConfirmTransition = useCallback(
    async (transitionContext: TransitionContext) => {
      setIsConfirmingTransition(true);
      try {
        const ok = await confirmIntentionalTransition(transitionContext);
        if (ok) {
          setSavedNoticeText("✓ Transition rationale recorded.");
          setTimeout(() => setSavedNoticeText(null), 3000);
        }
        return ok;
      } finally {
        setIsConfirmingTransition(false);
      }
    },
    [confirmIntentionalTransition]
  );

  const handleAddRepeatableEntry = useCallback((secId: string) => {
    switch (secId) {
      case "education":
        addEducation();
        break;
      case "employment":
        addEmployment();
        break;
      case "internships":
        addInternship();
        break;
      case "academicProjects":
        addAcademicProject();
        break;
      case "certifications":
        addCertification();
        break;
      case "academicInterests":
        addAcademicInterest();
        break;
      case "achievements":
        addAchievement();
        break;
      case "leadershipActivities":
        addLeadershipActivity();
        break;
      case "volunteering":
        addVolunteering();
        break;
      case "languages":
        addLanguage();
        break;
      case "skills":
        addSkill();
        break;
      case "hobbies":
        addHobby();
        break;
      case "recommendations":
        addRecommendation();
        break;
    }
  }, [
    addEducation,
    addEmployment,
    addInternship,
    addAcademicProject,
    addCertification,
    addAcademicInterest,
    addAchievement,
    addLeadershipActivity,
    addVolunteering,
    addLanguage,
    addSkill,
    addHobby,
    addRecommendation,
  ]);

  // The pencil / "+" on a section heading in the inline canvas fires this event.
  // Open the section's edit drawer (and add a blank entry for "+").
  useEffect(() => {
    function onSectionEditorOpen(e: Event) {
      const detail = (e as CustomEvent<SectionEditorOpenDetail>).detail;
      if (!detail?.sectionId) return;
      setSelectedSectionId(detail.sectionId);
      if (detail.mode === "add" && REPEATABLE_SECTION_IDS.includes(detail.sectionId)) {
        handleAddRepeatableEntry(detail.sectionId);
      }
      setIsEditDrawerOpen(true);
    }
    window.addEventListener(SECTION_EDITOR_OPEN_EVENT, onSectionEditorOpen);
    return () => window.removeEventListener(SECTION_EDITOR_OPEN_EVENT, onSectionEditorOpen);
  }, [handleAddRepeatableEntry]);

  const handleRemoveSection = useCallback((secId: string) => {
    const customEntry = findCustomSection(data, secId);
    if (customEntry) {
      deleteSection(customEntry.id);
      setSelectedSectionId("personalDetails");
      setSavedNoticeText(`✓ Removed ${customEntry.title} from resume.`);
      setTimeout(() => setSavedNoticeText(null), 3000);
      return;
    }
    switch (secId) {
      case "aboutMe":
        loadStudent({ ...data, aboutMe: "" });
        break;
      case "declaration":
        loadStudent({ ...data, declaration: "" });
        break;
      case "englishCertificate":
        loadStudent({ ...data, englishCertificate: undefined });
        break;
      case "portfolio":
        loadStudent({
          ...data,
          portfolioUrl: undefined,
          personal: { ...data.personal, portfolioUrl: undefined },
        });
        break;
      default:
        loadStudent({ ...data, [secId]: [] });
        break;
    }
    setSavedNoticeText(`✓ Removed ${secId} from resume.`);
    setTimeout(() => setSavedNoticeText(null), 3000);
  }, [data, loadStudent, deleteSection]);

  // ── React to global student selection ──────────────────────────────────────
  useEffect(() => {
    if (selectedStudentData && selectedStudentId && selectedStudentId !== lastLoadedStudentId) {
      setLastLoadedStudentId(selectedStudentId);

      if (selectedStudentId === "sample-aarav-mehta") {
        queueMicrotask(() => {
          const studentStorageKey = getResumeSessionStorageKey(selectedStudentId);
          let loadedAaravData = testStudentData;
          if (typeof window !== "undefined") {
            try {
              const saved = localStorage.getItem(studentStorageKey) ?? sessionStorage.getItem(studentStorageKey);
              if (saved) {
                loadedAaravData = JSON.parse(saved);
              }
            } catch {}
          }
          loadStudent(loadedAaravData);
          setCurrentSnapshot(selectedStudentData);
          setAvailablePrograms([]);
          setSelectedProgramId("");
          setActiveDraftId(null);
          setActiveDraftStudentName(null);
        });
        return;
      }

      const source = "senior-crm-api" as const;
      const normalized = mapCrmToNormalizedStudent(selectedStudentData, { source });
      const { student, target } = mapNormalizedToResume(normalized);

      queueMicrotask(() => {
        editorEpochRef.current++;
        switchGateRef.current.invalidate();
        if (switchPromptResolveRef.current) {
          const resolve = switchPromptResolveRef.current;
          switchPromptResolveRef.current = null;
          setSwitchPrompt(null);
          resolve("stay");
        }
        // Remember the CRM values this CV was generated from, so a later "Refresh from CRM"
        // can tell counsellor edits apart from untouched CRM fields.
        loadStudent({
          ...student,
          meta: withTemplatePref({
            ...student.meta,
            crmBaseline: captureCrmBaseline(student),
            crmSyncedAt: new Date().toISOString(),
          }),
        });

        if (target && Object.keys(target).length > 0) {
          setApplicationTarget(target);
        } else {
          setApplicationTarget({});
        }

        setCurrentSnapshot(selectedStudentData);
        setAvailablePrograms(normalized.applications.all);
        setSelectedProgramId(
          normalized.applications.activeProgramId ||
          normalized.applications.all[0]?.id ||
          ""
        );

        setActiveDraftId(null);
        setActiveDraftStudentName(null);
        setActiveDraftScope({
          studentId: selectedStudentId,
          programId: normalized.applications.activeProgramId || normalized.applications.all[0]?.id || null,
        });
        // The freshly loaded CRM CV is the clean baseline for unsaved-change detection.
        setTimeout(() => {
          lastSavedJsonRef.current = JSON.stringify(dataRef.current);
        }, 400);
      });
    } else if (!selectedStudentId && lastLoadedStudentId !== null) {
      queueMicrotask(() => {
        setLastLoadedStudentId(null);
        setCurrentSnapshot(null);
        setAvailablePrograms([]);
        setSelectedProgramId("");
        setActiveDraftId(null);
        setActiveDraftStudentName(null);
      });
    }
  }, [selectedStudentData, selectedStudentId, lastLoadedStudentId, setLastLoadedStudentId, loadStudent, setApplicationTarget]);

  // ── Application (programme) switching ─────────────────────────────────────
  // Saves the application being left (verified), then restores the destination's own draft or
  // starts a fresh CV from the CRM baseline. Nothing is carried between applications.
  const switchGateRef = useRef(createSwitchGate());
  const editorEpochRef = useRef(0);
  const markCleanRef = useRef(false);
  const switchPromptResolveRef = useRef<((c: SaveFailureChoice) => void) | null>(null);
  const [switchPrompt, setSwitchPrompt] = useState<{ error?: string } | null>(null);

  function resolveSwitchPrompt(choice: SaveFailureChoice) {
    const resolve = switchPromptResolveRef.current;
    switchPromptResolveRef.current = null;
    setSwitchPrompt(null);
    resolve?.(choice);
  }

  async function loadDestinationDrafts(studentId: string): Promise<ResumeDraftRecord[]> {
    const byId = new Map<string, ResumeDraftRecord>();
    for (const d of findLocalDraftsForStudent(studentId)) byId.set(d.id, d);
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4000);
      const res = await fetch(`/api/resume/drafts?studentId=${encodeURIComponent(studentId)}`, {
        cache: "no-store",
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      const json = res.ok ? await res.json() : null;
      if (json?.success) {
        for (const d of json.drafts as ResumeDraftRecord[]) {
          const prev = byId.get(d.id);
          if (!prev || new Date(d.savedAt) > new Date(prev.savedAt)) byId.set(d.id, d);
        }
      }
    } catch {
      /* offline: local drafts only */
    }
    return [...byId.values()];
  }

  async function handleProgramChange(programId: string) {
    const snapshot = currentSnapshot;
    const studentId = selectedStudentId;
    if (!snapshot || !studentId) return;
    const nextProgram = programId || null;
    if ((selectedProgramId || null) === nextProgram) return;

    const token = switchGateRef.current.begin();
    const outcome = await runApplicationSwitch<ResumeDraftRecord>({
      isDirty: () =>
        lastSavedJsonRef.current !== null && JSON.stringify(dataRef.current) !== lastSavedJsonRef.current,
      save: () => saveDraftRef.current({ silent: true }),
      onSaveFailed: (error) =>
        new Promise<SaveFailureChoice>((resolve) => {
          switchPromptResolveRef.current = resolve;
          setSwitchPrompt({ error });
        }),
      findDestinationDraft: async () => pickDraftForApplication(await loadDestinationDrafts(studentId), studentId, nextProgram),
      restore: (draft) => {
        setSelectedProgramId(programId);
        handleRestoreDraft(draft);
      },
      initFresh: () => {
        const normalized = mapCrmToNormalizedStudent(snapshot, { source: "senior-crm-api", activeProgramId: programId });
        const { student, target } = mapNormalizedToResume(normalized);
        editorEpochRef.current++;
        markCleanRef.current = true;
        loadStudent({
          ...student,
          meta: withTemplatePref({ ...student.meta, crmBaseline: captureCrmBaseline(student), crmSyncedAt: new Date().toISOString() }),
        });
        setSelectedProgramId(programId);
        setApplicationTarget(target && Object.keys(target).length > 0 ? target : {});
        setActiveDraftId(null);
        setActiveDraftStudentName(null);
        setActiveDraftScope({ studentId, programId: nextProgram });
        setSavedNoticeText("✓ New CV started for this application from the CRM. The previous application is saved separately.");
        setTimeout(() => setSavedNoticeText(null), 5000);
      },
      isCurrent: () => switchGateRef.current.isCurrent(token) && selectedStudentIdRef.current === studentId,
    });
    if (outcome.status === "stayed") {
      setSavedNoticeText("⚠️ Stayed on the current application; your changes are unchanged.");
      setTimeout(() => setSavedNoticeText(null), 5000);
    }
  }

  // Clear student
  const handleClearStudent = useCallback(() => {
    editorEpochRef.current++;
    switchGateRef.current.invalidate();
    reset();
    clearGlobalStudent();
    setLastLoadedStudentId(null);
    setCurrentSnapshot(null);
    setAvailablePrograms([]);
    setSelectedProgramId("");
    setActiveDraftId(null);
    setActiveDraftStudentName(null);
    setManualStarted(false);
    setSavedNoticeText("✓ Cleared student profile.");
    setTimeout(() => setSavedNoticeText(null), 3000);
  }, [reset, clearGlobalStudent, setLastLoadedStudentId]);

  // ── Existing drafts for the selected student/application ──────────────────
  // The CRM-populated CV opens immediately; if saved CVs exist for this student (matched by
  // stable ids, never by name) a prompt offers to continue one instead.
  const [existingDrafts, setExistingDrafts] = useState<ResumeDraftRecord[]>([]);
  useEffect(() => {
    let cancelled = false;
    const studentId = selectedStudentId;
    if (!studentId || studentId.startsWith("sample-")) {
      queueMicrotask(() => !cancelled && setExistingDrafts([]));
      return;
    }
    const merge = (local: ResumeDraftRecord[], remote: ResumeDraftRecord[]) => {
      const byId = new Map<string, ResumeDraftRecord>();
      for (const d of [...remote, ...local]) {
        const prev = byId.get(d.id);
        if (!prev || new Date(d.savedAt) > new Date(prev.savedAt)) byId.set(d.id, d);
      }
      return [...byId.values()]
        .filter((d) => d.studentId === studentId)
        .sort((a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime());
    };
    const local = findLocalDraftsForStudent(studentId);
    queueMicrotask(() => !cancelled && setExistingDrafts(merge(local, [])));
    fetch(`/api/resume/drafts?studentId=${encodeURIComponent(studentId)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelled || !json?.success) return;
        setExistingDrafts(merge(local, json.drafts as ResumeDraftRecord[]));
      })
      .catch(() => {
        /* offline: local drafts only */
      });
    return () => {
      cancelled = true;
    };
  }, [selectedStudentId]);

  // ── Refresh from CRM ───────────────────────────────────────────────────────
  const dataRef = useRef(data);
  const selectedStudentIdRef = useRef(selectedStudentId);
  const refreshAbortRef = useRef<AbortController | null>(null);
  const [isRefreshingCrm, setIsRefreshingCrm] = useState(false);
  const [pendingRefresh, setPendingRefresh] = useState<{
    plan: RefreshPlan;
    latest: import("@/types").DocumentData;
  } | null>(null);

  const notify = useCallback((text: string, ms = 4000) => {
    setSavedNoticeText(text);
    setTimeout(() => setSavedNoticeText(null), ms);
  }, []);

  async function handleRefreshFromCrm() {
    const requestedId = selectedStudentId;
    if (!requestedId) return;
    refreshAbortRef.current?.abort();
    const controller = new AbortController();
    refreshAbortRef.current = controller;
    setIsRefreshingCrm(true);
    try {
      const res = await fetch(`/api/student/${encodeURIComponent(requestedId)}`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: controller.signal,
      });
      const json = await res.json();
      // Ignore the response if the counsellor switched student while it was in flight.
      if (selectedStudentIdRef.current !== requestedId) return;
      if (!res.ok || !json.success) {
        notify(`⚠️ Could not refresh from CRM: ${json.error?.message ?? `HTTP ${res.status}`}. Your CV is unchanged — try again.`, 8000);
        return;
      }
      const snapshot = json.data as CrmSnapshot;
      const returnedId = (snapshot.student as { _id?: string } | undefined)?._id;
      if (returnedId && returnedId.toLowerCase() !== requestedId.toLowerCase()) {
        notify("⚠️ The CRM returned a different student. Nothing was changed.", 8000);
        return;
      }
      const normalized = mapCrmToNormalizedStudent(snapshot, {
        source: "senior-crm-api",
        activeProgramId: selectedProgramId || undefined,
      });
      const { student: latest } = mapNormalizedToResume(normalized);
      const plan = planCrmRefresh(dataRef.current, latest);
      if (plan.isUpToDate) {
        notify("✓ Already up to date with the CRM.");
      } else if (plan.conflicts.length > 0) {
        setPendingRefresh({ plan, latest });
      } else {
        loadStudent(applyCrmRefresh(dataRef.current, latest, plan));
        setCurrentSnapshot(snapshot);
        notify(`✓ CRM refreshed: ${plan.autoUpdates.length + plan.newEntries.length} update(s) applied.`);
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      notify("⚠️ Network error refreshing from CRM. Your CV is unchanged — try again.", 8000);
    } finally {
      if (refreshAbortRef.current === controller) setIsRefreshingCrm(false);
    }
  }

  function handleApplyRefresh(resolutions: Record<string, ConflictResolution>) {
    if (!pendingRefresh) return;
    // Re-plan against the current CV: edits made while the dialog was open are respected.
    const plan = planCrmRefresh(dataRef.current, pendingRefresh.latest);
    loadStudent(applyCrmRefresh(dataRef.current, pendingRefresh.latest, plan, resolutions));
    setPendingRefresh(null);
    notify("✓ CRM changes applied. Your edits were kept unless you chose the CRM value.");
  }

  // ── Autosave & unsaved-changes protection ──────────────────────────────────
  // Autosave runs only for a draft the counsellor already saved or restored, so merely opening a
  // student never creates drafts. It waits for server confirmation like a manual save.
  const lastSavedJsonRef = useRef<string | null>(null);
  const saveDraftRef = useRef<(opts?: { silent?: boolean }) => Promise<{ ok: boolean; error?: string }>>(async () => ({ ok: true }));
  // Keep the latest values reachable from async callbacks without re-subscribing effects.
  useEffect(() => {
    dataRef.current = data;
    selectedStudentIdRef.current = selectedStudentId;
    saveDraftRef.current = handleSaveDraft;
    if (markCleanRef.current) {
      // A fresh CV was just initialised: that state is the "saved" baseline for dirty checks.
      lastSavedJsonRef.current = JSON.stringify(data);
      markCleanRef.current = false;
    }
  });

  useEffect(() => {
    if (!activeDraftId) return;
    if (JSON.stringify(data) === lastSavedJsonRef.current) return;
    const timer = setTimeout(() => {
      void saveDraftRef.current({ silent: true });
    }, 3000);
    return () => clearTimeout(timer);
  }, [data, activeDraftId]);

  useEffect(() => {
    if (!activeDraftId) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (JSON.stringify(dataRef.current) !== lastSavedJsonRef.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [activeDraftId]);

  // Header save status: "saved" only while the current CV equals the last confirmed server save.
  const currentJson = useMemo(() => JSON.stringify(data), [data]);
  const saveStatus: "saving" | "saved" | "unsaved" | "unsaved-new" = isSavingDraft
    ? "saving"
    : activeDraftId === null
    ? "unsaved-new"
    : savedSnapshot === currentJson
    ? "saved"
    : "unsaved";

  // ── Draft Actions ──────────────────────────────────────────────────────────
  async function handleSaveDraft(opts?: { silent?: boolean }): Promise<{ ok: boolean; error?: string }> {
    const silent = opts?.silent === true;
    const epoch = editorEpochRef.current;
    const savedJson = JSON.stringify(dataRef.current);
    setIsSavingDraft(true);
    try {
      const studentName = data.personal?.fullName?.trim() || "Unnamed Student";

      // Reuse the active draft only if it belongs to the same CRM student + application.
      // Identity is by stable ids, never by name (two students can share a name).
      // A restored draft with no student selected keeps its own stored scope.
      const sameScope =
        activeDraftId !== null &&
        (selectedStudentId === null ||
          (activeDraftScope.studentId === selectedStudentId &&
            activeDraftScope.programId === (selectedProgramId || null)));
      const scopeStudentId = selectedStudentId ?? activeDraftScope.studentId;
      const scopeProgramId = selectedStudentId ? selectedProgramId || null : activeDraftScope.programId;

      const result = await saveResumeDraftVerified({
        id: sameScope ? activeDraftId ?? undefined : undefined,
        studentId: scopeStudentId ?? undefined,
        programId: scopeProgramId ?? undefined,
        studentName,
        targetUniversity: applicationTarget.universityName || undefined,
        intendedCourse: applicationTarget.intendedCourse || undefined,
        destinationCountry: applicationTarget.destinationCountry || undefined,
        origin: scopeStudentId ? "CRM" : "MANUAL",
        data: dataRef.current,
        applicationTarget,
      });

      setDraftCount(getAllResumeDrafts().length);
      // The save itself stands, but a late response must not rebind the editor if it was
      // switched to another application / student / draft while the request was in flight.
      if (epoch !== editorEpochRef.current) {
        return { ok: result.serverStatus === "saved", error: result.error };
      }
      setActiveDraftId(result.record.id);
      setActiveDraftStudentName(studentName);
      setActiveDraftScope({ studentId: scopeStudentId ?? null, programId: scopeProgramId ?? null });

      if (result.serverStatus === "saved") {
        lastSavedJsonRef.current = savedJson;
        const timeStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        setSavedSnapshot(savedJson);
        setLastSavedAt(timeStr);
        setSavedNoticeText(silent ? `✓ Autosaved at ${timeStr}` : `✓ Resume saved at ${timeStr}`);
        setTimeout(() => setSavedNoticeText(null), 3500);
        return { ok: true };
      } else {
        // Local copy exists but the server write was not confirmed — never claim "saved".
        setSavedNoticeText(`⚠️ Not saved to server (${result.error ?? "unknown error"}). Kept locally — click Save Draft to retry.`);
        setTimeout(() => setSavedNoticeText(null), 8000);
        return { ok: false, error: result.error ?? "unknown error" };
      }
    } catch (err) {
      console.error("[Resume Save Draft Error]:", err);
      setSavedNoticeText("⚠️ Failed to save resume draft.");
      setTimeout(() => setSavedNoticeText(null), 5000);
      return { ok: false, error: err instanceof Error ? err.message : "save failed" };
    } finally {
      setIsSavingDraft(false);
    }
  }

  function handleRestoreDraft(draft: ResumeDraftRecord) {
    editorEpochRef.current++;
    templatePrefRef.current = draft.data.meta?.template === "simple" ? "simple" : "europass";
    themePrefRef.current = resolveSimpleTheme(draft.data.meta?.theme).id;
    loadStudent(draft.data);
    if (draft.studentId && draft.studentId === selectedStudentId) {
      setSelectedProgramId(draft.programId ?? "");
    }
    lastSavedJsonRef.current = JSON.stringify(draft.data);
    setSavedSnapshot(JSON.stringify(draft.data));
    setLastSavedAt(null);
    if (draft.applicationTarget) {
      setApplicationTarget(draft.applicationTarget);
    }
    setActiveDraftId(draft.id);
    setActiveDraftStudentName(draft.studentName);
    setActiveDraftScope({ studentId: draft.studentId ?? null, programId: draft.programId ?? null });
    setSavedNoticeText(`✓ Restored draft for "${draft.studentName}".`);
    setTimeout(() => setSavedNoticeText(null), 3500);
  }

  function handleNewResume() {
    editorEpochRef.current++;
    templatePrefRef.current = "europass";
    themePrefRef.current = "classic";
    switchGateRef.current.invalidate();
    reset();
    clearGlobalStudent();
    lastLoadedStudentIdRef.current = null;
    setCurrentSnapshot(null);
    setAvailablePrograms([]);
    setSelectedProgramId("");
    setActiveDraftId(null);
    setActiveDraftStudentName(null);
    setManualStarted(false);
    setSavedNoticeText("✓ Started fresh blank resume.");
    setTimeout(() => setSavedNoticeText(null), 3000);
  }

  function handleImportApplied(importedData: import("@/types").DocumentData) {
    editorEpochRef.current++;
    loadStudent(importedData);
    setActiveDraftId(null);
    setActiveDraftStudentName(importedData.personal?.fullName?.trim() || null);
    setSavedNoticeText("✓ Imported resume successfully loaded into workspace.");
    setTimeout(() => setSavedNoticeText(null), 3500);
  }

  // ── PDF Generation ─────────────────────────────────────────────────────────
  const { status: pdfStatus, errorMessage: pdfErrorMessage, generate } = usePdfGenerator();
  const isGeneratingPdf = pdfStatus === "generating";

  async function handleGeneratePdf(opts?: { embedEditableData?: boolean }) {
    const result = await generate(prepareExportData(data, "pdf"), {
      country: applicationTarget.destinationCountry,
      year: new Date().getFullYear(),
      documentType: "Resume",
      embedEditableData: opts?.embedEditableData === true,
    });

    if (result?.success && result?.pdfBase64 && typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search);
      const docId = urlParams.get("docId") || urlParams.get("documentId");
      const outcome = await syncFinalizedPdf(docId, result.pdfBase64, result.filename);
      setSavedNoticeText(outcome.status === "finalized" ? outcome.message : `⚠ ${outcome.message}`);
      setTimeout(() => setSavedNoticeText(null), outcome.status === "finalized" ? 4000 : 8000);
    }
  }

  // CRM "Save to CRM" hand-off: when this page is embedded in the CRM (?docId=...), the CRM
  // (parent window) asks the editor to export the resume and upload it to /api/documents/{docId}/pdf
  // so the user never has to click Generate PDF first. Mirrors the handler in DocumentStudioDashboard.
  const crmPdfRequestRef = useRef<
    (
      documentId: string | undefined,
      returnPdf: boolean,
      reply: (status: "finalized" | "failed", message: string, extra?: { pdfBase64?: string; fileName?: string }) => void
    ) => Promise<void>
  >(async () => {});
  crmPdfRequestRef.current = async (documentId, returnPdf, reply) => {
    const urlParams = new URLSearchParams(window.location.search);
    const linkedDocId = urlParams.get("docId") || urlParams.get("documentId");
    if (!linkedDocId) {
      reply("failed", "This editor isn't linked to a CRM document. Close this tab and click Generate again.");
      return;
    }
    if (documentId && documentId !== linkedDocId) {
      reply("failed", "This editor belongs to a different document. Close this tab and click Generate again.");
      return;
    }
    if (isGeneratingPdf) {
      reply("failed", "An export is already in progress. Wait a moment and try again.");
      return;
    }
    const result = await generate(prepareExportData(data, "pdf"), {
      country: applicationTarget.destinationCountry,
      year: new Date().getFullYear(),
      documentType: "Resume",
      download: false,
    });
    if (!result?.success || !result.pdfBase64) {
      reply("failed", result?.errorMessage || "Couldn't create the PDF from the editor. Try Generate PDF, then Save to CRM.");
      return;
    }
    const outcome = await syncFinalizedPdf(linkedDocId, result.pdfBase64, result.filename);
    // returnPdf: the CRM's "Download PDF" button also wants the file itself back.
    reply(
      outcome.status === "finalized" ? "finalized" : "failed",
      outcome.message,
      returnPdf ? { pdfBase64: result.pdfBase64, fileName: result.filename } : undefined
    );
  };

  useEffect(() => {
    const allowed = new Set(
      (process.env.NEXT_PUBLIC_CRM_ORIGINS || "https://crm.digi-wire.com")
        .split(",")
        .map((o) => o.trim())
        .filter(Boolean)
    );
    const isLocalDev = (origin: string) =>
      process.env.NODE_ENV !== "production" && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);

    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent || window.parent === window) return;
      if (!allowed.has(event.origin) && !isLocalDev(event.origin)) return;
      const d = event.data as { type?: string; requestId?: unknown; documentId?: unknown; returnPdf?: unknown } | null;
      if (!d || d.type !== "CRM_REQUEST_PDF" || typeof d.requestId !== "string") return;
      const requestId = d.requestId;
      window.parent.postMessage({ type: "CRM_PDF_ACK", requestId }, event.origin);
      const reply = (status: "finalized" | "failed", message: string, extra?: { pdfBase64?: string; fileName?: string }) =>
        window.parent.postMessage({ type: "CRM_PDF_RESULT", requestId, status, message, ...extra }, event.origin);
      void crmPdfRequestRef.current(typeof d.documentId === "string" ? d.documentId : undefined, d.returnPdf === true, reply);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  async function handleDownloadDocx() {
    try {
      const prepared = prepareExportData(data, "docx");
      const name = prepared.personal?.fullName?.trim() || "";
      const res = await fetch("/api/export/docx", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: cvTemplate === "simple" ? "CV" : "Europass CV",
          studentName: name,
          studentId: selectedStudentId || undefined,
          documentType: "CV",
          cvData: prepared,
          sections: buildFlatSectionsFromCv(prepared).map((s) => ({ title: s.heading, content: s.content })),
        }),
      });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${(name || "Candidate").replace(/[^\p{L}\p{N}]+/gu, "_")}_CV.docx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify("✓ Word document downloaded.");
    } catch (err) {
      notify(`⚠️ Could not generate the Word document (${err instanceof Error ? err.message : "error"}).`, 8000);
    }
  }

  // ── Completeness Calculation ───────────────────────────────────────────────
  const { filledCount, totalCount } = useMemo(() => {
    const p = data.personal;
    const isPersonalFilled = Boolean(p?.fullName && (p.email || p.phone || p.nationality));
    const isAboutMeFilled = Boolean(data.aboutMe && data.aboutMe.trim().length > 0);
    const isEnglishFilled = Boolean(
      data.englishCertificate?.examName || data.englishCertificate?.score
    );
    const isDeclarationFilled = Boolean(
      data.declaration && data.declaration.trim().length > 0
    );
    const isPortfolioFilled = Boolean(
      data.personal?.portfolioUrl?.trim() || data.portfolioUrl?.trim()
    );

    let filled = 0;
    if (isPersonalFilled) filled++;
    if (isAboutMeFilled) filled++;
    if ((data.education ?? []).length > 0) filled++;
    if ((data.employment ?? []).length > 0) filled++;
    if ((data.internships ?? []).length > 0) filled++;
    if ((data.academicProjects ?? []).length > 0) filled++;
    if ((data.certifications ?? []).length > 0) filled++;
    if ((data.academicInterests ?? []).length > 0) filled++;
    if ((data.achievements ?? []).length > 0) filled++;
    if ((data.leadershipActivities ?? []).length > 0) filled++;
    if ((data.volunteering ?? []).length > 0) filled++;
    if ((data.languages ?? []).length > 0) filled++;
    if (isEnglishFilled) filled++;
    if ((data.skills ?? []).length > 0) filled++;
    if ((data.hobbies ?? []).length > 0) filled++;
    if ((data.recommendations ?? []).length > 0) filled++;
    if (isDeclarationFilled) filled++;
    if (isPortfolioFilled) filled++;

    return {
      filledCount: filled,
      totalCount: Object.keys(RESUME_SECTION_METADATA).length,
    };
  }, [data]);

  // Destination Summary string for header
  const destinationSummary = useMemo(() => {
    const parts = [
      applicationTarget.universityName,
      applicationTarget.intendedCourse,
      applicationTarget.destinationCountry,
    ].filter(Boolean);
    return parts.join(" · ");
  }, [applicationTarget]);

  const isStudentActive = Boolean(studentFullName || currentSnapshot || manualStarted);

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-slate-100">
      {/* ── Top Application Navigation (AppHeader) ── */}
      <AppHeader />



      {/* ── Resume Workspace Header (Sibling to SOP WorkspaceHeader) ── */}
      <ResumeWorkspaceHeader
        documentTitle="Europass Resume"
        studentName={studentFullName || "Student"}
        destinationSummary={destinationSummary}
        isStudentLoaded={isStudentActive}
        availablePrograms={availablePrograms}
        selectedProgramId={selectedProgramId}
        onProgramChange={handleProgramChange}
        onOpenStudentSelect={() => setStudentSelectOpen(true)}
        onClearStudent={handleClearStudent}
        onOpenImport={() => setImportModalOpen(true)}
        onOpenAddContent={() => setIsAddContentOpen(true)}
        onOpenRearrange={() => setIsRearrangeOpen(true)}
        onOpenSectionsDrawer={() => setIsSectionsDrawerOpen(true)}
        filledSectionsCount={filledCount}
        totalSectionsCount={totalCount}
        activeSectionsCount={filledCount}
        isSavingDraft={isSavingDraft}
        saveStatus={saveStatus}
        lastSavedAt={lastSavedAt}
        savedNoticeText={savedNoticeText}
        onSaveDraft={handleSaveDraft}
        onOpenDrafts={() => setDraftsModalOpen(true)}
        onRefreshFromCrm={
          selectedStudentId && !selectedStudentId.startsWith("sample-") ? handleRefreshFromCrm : undefined
        }
        isRefreshingCrm={isRefreshingCrm}
        draftCount={draftCount}
        onNewResume={handleNewResume}
        onOpenRawData={() => setStudentDetailsOpen(true)}
        onOpenDevTools={() => setDevToolsOpen(true)}
        onGeneratePdf={() => handleGeneratePdf()}
        onDownloadDocx={handleDownloadDocx}
        onGenerateEditablePdf={() => {
          const ok = window.confirm(
            "Editable PDF\n\nThis embeds the structured CV data (including contact details you have entered) inside the PDF file so it can be imported and edited later. Anyone who receives the file can extract that data.\n\nOnly use it for internal hand-offs. Use the normal Generate PDF for anything sent to third parties.\n\nContinue?"
          );
          if (ok) void handleGeneratePdf({ embedEditableData: true });
        }}
        isGeneratingPdf={isGeneratingPdf}
        pdfErrorMessage={pdfErrorMessage}
        viewMode={viewMode}
        onViewModeChange={(m) => setViewMode(m)}
        cvTemplate={cvTemplate}
        onCvTemplateChange={handleCvTemplateChange}
        cvTheme={cvTheme}
        onCvThemeChange={handleCvThemeChange}
        isContextOpen={isContextOpen}
        onToggleContext={() => setIsContextOpen((v) => !v)}
        isSidebarCollapsed={isSidebarCollapsed}
        onToggleSidebar={() => setIsSidebarCollapsed((v) => !v)}
        alignmentResult={alignmentResult}
        isStale={isAlignmentStale}
      />

      {existingDrafts.length > 0 && activeDraftId === null && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 px-4 py-2 text-xs bg-amber-50 border-b border-amber-200 text-amber-900"
        >
          <span>
            {existingDrafts.length === 1 ? "A saved CV exists" : `${existingDrafts.length} saved CVs exist`} for this student
            {existingDrafts[0].targetUniversity ? ` (latest: ${existingDrafts[0].targetUniversity}${existingDrafts[0].intendedCourse ? ` — ${existingDrafts[0].intendedCourse}` : ""})` : ""}.
          </span>
          <button
            type="button"
            className="font-semibold underline cursor-pointer"
            onClick={() => {
              handleRestoreDraft(existingDrafts[0]);
              setExistingDrafts([]);
            }}
          >
            Continue saved CV
          </button>
          <button type="button" className="font-semibold underline cursor-pointer" onClick={() => setExistingDrafts([])}>
            Start new from latest CRM
          </button>
          <button type="button" className="font-semibold underline cursor-pointer" onClick={() => setDraftsModalOpen(true)}>
            View versions
          </button>
        </div>
      )}

      {/* ── Main Multi-Panel Workspace ── */}
      <AcademicProfileProvider applicationTarget={applicationTarget}>
        <div className="flex flex-1 overflow-hidden relative">
          {/* ── Document-First Main Canvas Workspace ── */}
          {viewMode === "split" && (isStudentActive || filledCount > 0) ? (
            <ResumeThreePanelWorkspace
              data={data}
              guidance={guidance}
              selectedSectionId={selectedSectionId}
              onSelectSection={setSelectedSectionId}
              studentName={studentFullName}
              onOpenAddContent={() => setIsAddContentOpen(true)}
            />
          ) : (
          <ResumeDocumentWorkspace
            data={data}
            isStudentActive={isStudentActive}
            isEmpty={filledCount === 0}
            viewMode={viewMode}
            activeSectionId={selectedSectionId}
            onSelectSection={(secId) => {
              setSelectedSectionId(secId);
              setIsEditDrawerOpen(true);
            }}
            onOpenAddContent={() => setIsAddContentOpen(true)}
            onOpenStudentSelect={() => setStudentSelectOpen(true)}
            onOpenImport={() => setImportModalOpen(true)}
            onStartManual={() => {
              setManualStarted(true);
              setSelectedSectionId("personalDetails");
              setIsEditDrawerOpen(true);
            }}
          />
          )}

          {/* ── Contextual Edit Drawer (Slide-Over, reuses existing forms) ── */}
          <ResumeEditDrawer
            isOpen={isEditDrawerOpen && viewMode !== "split"}
            onClose={() => setIsEditDrawerOpen(false)}
            selectedSectionId={selectedSectionId}
            crmSnapshot={currentSnapshot}
            onRemoveSection={handleRemoveSection}
            onAddEntry={
              REPEATABLE_SECTION_IDS.includes(selectedSectionId)
                ? () => handleAddRepeatableEntry(selectedSectionId)
                : undefined
            }
          />

          {/* ── Sections Navigation Drawer (Slide-Over quick-jump list) ── */}
          <ResumeSectionsDrawer
            isOpen={isSectionsDrawerOpen}
            onClose={() => setIsSectionsDrawerOpen(false)}
            data={data}
            selectedSectionId={selectedSectionId}
            onSelectSection={(secId) => {
              setSelectedSectionId(secId);
              setIsEditDrawerOpen(true);
            }}
            onOpenAddContent={() => setIsAddContentOpen(true)}
          />

          {/* ── Add Content Modal ── */}
          <AddContentModal
            isOpen={isAddContentOpen}
            onClose={() => setIsAddContentOpen(false)}
            data={data}
            guidance={guidance}
            onSelectSection={(secId) => {
              setSelectedSectionId(secId);
              setIsEditDrawerOpen(true);
            }}
            onOpenImport={() => setImportModalOpen(true)}
          />

          {/* ── Rearrange Sections Modal ── */}
          <RearrangeSectionsModal
            isOpen={isRearrangeOpen}
            onClose={() => setIsRearrangeOpen(false)}
            data={data}
          />

          {/* ── Right: Profile & Target Context Drawer (Slide-Over, 0px in flow) ── */}
          <ResumeContextPanel
            isOpen={isContextOpen}
            onClose={() => setIsContextOpen(false)}
            data={data}
            target={applicationTarget}
            onTargetChange={setApplicationTarget}
            guidance={guidance}
            availablePrograms={availablePrograms}
            selectedProgramId={selectedProgramId}
            onProgramChange={handleProgramChange}
            onOpenStudentDetails={() => setStudentDetailsOpen(true)}
            onOpenStudentSelect={() => setStudentSelectOpen(true)}
            alignmentResult={alignmentResult}
            isStale={isAlignmentStale}
            staleReason={alignmentStaleReason}
            onConfirmIntentionalTransition={handleConfirmTransition}
            onResetResolution={resetResolution}
            isConfirmingTransition={isConfirmingTransition}
            availableCertifications={availableCertifications}
            availableProjects={availableProjects}
            availableSkills={availableSkills}
            availableInternships={availableInternships}
          />
        </div>
      </AcademicProfileProvider>


      {switchPrompt && (
        <div className="fixed inset-0 z-[60] bg-slate-900/50 flex items-center justify-center p-4" role="alertdialog" aria-modal="true" aria-label="Save failed before switching application">
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full p-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Couldn&apos;t save this application</h2>
            <p className="text-xs text-slate-600">
              The server did not confirm the save{switchPrompt.error ? ` (${switchPrompt.error})` : ""}. Your editor has not been changed.
            </p>
            <div className="flex flex-wrap gap-2 justify-end text-xs">
              <button type="button" onClick={() => resolveSwitchPrompt("stay")} className="px-3 py-1.5 rounded-lg border border-slate-200 cursor-pointer">Stay here</button>
              <button type="button" onClick={() => resolveSwitchPrompt("discard")} className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-700 cursor-pointer">Discard changes and switch</button>
              <button type="button" onClick={() => resolveSwitchPrompt("retry")} className="px-3 py-1.5 rounded-lg bg-slate-900 text-white cursor-pointer">Retry save</button>
            </div>
          </div>
        </div>
      )}

      <CrmRefreshDialog
        plan={pendingRefresh?.plan ?? null}
        onApply={handleApplyRefresh}
        onCancel={() => setPendingRefresh(null)}
      />

      {/* ── Modal: Select Student from CRM ── */}
      <StudentSelectModal
        isOpen={studentSelectOpen}
        onClose={() => setStudentSelectOpen(false)}
        onSelectStudent={(id) => {
          selectStudent(id);
          setStudentSelectOpen(false);
        }}
        selectedStudentId={selectedStudentId}
        onClearStudent={handleClearStudent}
      />

      {/* ── Modal: View Complete Raw Student Data ── */}
      <ResumeStudentDetailsModal
        snapshot={currentSnapshot}
        isOpen={studentDetailsOpen}
        onClose={() => setStudentDetailsOpen(false)}
      />

      {/* ── Modal: Developer Tools & Webhook Testing ── */}
      <ResumeDeveloperToolsModal
        isOpen={devToolsOpen}
        onClose={() => setDevToolsOpen(false)}
        onStudentLoaded={() => {
          setActiveDraftId(null);
          setActiveDraftStudentName(null);
        }}
      />

      {/* ── Modal: Saved Resume Drafts ── */}
      <ResumeDraftsModal
        isOpen={draftsModalOpen}
        onClose={() => setDraftsModalOpen(false)}
        onLoadDraft={handleRestoreDraft}
        onNewResume={handleNewResume}
        onDraftsChange={() => setDraftCount(getAllResumeDrafts().length)}
      />

      {/* ── Modal: Import Existing Resume (PDF / DOCX) ── */}
      <ResumeImportModal
        isOpen={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onImportApplied={handleImportApplied}
        onSaveCurrentDraft={handleSaveDraft}
        hasUnsavedChanges={filledCount > 0}
        crmSnapshot={currentSnapshot}
        applicationTarget={applicationTarget}
      />
    </div>
  );
}

/**
 * Top-level shell. RootLayout provides the persistent DocumentProvider.
 */
export function DocumentGeneratorShell() {
  return <GeneratorLayout />;
}
