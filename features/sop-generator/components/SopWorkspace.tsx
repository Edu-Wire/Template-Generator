"use client";

import { sopFilenameYear } from "../lib/academicStatement";
import { polishSopText } from "../lib/polishSopText";
import { toDisplayName } from "@/services/normalization/formatNames";
import { useState, useMemo, useCallback, useEffect } from "react";
import type {
  ReviewStatus,
  StudentDocumentContext,
  SopDraftRecord,
  DataSource,
  SopDocumentType,
} from "../types/sop-generator";
import type { NormalizedAppliedProgram } from "@/types/normalizedStudent";
import type { CrmSnapshot } from "@/types/crmSnapshot";
import { WorkspaceHeader } from "./WorkspaceHeader";
import { SectionSidebar } from "./SectionSidebar";
import { ContextPanel, type PanelTab } from "./ContextPanel";
import { DocumentPreview } from "./DocumentPreview";
import { SopDocumentLetter } from "./SopDocumentLetter";
import { StudentDetailsModal } from "./StudentDetailsModal";
import type { SopStudentLoadedPayload } from "./SopStudentLoader";
import { getApplication, getEmptyStudentDocumentContext } from "../lib/applicationService";
import { stripBoardNames } from "@/services/normalization/boardNames";
import { describeAlignmentUnknown, getSopExportBlockers } from "../lib/exportReadiness";
import { getDefaultTemplate, getTemplate } from "../lib/templateRegistry";
import { validateDocumentContext, hasErrors } from "../lib/validateDocumentContext";
import { interpolate, findMissingMarkers } from "../lib/interpolateTemplate";
import { useSopPdfGenerator } from "../hooks/useSopPdfGenerator";
import { buildSopFilename } from "../pdf/generateSopPdf";
import { AppHeader } from "@/components/common/AppHeader";
import { SopDraftsModal } from "./SopDraftsModal";
import { MasterDocumentModal } from "./MasterDocumentModal";
import { distributeParagraphsToSections } from "../lib/formatSopLetter";
import { getAllDrafts, saveDraft } from "../lib/sopDraftStorage";
import { findDraftForProgram, formatProgramLabel, resolveSelectedProgram } from "../lib/programSelection";
import { calculateDocumentWordCount } from "../lib/wordCount";
import { useGlobalStudent } from "@/lib/context/GlobalStudentContext";
import { useDocumentState } from "@/features/document-generator/hooks/useDocumentState";
import { mapCrmToNormalizedStudent, mapNormalizedToSop } from "@/services/normalization";
import { StudentDropdown } from "@/components/common/StudentDropdown";
import { StudentSelectModal } from "./StudentSelectModal";
import { SopImportModal } from "./SopImportModal";
import { buildImportedStudentContext } from "../lib/buildImportedStudentContext";
import { useAcademicAlignment } from "@/features/academic-alignment/hooks/useAcademicAlignment";
import { isSensitiveSection } from "@/services/academicAlignment/academicAlignmentEngine";
import { AcademicMismatchBanner } from "@/features/academic-alignment/components/AcademicMismatchBanner";
import { TransitionJustificationModal } from "./TransitionJustificationModal";
import type { NormalizedQualification } from "@/types/normalizedStudent";
import { CanvaFloatingToolbar } from "@/components/common/CanvaFloatingToolbar";
import { AdmissionsAiAssistant } from "@/components/common/AdmissionsAiAssistant";
import { syncFinalizedPdf } from "@/lib/export/syncFinalizedPdf";

/**
 * Parses markdown bold (**text**) into <strong> elements for rich embassy-grade rendering.
 */
function renderFormatted(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={i} style={{ fontWeight: 700, color: "#111827" }}>
          {part.slice(2, -2)}
        </strong>
      );
    }
    return part;
  });
}

export interface SopWorkspaceProps {
  initialDraft?: SopDraftRecord;
}

export function SopWorkspace({ initialDraft }: SopWorkspaceProps = {}) {
  // ── Document Type & Template ──────────────────────────────────────────────
  const [activeDocumentType, setActiveDocumentType] = useState<SopDocumentType>(() => {
    if (initialDraft?.documentType) return initialDraft.documentType;
    if (initialDraft?.templateId === "university-sop-standard") return "UNIVERSITY_SOP";
    if (typeof window !== "undefined") {
      const p = new URLSearchParams(window.location.search);
      const t = p.get("type")?.toUpperCase();
      const tmpl = p.get("template");
      if (t === "COVER_LETTER" || t === "VISA_COVER_LETTER" || tmpl?.includes("visa") || tmpl?.includes("cover-letter")) {
        return "VISA_COVER_LETTER";
      }
      if (t === "SOP" || t === "UNIVERSITY_SOP" || tmpl === "university-sop-standard" || tmpl === "university-sop") {
        return "UNIVERSITY_SOP";
      }
    }
    return "UNIVERSITY_SOP";
  });

  const application = useMemo(() => getApplication(), []);
  const template = useMemo(() => {
    if (initialDraft?.templateId && initialDraft.documentType === activeDocumentType) {
      try {
        return getTemplate(initialDraft.templateId);
      } catch {
        return getDefaultTemplate(activeDocumentType);
      }
    }
    return getDefaultTemplate(activeDocumentType);
  }, [activeDocumentType, initialDraft]);

  // Blank base context: the sample applicant must never seed a real student's document.
  const testCtx = useMemo(() => getEmptyStudentDocumentContext(), []);
  const sections = template.sections;
  const firstSectionId = sections.slice().sort((a, b) => a.order - b.order)[0]?.id ?? null;

  // ── Dynamic student context ───────────────────────────────────────────────
  const [ctx, setCtx] = useState<StudentDocumentContext>(() => initialDraft?.ctx ?? testCtx);
  const [currentSource, setCurrentSource] = useState<DataSource>(
    () => initialDraft?.currentSource ?? (initialDraft ? "live-crm" : "test-data")
  );
  const [loadedStudentName, setLoadedStudentName] = useState<string | undefined>(
    () => initialDraft?.loadedStudentName ?? initialDraft?.studentName
  );
  const [useSampleData, setUseSampleData] = useState<boolean>(
    () => Boolean(initialDraft) || false
  );

  const isStudentLoaded = currentSource !== "test-data";

  // Global student context & Resume Builder state
  const {
    selectedStudentData,
    selectedStudentId,
    selectStudent,
    loadSampleStudent,
    clearStudent: clearGlobalStudent,
    applicationTarget,
    setApplicationTarget,
  } = useGlobalStudent();
  const { data: resumeData } = useDocumentState();

  const [currentSnapshot, setCurrentSnapshot] = useState<CrmSnapshot | null>(null);
  const [availablePrograms, setAvailablePrograms] = useState<NormalizedAppliedProgram[]>([]);
  const [selectedProgramId, setSelectedProgramId] = useState<string>("");

  // ── Academic Alignment & Mismatch Engine Integration ─────────────────────
  const normalizedStudent = useMemo(
    () =>
      selectedStudentData
        ? mapCrmToNormalizedStudent(selectedStudentData, {
            source: currentSource === "live-crm" ? "senior-crm-api" : "cached-snapshot",
            activeProgramId: selectedProgramId,
          })
        : null,
    [selectedStudentData, currentSource, selectedProgramId]
  );

  const currentStudentName = (
    (selectedStudentData?.student?.personalDetails
      ? [selectedStudentData.student.personalDetails.firstName, selectedStudentData.student.personalDetails.lastName]
          .filter(Boolean)
          .join(" ")
      : "") ||
    loadedStudentName ||
    normalizedStudent?.personal?.fullName ||
    ctx.student.fullName ||
    ""
  ).trim().toLowerCase();

  const resumeStudentName = (resumeData.personal?.fullName || "").trim().toLowerCase();

  const isResumeForCurrentStudent = useMemo(() => {
    // In single-student manual mode without CRM selection and without loaded draft:
    if (!selectedStudentId && !loadedStudentName) {
      return true;
    }
    return Boolean(
      currentStudentName &&
      resumeStudentName &&
      (resumeStudentName === currentStudentName ||
        resumeStudentName.includes(currentStudentName) ||
        currentStudentName.includes(resumeStudentName))
    );
  }, [selectedStudentId, loadedStudentName, currentStudentName, resumeStudentName]);

  const fallbackQualifications: NormalizedQualification[] = useMemo(() => {
    if (normalizedStudent?.academics.qualifications && normalizedStudent.academics.qualifications.length > 0) {
      return normalizedStudent.academics.qualifications;
    }
    if (isResumeForCurrentStudent && resumeData.education && resumeData.education.length > 0) {
      return resumeData.education.map((edu, idx) => ({
        id: edu.id || `edu-${idx}`,
        qualification: edu.qualification || "Degree",
        fieldOfStudy: edu.fieldOfStudy || edu.qualification || "General",
        institution: edu.institution,
        completionYear: edu.endDate ? edu.endDate.slice(0, 4) : undefined,
      }));
    }
    if (ctx.academics.latestQualification) {
      return [
        {
          id: "qual-fallback",
          qualification: ctx.academics.latestQualification,
          fieldOfStudy: ctx.academics.subjects || ctx.academics.latestQualification,
          boardOrUniversity: ctx.academics.institution,
          completionYear: ctx.academics.completionYear || undefined,
        },
      ];
    }
    return [];
  }, [normalizedStudent, isResumeForCurrentStudent, resumeData.education, ctx.academics]);

  const hasActiveStudent = Boolean(
    selectedStudentId ||
    loadedStudentName ||
    (isResumeForCurrentStudent && resumeData.personal?.fullName?.trim()) ||
    currentSource !== "test-data"
  );

  const targetProgram: NormalizedAppliedProgram | null = useMemo(() => {
    if (normalizedStudent) {
      const resolved = resolveSelectedProgram(
        normalizedStudent.applications.all,
        selectedProgramId,
        normalizedStudent.applications.activeProgram
      );
      if (resolved?.course) return resolved;
    }
    if (applicationTarget.intendedCourse || applicationTarget.universityName) {
      return {
        id: selectedProgramId || "current-program",
        university: applicationTarget.universityName || ctx.destination.university || "Target University",
        course: applicationTarget.intendedCourse || ctx.destination.course || "Target Course",
        country: applicationTarget.destinationCountry || ctx.destination.country || "Target Country",
        degreeLevel: applicationTarget.degreeLevel || ctx.destination.degreeLevel || "Master's",
        courseCategory: applicationTarget.courseCategory || "Other",
      };
    }
    if (currentSource === "imported-sop" && ctx.destination.course) {
      return {
        id: selectedProgramId || "current-program",
        university: ctx.destination.university || "Target University",
        course: ctx.destination.course,
        country: ctx.destination.country || "Target Country",
        degreeLevel: ctx.destination.degreeLevel || "Master's",
        courseCategory: "Other",
      };
    }
    // When an active student is loaded without an explicit application target course,
    // do NOT fall back to dummy mock template destination ("Bachelor's Degree in Information Engineering").
    // Return null so academic alignment correctly evaluates to UNKNOWN (Needs Counsellor Review)
    // in exact parity with Resume Builder.
    if (hasActiveStudent) {
      return null;
    }
    if (ctx.destination.course) {
      return {
        id: selectedProgramId || "current-program",
        university: ctx.destination.university || "Target University",
        course: ctx.destination.course,
        country: ctx.destination.country || "Target Country",
        degreeLevel: ctx.destination.degreeLevel || "Master's",
        courseCategory: "Other",
      };
    }
    return null;
  }, [normalizedStudent, selectedProgramId, ctx.destination, applicationTarget, currentSource, hasActiveStudent]);

  const effectiveStudentId =
    selectedStudentId ||
    (loadedStudentName ? `student-${loadedStudentName.toLowerCase().replace(/\s+/g, "-")}` : null) ||
    (ctx.student.fullName ? `student-${ctx.student.fullName.toLowerCase().replace(/\s+/g, "-")}` : "student-default");
  const effectiveProgramId = selectedProgramId || targetProgram?.id || "current-program";

  // ── Sanitized Evidence from Resume Builder (Scoped to Active Student) ──────
  const availableCertifications = useMemo(() => {
    if (!isResumeForCurrentStudent) return [];
    return (resumeData.certifications ?? [])
      .filter((c): c is typeof c & { name: string } => Boolean(c.name && c.name.trim()))
      .map((c) => ({ id: c.id, name: c.name, issuer: c.provider }));
  }, [resumeData.certifications, isResumeForCurrentStudent]);

  const availableProjects = useMemo(() => {
    if (!isResumeForCurrentStudent) return [];
    return (resumeData.academicProjects ?? [])
      .filter((p): p is typeof p & { title: string } => Boolean(p.title && p.title.trim()))
      .map((p) => ({ id: p.id, title: p.title, description: p.description }));
  }, [resumeData.academicProjects, isResumeForCurrentStudent]);

  const availableSkills = useMemo(() => {
    if (!isResumeForCurrentStudent) return [];
    return (resumeData.skills ?? [])
      .filter((s): s is typeof s & { name: string } => Boolean(s.name && s.name.trim()))
      .map((s) => ({ id: s.id, name: s.name }));
  }, [resumeData.skills, isResumeForCurrentStudent]);

  const availableInternships = useMemo(() => {
    if (!isResumeForCurrentStudent) return [];
    return (resumeData.internships ?? [])
      .filter((i): i is typeof i & { role: string } => Boolean(i.role && i.role.trim()))
      .map((i) => ({
        id: i.id,
        role: i.role,
        organization: i.company,
        description: i.description,
      }));
  }, [resumeData.internships, isResumeForCurrentStudent]);

  const {
    result: alignmentResult,
    resolution: alignmentResolution,
    isStale,
    staleReason,
    loading: alignmentLoading,
    confirmIntentionalTransition,
    resetResolution,
  } = useAcademicAlignment({
    studentId: effectiveStudentId,
    programId: effectiveProgramId,
    targetProgram,
    qualifications: fallbackQualifications,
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

  // ── Overwrite-confirmation modal ──────────────────────────────────────────
  const [pendingPayload, setPendingPayload] = useState<SopStudentLoadedPayload | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  // ── UI state ──────────────────────────────────────────────────────────────
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(firstSectionId);
  const [canvasEditingSectionId, setCanvasEditingSectionId] = useState<string | null>(null);
  const [showStoryStructure, setShowStoryStructure] = useState(false);
  const [showAiAssistant, setShowAiAssistant] = useState(false);
  const [isFloatingAiLoading, setIsFloatingAiLoading] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [studentDetailsOpen, setStudentDetailsOpen] = useState(false);
  const [isStudentSelectOpen, setIsStudentSelectOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [isContextCollapsed, setIsContextCollapsed] = useState(false);
  const [contextPanelTab, setContextPanelTab] = useState<PanelTab>("section");

  const handleSelectSectionFromCanvas = useCallback((secId: string) => {
    setSelectedSectionId(secId);
    setContextPanelTab("section");
    setIsContextCollapsed(false);
  }, []);
  const [isJustifyModalOpen, setIsJustifyModalOpen] = useState(false);
  const [savedNoticeText, setSavedNoticeText] = useState<string | null>(
    initialDraft ? `Document ${initialDraft.id} loaded` : null
  );
  const [docApproved, setDocApproved] = useState(initialDraft?.docApproved ?? false);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(initialDraft?.id ?? null);
  const [draftsModalOpen, setDraftsModalOpen] = useState(false);
  const [masterDocumentOpen, setMasterDocumentOpen] = useState(false);
  const [draftCount, setDraftCount] = useState(0);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [regeneratingSectionId, setRegeneratingSectionId] = useState<string | null>(null);
  const [isGeneratingAllAi, setIsGeneratingAllAi] = useState(false);
  const [aiBannerNotice, setAiBannerNotice] = useState<{
    type: "info" | "success" | "error";
    message: string;
  } | null>(null);

  // Per-document-type isolated session storage
  const [sectionContentsByType, setSectionContentsByType] = useState<Record<SopDocumentType, Record<string, string>>>(() => {
    const visaTemplate = getDefaultTemplate("VISA_COVER_LETTER");
    const sopTemplate = getDefaultTemplate("UNIVERSITY_SOP");
    const visaBase = Object.fromEntries(visaTemplate.sections.map((s) => [s.id, s.content]));
    const sopBase = Object.fromEntries(sopTemplate.sections.map((s) => [s.id, s.content]));

    const isSopDraft = initialDraft
      ? initialDraft.documentType === "UNIVERSITY_SOP" || initialDraft.templateId === "university-sop-standard"
      : typeof window !== "undefined"
      ? !(
          new URLSearchParams(window.location.search).get("type")?.toUpperCase() === "COVER_LETTER" ||
          new URLSearchParams(window.location.search).get("template")?.includes("visa")
        )
      : true;
    return {
      VISA_COVER_LETTER: isSopDraft ? visaBase : { ...visaBase, ...(initialDraft?.sectionContents ?? {}) },
      UNIVERSITY_SOP: isSopDraft ? { ...sopBase, ...(initialDraft?.sectionContents ?? {}) } : sopBase,
    };
  });

  const [sectionStatusesByType, setSectionStatusesByType] = useState<Record<SopDocumentType, Record<string, ReviewStatus>>>(() => {
    const visaTemplate = getDefaultTemplate("VISA_COVER_LETTER");
    const sopTemplate = getDefaultTemplate("UNIVERSITY_SOP");
    const visaBase = Object.fromEntries(visaTemplate.sections.map((s) => [s.id, "NOT_REVIEWED" as ReviewStatus]));
    const sopBase = Object.fromEntries(sopTemplate.sections.map((s) => [s.id, "NOT_REVIEWED" as ReviewStatus]));

    const isSopDraft = initialDraft
      ? initialDraft.documentType === "UNIVERSITY_SOP" || initialDraft.templateId === "university-sop-standard"
      : typeof window !== "undefined"
      ? !(
          new URLSearchParams(window.location.search).get("type")?.toUpperCase() === "COVER_LETTER" ||
          new URLSearchParams(window.location.search).get("template")?.includes("visa")
        )
      : true;
    return {
      VISA_COVER_LETTER: isSopDraft ? visaBase : { ...visaBase, ...(initialDraft?.sectionStatuses ?? {}) },
      UNIVERSITY_SOP: isSopDraft ? { ...sopBase, ...(initialDraft?.sectionStatuses ?? {}) } : sopBase,
    };
  });

  const sectionContents = sectionContentsByType[activeDocumentType] ?? {};
  const sectionStatuses = sectionStatusesByType[activeDocumentType] ?? {};

  // Has counsellor made any edits in active document?
  const hasEdits = useMemo(() => {
    return sections.some(
      (s) =>
        sectionStatuses[s.id] !== "NOT_REVIEWED" ||
        sectionContents[s.id] !== s.content
    );
  }, [sections, sectionStatuses, sectionContents]);

  // ── Validation (reactive on ctx, activeDocumentType & academic alignment) ──
  const [validationRefreshKey, setValidationRefreshKey] = useState(0);
  const validation = useMemo(
    () =>
      validateDocumentContext(ctx, activeDocumentType, {
        isImported: currentSource === "imported-sop",
        alignmentResult,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ctx, activeDocumentType, currentSource, validationRefreshKey, alignmentResult]
  );

  const handleRefreshValidation = useCallback(() => {
    setValidationRefreshKey((prev) => prev + 1);
  }, []);

  // ── PDF Generator Hook ────────────────────────────────────────────────────
  const {
    status: pdfStatus,
    errorMessage: pdfError,
    downloadPdf,
  } = useSopPdfGenerator();
  const isGeneratingPdf = pdfStatus === "generating";

  // Check saved drafts on initial mount — fetches from MongoDB, falls back to localStorage
  useEffect(() => {
    fetch("/api/sop/drafts")
      .then((r) => r.json())
      .then((data) => {
        if (data.success && Array.isArray(data.drafts)) {
          setDraftCount(data.drafts.length);
        } else {
          // Fallback: read localStorage if API returns empty or fails
          const local = getAllDrafts();
          setDraftCount(local.length);
        }
      })
      .catch(() => {
        // Network failure: fall back to localStorage silently
        const local = getAllDrafts();
        setDraftCount(local.length);
      });
  }, []);

  // Derived state
  // A section the counsellor left empty (for example after applying a short AI letter) is not
  // part of the letter, so it does not need approval.
  const requiredSections = sections.filter(
    (s) => s.required && (sectionContents[s.id] ?? s.content).trim() !== ""
  );
  const approvedCount = requiredSections.filter(
    (s) => sectionStatuses[s.id] === "APPROVED"
  ).length;

  const documentHasErrors = hasErrors(validation);
  const isAlignmentBlocked =
    alignmentResult?.status === "ACADEMIC_MISMATCH" && !alignmentResult?.evidenceSufficient;
  const isAlignmentUnknown = alignmentResult?.status === "UNKNOWN";

  const canApproveDocument =
    approvedCount >= requiredSections.length &&
    !documentHasErrors &&
    !isAlignmentBlocked &&
    !isAlignmentUnknown;

  const totalWordCount = useMemo(
    () => calculateDocumentWordCount(sections, sectionContents, ctx),
    [sections, sectionContents, ctx]
  );

  // ── Apply loaded student payload ──────────────────────────────────────────
  const applyStudentPayload = useCallback(
    (payload: SopStudentLoadedPayload) => {
      setCtx(payload.ctx);
      setCurrentSource(payload.source);
      setLoadedStudentName(payload.studentName);
      setAvailablePrograms(payload.availablePrograms ?? []);
      setSelectedProgramId(payload.selectedProgramId ?? "");
      setUseSampleData(true);

      // Reset narrative sections to fresh template values for active document type
      setSectionContentsByType((prev) => {
        const nextActive = { ...prev[activeDocumentType] };
        sections.forEach((s) => {
          nextActive[s.id] = s.content;
        });
        return {
          ...prev,
          [activeDocumentType]: nextActive,
        };
      });

      // Reset section review statuses on new student load
      setSectionStatusesByType((prev) => ({
        ...prev,
        [activeDocumentType]: Object.fromEntries(
          sections.map((s) => [s.id, "NOT_REVIEWED" as ReviewStatus])
        ),
      }));
      setDocApproved(false);
    },
    [sections, activeDocumentType]
  );

  // ── Apply imported SOP payload ────────────────────────────────────────────
  const handleImportApplied = useCallback(
    (
      importedContents: Record<string, string>,
      approvedFacts?: Record<string, string>,
      importMeta?: { importId?: string; fileName?: string; studentName?: string }
    ) => {
      // 1. Determine student candidate name
      const candidateName =
        approvedFacts?.fullName?.trim() ||
        importMeta?.studentName?.trim() ||
        loadedStudentName?.trim() ||
        "Imported Student";

      // 2. Load section contents for activeDocumentType AND VISA_COVER_LETTER
      setSectionContentsByType((prev) => ({
        ...prev,
        [activeDocumentType]: {
          ...prev[activeDocumentType],
          ...importedContents,
        },
        VISA_COVER_LETTER: {
          ...prev.VISA_COVER_LETTER,
          ...importedContents,
        },
      }));

      // 3. Set all sections that have imported content or are required to NEEDS_REVIEW
      setSectionStatusesByType((prev) => {
        const nextStatuses = { ...prev[activeDocumentType] };
        for (const [secId, content] of Object.entries(importedContents)) {
          if (content && content.trim().length > 0) {
            nextStatuses[secId] = "NEEDS_REVIEW";
          }
        }
        return {
          ...prev,
          [activeDocumentType]: nextStatuses,
          VISA_COVER_LETTER: nextStatuses,
        };
      });

      // 4. Update ctx cleanly - purge mock data if we were on test-data
      setCtx((prev) => {
        const isCurrentlyLiveCrm = currentSource === "live-crm";
        return buildImportedStudentContext(
          approvedFacts || {},
          isCurrentlyLiveCrm ? prev : undefined,
          candidateName
        );
      });

      // 5. Update loaded student identity & data source
      setLoadedStudentName(candidateName);
      if (currentSource === "test-data") {
        setCurrentSource("imported-sop");
      }

      setUseSampleData(true);
      setDocApproved(false);
      setActiveDraftId(null);
      setSavedNoticeText("✓ Imported SOP loaded into workspace.");
      setTimeout(() => setSavedNoticeText(null), 3500);
    },
    [currentSource, loadedStudentName]
  );

  // ── React to Global Student Context Selection ─────────────────────────────
  useEffect(() => {
    if (selectedStudentData && selectedStudentId) {
      const crmSource = "senior-crm-api" as const;
      const normalized = mapCrmToNormalizedStudent(selectedStudentData, { source: crmSource });
      const sopCtx = mapNormalizedToSop(normalized);
      const dataSource: DataSource = "live-crm";
      const studentName = toDisplayName(normalized.personal.fullName) || "Student";
      const activeProgId =
        normalized.applications.activeProgramId ||
        normalized.applications.all[0]?.id ||
        "";

      // Overlay applicationTarget values from Resume Builder / Global State
      if (applicationTarget.universityName) {
        sopCtx.destination.university = applicationTarget.universityName;
      }
      if (applicationTarget.intendedCourse) {
        sopCtx.destination.course = applicationTarget.intendedCourse;
      }
      if (applicationTarget.destinationCountry) {
        sopCtx.destination.country = applicationTarget.destinationCountry;
      }
      if (applicationTarget.degreeLevel) {
        sopCtx.destination.degreeLevel = applicationTarget.degreeLevel;
      }

      // Only overlay manual user edits from Resume Builder if they belong to this SAME student
      const resumeName = resumeData.personal?.fullName?.trim().toLowerCase();
      const crmName = studentName.trim().toLowerCase();
      const isSameStudent = Boolean(
        crmName &&
        resumeName &&
        (resumeName === crmName || resumeName.includes(crmName) || crmName.includes(resumeName))
      );

      if (isSameStudent) {
        if (resumeData.personal?.email?.trim()) {
          sopCtx.student.email = resumeData.personal.email.trim();
        }
        if (resumeData.personal?.phone?.trim()) {
          sopCtx.student.phone = resumeData.personal.phone.trim();
        }
        if (resumeData.personal?.address?.trim()) {
          sopCtx.student.address = resumeData.personal.address.trim();
        }
        if (resumeData.personal?.passportNumber?.trim()) {
          sopCtx.student.passportNumber = resumeData.personal.passportNumber.trim();
        }
        if (resumeData.personal?.nationality?.trim()) {
          sopCtx.student.nationality = resumeData.personal.nationality.trim();
        }
        // CRM qualifications are matched to the program level (12th for Bachelor's, bachelor's
        // for Master's) in mapNormalizedToSop; the resume's top entry must not override that.
        if (
          normalized.academics.qualifications.length === 0 &&
          resumeData.education &&
          resumeData.education.length > 0
        ) {
          const topEdu = resumeData.education[0];
          if (topEdu.qualification?.trim()) {
            sopCtx.academics.latestQualification = topEdu.qualification.trim();
          }
          if (topEdu.institution?.trim()) {
            sopCtx.academics.institution = topEdu.institution.trim();
          }
          // For school entries the resume stores the BOARD in fieldOfStudy; a board is not a subject.
          if (stripBoardNames(topEdu.fieldOfStudy)) {
            sopCtx.academics.subjects = stripBoardNames(topEdu.fieldOfStudy);
          }
          if (topEdu.endDate?.trim()) {
            sopCtx.academics.completionYear = topEdu.endDate.trim().slice(0, 4);
          }
        }
      }

      queueMicrotask(() => {
        setCurrentSnapshot(selectedStudentData);

        const payload: SopStudentLoadedPayload = {
          ctx: sopCtx,
          studentId: selectedStudentId,
          studentName,
          source: dataSource,
          availablePrograms: normalized.applications.all,
          selectedProgramId: activeProgId,
        };

        const isSwitchingStudents = Boolean(
          loadedStudentName &&
          studentName &&
          loadedStudentName.trim().toLowerCase() !== studentName.trim().toLowerCase()
        );

        if (hasEdits && isSwitchingStudents) {
          setPendingPayload(payload);
          setShowConfirmModal(true);
        } else {
          applyStudentPayload(payload);
        }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStudentData, selectedStudentId]);

  // ── Sync manual Resume Builder inputs and Application Target when no CRM student is picked ─
  useEffect(() => {
    if (!selectedStudentId) {
      const hasPersonal = Boolean(resumeData.personal?.fullName?.trim());
      const hasTarget = Boolean(
        applicationTarget.universityName ||
        applicationTarget.intendedCourse ||
        applicationTarget.destinationCountry ||
        applicationTarget.degreeLevel
      );

      if (hasPersonal || hasTarget) {
        queueMicrotask(() => {
          setCtx((prev) => {
            const next = { ...prev };
            if (resumeData.personal?.fullName?.trim()) {
              next.student = {
                ...next.student,
                fullName: resumeData.personal.fullName.trim(),
                email: resumeData.personal.email || next.student.email,
                phone: resumeData.personal.phone || next.student.phone,
                address: resumeData.personal.address || next.student.address,
                nationality: resumeData.personal.nationality || next.student.nationality,
                passportNumber: resumeData.personal.passportNumber || next.student.passportNumber,
              };
            }
            if (resumeData.education && resumeData.education.length > 0) {
              const topEdu = resumeData.education[0];
              next.academics = {
                ...next.academics,
                latestQualification: topEdu.qualification || next.academics.latestQualification,
                institution: topEdu.institution || next.academics.institution,
                subjects: stripBoardNames(topEdu.fieldOfStudy) || next.academics.subjects,
                completionYear: topEdu.endDate ? topEdu.endDate.slice(0, 4) : next.academics.completionYear,
              };
            }
            // If switching from mock template data, do not keep mock destination for an active student
            const isMockDestination =
              prev.destination.course === "Bachelor's Degree in Information Engineering" &&
              prev.destination.university === "Politecnico di Torino";

            if (applicationTarget.universityName || isMockDestination) {
              next.destination = { ...next.destination, university: applicationTarget.universityName || "" };
            }
            if (applicationTarget.intendedCourse || isMockDestination) {
              next.destination = { ...next.destination, course: applicationTarget.intendedCourse || "" };
            }
            if (applicationTarget.destinationCountry || isMockDestination) {
              next.destination = { ...next.destination, country: applicationTarget.destinationCountry || "" };
            }
            if (applicationTarget.degreeLevel || isMockDestination) {
              next.destination = { ...next.destination, degreeLevel: applicationTarget.degreeLevel || "" };
            }
            return next;
          });

          if (resumeData.personal?.fullName?.trim()) {
            setLoadedStudentName(resumeData.personal.fullName.trim());
            setCurrentSource("live-crm");
          }
        });
      }
    }
  }, [selectedStudentId, resumeData, applicationTarget]);

  // ── Sync destination whenever applicationTarget is updated in the workspace ──
  useEffect(() => {
    if (
      applicationTarget.universityName ||
      applicationTarget.intendedCourse ||
      applicationTarget.destinationCountry ||
      applicationTarget.degreeLevel
    ) {
      queueMicrotask(() => {
        setCtx((prev) => {
          const isMockDestination =
            prev.destination.course === "Bachelor's Degree in Information Engineering" &&
            prev.destination.university === "Politecnico di Torino";

          return {
            ...prev,
            destination: {
              ...prev.destination,
              university: applicationTarget.universityName || (isMockDestination ? "" : prev.destination.university),
              course: applicationTarget.intendedCourse || (isMockDestination ? "" : prev.destination.course),
              country: applicationTarget.destinationCountry || (isMockDestination ? "" : prev.destination.country),
              degreeLevel: applicationTarget.degreeLevel || (isMockDestination ? "" : prev.destination.degreeLevel),
            },
          };
        });
      });
    }
  }, [applicationTarget]);

  function handleProgramChange(programId: string) {
    if (!currentSnapshot || programId === selectedProgramId) return;

    const previousProgram = availablePrograms.find((p) => p.id === selectedProgramId);
    const nextProgram = availablePrograms.find((p) => p.id === programId);
    const hadWork = hasEdits;

    setSelectedProgramId(programId);

    // Rebuilds destination (university, course, level) AND the education facts: the 12th
    // record for a Bachelor's program, the bachelor's record for a Master's program.
    const updatedNormalized = mapCrmToNormalizedStudent(currentSnapshot, {
      source: currentSource === "live-crm" ? "senior-crm-api" : "cached-snapshot",
      activeProgramId: programId,
    });
    const updatedCtx = mapNormalizedToSop(updatedNormalized);
    setCtx(updatedCtx);

    // Drafts are scoped per student + program: never keep writing into another program's draft.
    const studentKey = selectedStudentId || undefined;
    const existingDraft = findDraftForProgram(
      getAllDrafts(),
      studentKey,
      programId,
      activeDocumentType
    );

    if (existingDraft && !hadWork) {
      // Nothing to lose: open the SOP previously saved for this program.
      handleRestoreDraft(existingDraft);
      setSelectedProgramId(programId);
      return;
    }

    setActiveDraftId(null);
    setDocApproved(false);

    const nextLabel = nextProgram ? formatProgramLabel(nextProgram) : "the selected program";
    if (hadWork) {
      // Section text written earlier still describes the previous program.
      setAiBannerNotice({
        type: "info",
        message: existingDraft
          ? `Switched to ${nextLabel}. The text below was written for ${
              previousProgram ? formatProgramLabel(previousProgram) : "the previous program"
            }; a saved draft for this program exists in Drafts. Use Generate All to rewrite this text for the new program.`
          : `Switched to ${nextLabel}. The text below was written for ${
              previousProgram ? formatProgramLabel(previousProgram) : "the previous program"
            } — use Generate All to rewrite it for the new program. Saving will create a separate draft.`,
      });
    }
  }

  function handleClearStudent() {
    clearGlobalStudent();
    setCurrentSnapshot(null);
    setAvailablePrograms([]);
    setSelectedProgramId("");
    setCtx(testCtx);
    setCurrentSource("test-data");
    setLoadedStudentName(undefined);
    setUseSampleData(false);
    setActiveDraftId(null);
    const visaTemplate = getDefaultTemplate("VISA_COVER_LETTER");
    const sopTemplate = getDefaultTemplate("UNIVERSITY_SOP");
    setSectionContentsByType({
      VISA_COVER_LETTER: Object.fromEntries(visaTemplate.sections.map((s) => [s.id, s.content])),
      UNIVERSITY_SOP: Object.fromEntries(sopTemplate.sections.map((s) => [s.id, s.content])),
    });
    setSectionStatusesByType({
      VISA_COVER_LETTER: Object.fromEntries(visaTemplate.sections.map((s) => [s.id, "NOT_REVIEWED" as ReviewStatus])),
      UNIVERSITY_SOP: Object.fromEntries(sopTemplate.sections.map((s) => [s.id, "NOT_REVIEWED" as ReviewStatus])),
    });
    setDocApproved(false);
  }

  function handleConfirmOverwrite() {
    if (pendingPayload) {
      setActiveDraftId(null);
      setSectionContentsByType((prev) => ({
        ...prev,
        [activeDocumentType]: Object.fromEntries(sections.map((s) => [s.id, s.content])),
      }));
      applyStudentPayload(pendingPayload);
    }
    setPendingPayload(null);
    setShowConfirmModal(false);
  }

  function handleCancelOverwrite() {
    setPendingPayload(null);
    setShowConfirmModal(false);
  }

  // ── Section handlers ──────────────────────────────────────────────────────
  function handleContentChange(sectionId: string, newContent: string) {
    setSectionContentsByType((prev) => ({
      ...prev,
      [activeDocumentType]: {
        ...prev[activeDocumentType],
        [sectionId]: newContent,
      },
    }));
    // Auto-revert APPROVED → NEEDS_REVIEW on edit
    setSectionStatusesByType((prev) => {
      const current = prev[activeDocumentType];
      if (current[sectionId] === "APPROVED") {
        return {
          ...prev,
          [activeDocumentType]: {
            ...current,
            [sectionId]: "NEEDS_REVIEW",
          },
        };
      }
      return prev;
    });
  }

  function handleReset(sectionId: string) {
    const original = sections.find((s) => s.id === sectionId)?.content ?? "";
    setSectionContentsByType((prev) => ({
      ...prev,
      [activeDocumentType]: {
        ...prev[activeDocumentType],
        [sectionId]: original,
      },
    }));
    setSectionStatusesByType((prev) => ({
      ...prev,
      [activeDocumentType]: {
        ...prev[activeDocumentType],
        [sectionId]: "NOT_REVIEWED",
      },
    }));
  }

  function handleApproveSection(sectionId: string) {
    setSectionStatusesByType((prev) => ({
      ...prev,
      [activeDocumentType]: {
        ...prev[activeDocumentType],
        [sectionId]: "APPROVED",
      },
    }));
  }

  function handleUndoApprove(sectionId: string) {
    setSectionStatusesByType((prev) => ({
      ...prev,
      [activeDocumentType]: {
        ...prev[activeDocumentType],
        [sectionId]: "NEEDS_REVIEW",
      },
    }));
    setDocApproved(false);
  }

  function handleToggleSectionStatus(sectionId: string) {
    setSectionStatusesByType((prev) => {
      const current = prev[activeDocumentType][sectionId] ?? "NOT_REVIEWED";
      const next = current === "APPROVED" ? "NEEDS_REVIEW" : "APPROVED";
      return {
        ...prev,
        [activeDocumentType]: {
          ...prev[activeDocumentType],
          [sectionId]: next,
        },
      };
    });
    if (sectionStatuses[sectionId] === "APPROVED") {
      setDocApproved(false);
    }
  }

  function handleApproveAll() {
    setSectionStatusesByType((prev) => ({
      ...prev,
      [activeDocumentType]: Object.fromEntries(
        sections.map((s) => [s.id, "APPROVED" as ReviewStatus])
      ),
    }));
    if (!documentHasErrors && !isAlignmentBlocked && !isAlignmentUnknown) {
      setDocApproved(true);
      setSavedNoticeText("✓ All sections & document approved");
      setTimeout(() => setSavedNoticeText(null), 3500);
    } else {
      setDocApproved(false);
      if (isAlignmentBlocked || isAlignmentUnknown) {
        setAiBannerNotice({
          type: "error",
          message:
            alignmentResult?.blockingReason ||
            "Document approval is blocked due to unresolved academic mismatch. Counsellor confirmation required.",
        });
      }
    }
  }

  /**
   * Puts a University SOP written by the master prompt into the SOP sections, so the workspace
   * preview and the PDF and Word downloads show it. Paragraphs fill the sections in order; the
   * sections left over stay empty and are left out of the letter.
   */
  function handleApplyMasterDocument(paragraphs: string[]) {
    if (paragraphs.length === 0) return;

    // Never silently replace work: if the SOP has edits, keep a separate backup draft first, and
    // detach from the draft being edited so the next Save cannot overwrite it either.
    const hasSopEdits = getDefaultTemplate("UNIVERSITY_SOP").sections.some(
      (s) =>
        (sectionContentsByType.UNIVERSITY_SOP?.[s.id] ?? s.content) !== s.content ||
        (sectionStatusesByType.UNIVERSITY_SOP?.[s.id] ?? "NOT_REVIEWED") !== "NOT_REVIEWED"
    );
    if (hasSopEdits) {
      const backup = {
        studentId: selectedStudentId || undefined,
        programId: selectedProgramId || undefined,
        studentName: `${loadedStudentName || application.studentName} (backup before AI letter)`,
        course: ctx.destination.course || "General Course",
        university: ctx.destination.university || "Target University",
        templateId: getDefaultTemplate("UNIVERSITY_SOP").id,
        documentType: "UNIVERSITY_SOP" as const,
        sectionContents: sectionContentsByType.UNIVERSITY_SOP ?? {},
        sectionStatuses: sectionStatusesByType.UNIVERSITY_SOP ?? {},
        docApproved,
        ctx,
        currentSource,
        loadedStudentName,
      };
      try {
        saveDraft(backup);
      } catch {
        // Local backup failed (storage full or blocked): do not replace the work.
        setAiBannerNotice({
          type: "error",
          message: "Could not back up your current SOP, so the AI letter was not applied. Save a draft first.",
        });
        return;
      }
      fetch("/api/sop/drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(backup),
      }).catch(() => undefined);
      setActiveDraftId(null);
    }

    const sopSections = [...getDefaultTemplate("UNIVERSITY_SOP").sections].sort(
      (a, b) => a.order - b.order
    );
    const mapped = distributeParagraphsToSections(
      paragraphs,
      sopSections.map((s) => s.id)
    );

    setActiveDocumentType("UNIVERSITY_SOP");
    setCanvasEditingSectionId(null);
    setSectionContentsByType((prev) => ({
      ...prev,
      UNIVERSITY_SOP: { ...prev.UNIVERSITY_SOP, ...mapped },
    }));
    setSectionStatusesByType((prev) => ({
      ...prev,
      UNIVERSITY_SOP: {
        ...prev.UNIVERSITY_SOP,
        ...Object.fromEntries(
          sopSections.map((s) => [s.id, (mapped[s.id] ? "NEEDS_REVIEW" : "NOT_REVIEWED") as ReviewStatus])
        ),
      },
    }));
    setDocApproved(false);
    setSelectedSectionId(sopSections[0]?.id ?? null);
    setAiBannerNotice({
      type: "success",
      message: "AI letter applied. Review each section before approving.",
    });
    setSavedNoticeText("✓ AI letter applied to the SOP");
    setTimeout(() => setSavedNoticeText(null), 3500);
  }

  async function handleRegenerateSection(
    sectionId: string,
    mode: "generate" | "rewrite-natural" = "generate"
  ) {
    const targetSection = sections.find((s) => s.id === sectionId);
    if (!targetSection) return;

    // Guard academically sensitive sections against mismatch or unknown
    const isSensitive = isSensitiveSection(sectionId, activeDocumentType);
    if (isSensitive && !alignmentResult.generationAllowed) {
      const msg =
        alignmentResult.blockingReason ||
        "AI narrative generation for this section is blocked due to unresolved academic mismatch. Counsellor confirmation required.";
      setAiBannerNotice({
        type: "error",
        message: msg,
      });
      throw new Error(msg);
    }

    setRegeneratingSectionId(sectionId);

    try {
      const res = await fetch("/api/sop/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId: effectiveStudentId || undefined,
          programId: effectiveProgramId || undefined,
          sectionId,
          sectionTitle: targetSection.title,
          context: ctx,
          currentContent: sectionContents[sectionId] ?? targetSection.content,
          mode,
          documentType: activeDocumentType,
        }),
      });

      const data = await res.json();

      if (res.ok && data.success && data.text) {
        setSectionContentsByType((prev) => ({
          ...prev,
          [activeDocumentType]: {
            ...prev[activeDocumentType],
            [sectionId]: data.text,
          },
        }));
        setSectionStatusesByType((prev) => ({
          ...prev,
          [activeDocumentType]: {
            ...prev[activeDocumentType],
            [sectionId]: "NEEDS_REVIEW",
          },
        }));
        setDocApproved(false);
        setSavedNoticeText(`✓ Generated AI narrative for ${targetSection.title}`);
        setTimeout(() => setSavedNoticeText(null), 3500);
      } else {
        throw new Error(data?.error?.message || "Failed to generate AI response.");
      }
    } catch (err: unknown) {
      console.error("[SOP AI Regenerate Error]:", err);
      throw err;
    } finally {
      setRegeneratingSectionId(null);
    }
  }

  async function handleRunTargetedAi(instruction: string, _actionKey?: string) {
    const targetSectionId =
      effectiveSelectedId ||
      sections.find((s) => s.regeneratable)?.id ||
      sections[0]?.id;
    if (!targetSectionId) return;

    const targetSection = sections.find((s) => s.id === targetSectionId);
    if (!targetSection) return;

    const isSensitive = isSensitiveSection(targetSectionId, activeDocumentType);
    if (isSensitive && !alignmentResult.generationAllowed) {
      const msg =
        alignmentResult.blockingReason ||
        "AI narrative generation for this section is blocked due to unresolved academic mismatch. Counsellor confirmation required.";
      setAiBannerNotice({ type: "error", message: msg });
      return;
    }

    setIsFloatingAiLoading(true);
    setRegeneratingSectionId(targetSectionId);

    try {
      const res = await fetch("/api/sop/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId: effectiveStudentId || undefined,
          programId: effectiveProgramId || undefined,
          sectionId: targetSectionId,
          sectionTitle: targetSection.title,
          context: ctx,
          currentContent: sectionContents[targetSectionId] ?? targetSection.content,
          mode: "generate",
          documentType: activeDocumentType,
          instruction,
        }),
      });

      const data = await res.json();
      if (res.ok && data.success && data.text) {
        setSectionContentsByType((prev) => ({
          ...prev,
          [activeDocumentType]: {
            ...prev[activeDocumentType],
            [targetSectionId]: data.text,
          },
        }));
        setSectionStatusesByType((prev) => ({
          ...prev,
          [activeDocumentType]: {
            ...prev[activeDocumentType],
            [targetSectionId]: "NEEDS_REVIEW",
          },
        }));
        setDocApproved(false);
        setSavedNoticeText(`✓ Refined ${targetSection.title}`);
        setTimeout(() => setSavedNoticeText(null), 3500);
      } else {
        throw new Error(data?.error?.message || "Failed to generate AI response.");
      }
    } catch (err: unknown) {
      console.error("[Targeted AI Error]:", err);
      setAiBannerNotice({
        type: "error",
        message: err instanceof Error ? err.message : "AI refinement failed.",
      });
    } finally {
      setIsFloatingAiLoading(false);
      setRegeneratingSectionId(null);
    }
  }

  async function handleGenerateAllAi() {
    // A University SOP is written as one connected letter by the master prompt (with the word
    // limit and the counsellor details), not section by section from the fixed template.
    if (activeDocumentType === "UNIVERSITY_SOP") {
      setMasterDocumentOpen(true);
      return;
    }
    const aiSections = sections.filter((s) => s.regeneratable);
    if (aiSections.length === 0 || isGeneratingAllAi) return;

    const sensitiveSections = aiSections.filter((s) =>
      isSensitiveSection(s.id, activeDocumentType)
    );

    // If all AI sections are sensitive and generation is blocked, halt immediately
    if (!alignmentResult.generationAllowed && sensitiveSections.length === aiSections.length) {
      setAiBannerNotice({
        type: "error",
        message:
          alignmentResult.blockingReason ||
          "AI generation blocked: all AI sections are academically sensitive and require transition confirmation.",
      });
      return;
    }

    setIsGeneratingAllAi(true);
    const courseTitle = ctx.destination.course || "the target course";
    setAiBannerNotice({
      type: "info",
      message: `Generating tailored narratives for "${courseTitle}"...`,
    });

    try {
      let completedCount = 0;
      let skippedCount = 0;
      for (const sec of aiSections) {
        if (!alignmentResult.generationAllowed && isSensitiveSection(sec.id, activeDocumentType)) {
          skippedCount++;
          continue;
        }

        setAiBannerNotice({
          type: "info",
          message: `Generating ${sec.title} (${completedCount + 1}/${aiSections.length - skippedCount}) for "${courseTitle}"...`,
        });

        const res = await fetch("/api/sop/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            studentId: effectiveStudentId || undefined,
            programId: effectiveProgramId || undefined,
            sectionId: sec.id,
            sectionTitle: sec.title,
            context: ctx,
            currentContent: sectionContents[sec.id] ?? sec.content,
            documentType: activeDocumentType,
          }),
        });

        const data = await res.json();
        if (res.ok && data.success && data.text) {
          setSectionContentsByType((prev) => ({
            ...prev,
            [activeDocumentType]: {
              ...prev[activeDocumentType],
              [sec.id]: data.text,
            },
          }));
          setSectionStatusesByType((prev) => ({
            ...prev,
            [activeDocumentType]: {
              ...prev[activeDocumentType],
              [sec.id]: "NEEDS_REVIEW" as ReviewStatus,
            },
          }));
          completedCount++;
        } else {
          throw new Error(data?.error?.message || `Failed to generate ${sec.title}`);
        }

        await new Promise((resolve) => setTimeout(resolve, 300));
      }

      setDocApproved(false);
      if (skippedCount > 0) {
        setAiBannerNotice({
          type: "info",
          message: `Generated ${completedCount} sections. Skipped ${skippedCount} academically sensitive section(s) due to unresolved academic mismatch.`,
        });
      } else {
        setAiBannerNotice({
          type: "success",
          message: `Successfully generated ${completedCount} narrative sections for ${courseTitle}.`,
        });
      }
      setTimeout(() => setAiBannerNotice(null), 5000);
    } catch (err: unknown) {
      console.error("[Generate All AI Error]:", err);
      setAiBannerNotice({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to generate AI sections.",
      });
      setTimeout(() => setAiBannerNotice(null), 6000);
    } finally {
      setIsGeneratingAllAi(false);
    }
  }

  async function handleSaveDraft() {
    setIsSavingDraft(true);
    try {
      const displayName = loadedStudentName || application.studentName;
      const targetCourse = ctx.destination.course || "General Course";
      const targetUni = ctx.destination.university || "Target University";

      const payload = {
        id: activeDraftId || undefined,
        studentId: selectedStudentId || undefined,
        programId: selectedProgramId || undefined,
        studentName: displayName,
        course: targetCourse,
        university: targetUni,
        templateId: template.id,
        documentType: activeDocumentType,
        sectionContents,
        sectionStatuses,
        docApproved,
        ctx,
        currentSource,
        loadedStudentName,
      };

      // Primary: persist to MongoDB via API
      const res = await fetch("/api/sop/drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.error || "Server returned an error");
      }

      // Offline backup: also mirror to localStorage
      try {
        saveDraft({ ...payload, id: data.draftId });
      } catch {
        // localStorage write failure is non-fatal
      }

      setActiveDraftId(data.draftId);

      // Refresh draft count from MongoDB
      fetch("/api/sop/drafts")
        .then((r) => r.json())
        .then((d) => { if (d.success) setDraftCount(d.drafts.length); })
        .catch(() => setDraftCount(getAllDrafts().length));

      const timeStr = new Date(data.savedAt || Date.now()).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
      setSavedNoticeText(`Saved at ${timeStr}`);
      setTimeout(() => setSavedNoticeText(null), 3500);
    } catch (err) {
      console.error("[SOP Save Draft Error]:", err);
      setSavedNoticeText("Failed to save draft");
      setTimeout(() => setSavedNoticeText(null), 4000);
    } finally {
      setIsSavingDraft(false);
    }
  }

  function handleRestoreDraft(draft: SopDraftRecord) {
    const docType: SopDocumentType = draft.documentType || (draft.templateId === "university-sop-standard" ? "UNIVERSITY_SOP" : "VISA_COVER_LETTER");
    setActiveDocumentType(docType);
    setCtx(draft.ctx);
    setCurrentSource(draft.currentSource || "test-data");
    setLoadedStudentName(draft.loadedStudentName || draft.studentName);
    setSectionContentsByType((prev) => ({
      ...prev,
      [docType]: draft.sectionContents,
    }));
    setSectionStatusesByType((prev) => ({
      ...prev,
      [docType]: draft.sectionStatuses,
    }));
    setDocApproved(draft.docApproved);
    setActiveDraftId(draft.id);
    if (draft.programId) setSelectedProgramId(draft.programId);
    setUseSampleData(true);
    setSavedNoticeText(`Restored draft for ${draft.studentName}`);
    setTimeout(() => setSavedNoticeText(null), 3500);
  }

  function handleApproveDocument() {
    if (!canApproveDocument) {
      if (isAlignmentBlocked || isAlignmentUnknown) {
        setAiBannerNotice({
          type: "error",
          message:
            alignmentResult?.blockingReason ||
            "Document approval is blocked due to unresolved academic mismatch. Counsellor confirmation required.",
        });
      }
      return;
    }
    setDocApproved(true);
  }

  // Every placeholder still unresolved in the rendered letter (including text edited on the
  // canvas, which keeps its [MISSING: …] markers) blocks a silent export.
  const criticalMissingFields = useMemo(() => {
    const seen = new Set<string>();
    const list: { label: string; field: string; fallbackText: string }[] = [];
    for (const section of sections) {
      const rendered = interpolate(sectionContents[section.id] ?? section.content, ctx, { dropOptional: true });
      for (const field of findMissingMarkers(rendered)) {
        if (seen.has(field)) continue;
        seen.add(field);
        const leaf = field.split(".").pop() || field;
        list.push({
          label: `${section.title}: ${leaf.replace(/([A-Z])/g, " $1").toLowerCase().trim()}`,
          field,
          fallbackText: `[MISSING: ${field}]`,
        });
      }
    }
    return list;
  }, [sections, sectionContents, ctx]);

  const [showFallbackNoticeModal, setShowFallbackNoticeModal] = useState(false);
  const [showExportBlockedModal, setShowExportBlockedModal] = useState(false);
  const [pendingExport, setPendingExport] = useState<(() => Promise<void>) | null>(null);

  // A University SOP cannot be exported while anything critical is unresolved: blocking
  // validation errors, an unresolved academic mismatch, missing essential facts, or text that
  // carries placeholders, a wrong university city or a cut off paragraph.
  const sopExportBlockers = useMemo(
    () =>
      activeDocumentType === "UNIVERSITY_SOP"
        ? getSopExportBlockers({
            ctx,
            sections,
            sectionContents,
            validation,
            isAlignmentBlocked,
            isAlignmentUnknown,
            requireAiLetter: true,
            alignmentDetail: isAlignmentUnknown
              ? describeAlignmentUnknown(alignmentResult, fallbackQualifications, targetProgram?.course || ctx.destination.course)
              : undefined,
          })
        : [],
    [activeDocumentType, validation, isAlignmentBlocked, isAlignmentUnknown, alignmentResult, fallbackQualifications, targetProgram, sections, sectionContents, ctx]
  );

  /** Runs an export, or first shows what blocks it. A University SOP is never exported with critical problems. */
  function guardExport(run: () => Promise<void>) {
    if (sopExportBlockers.length > 0) {
      setShowExportBlockedModal(true);
      return;
    }
    if (criticalMissingFields.length > 0) {
      setPendingExport(() => run);
      setShowFallbackNoticeModal(true);
      return;
    }
    void run();
  }

  /** Sections exactly as the letter shows them: placeholders filled, optional clauses dropped. */
  function buildExportSections() {
    const isSop = activeDocumentType === "UNIVERSITY_SOP";
    return sections
      .slice()
      .sort((a, b) => a.order - b.order)
      .map((s) => {
        const rendered = interpolate(sectionContents[s.id] ?? s.content, ctx, { dropOptional: true });
        return { title: s.title, content: isSop ? polishSopText(rendered) : rendered };
      })
      .filter((s) => !isSop || s.content.trim() !== "");
  }

  /** Marks the exported PDF as final in the CRM when this workspace is linked to a document. */
  async function finalizeExportedPdf(pdfBase64: string, filename: string) {
    let targetDocId = activeDraftId;
    if (!targetDocId && typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search);
      targetDocId = urlParams.get("docId") || urlParams.get("documentId");
      if (!targetDocId) {
        const match = window.location.pathname.match(/\/sop-generator\/(DOC-[a-zA-Z0-9_-]+)/);
        if (match) targetDocId = match[1];
      }
    }
    const outcome = await syncFinalizedPdf(targetDocId, pdfBase64, filename);
    if (outcome.status === "finalized") {
      setSavedNoticeText(`✓ PDF finalized — you can now Save To CRM (${totalWordCount} words)`);
      setTimeout(() => setSavedNoticeText(null), 4000);
    } else {
      setSavedNoticeText(`⚠ ${outcome.message}`);
      setTimeout(() => setSavedNoticeText(null), 8000);
    }
  }

  /**
   * University SOP PDF: built on the server as a real text PDF in the approved layout, so the
   * text is selectable and searchable, lines are never clipped and long text flows onto new pages.
   */
  async function executeDownloadSopTextPdf() {
    try {
      const displayName = loadedStudentName || application.studentName;
      const res = await fetch("/api/export/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: template.name,
          studentName: displayName,
          studentId: selectedStudentId || undefined,
          documentType: activeDocumentType,
          sections: buildExportSections(),
          maxPages: 3,
        }),
      });
      if (!res.ok) throw new Error("Failed to generate the PDF");
      const blob = await res.blob();
      const filename = buildSopFilename({
        studentName: displayName,
        country: ctx.destination.country,
        documentType: template.pdfDocumentType || "University_Statement_of_Purpose",
        year: sopFilenameYear(ctx),
      });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);

      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
      await finalizeExportedPdf(dataUrl, filename);
    } catch (err: unknown) {
      setAiBannerNotice({ type: "error", message: err instanceof Error ? err.message : "PDF export failed" });
    }
  }

  async function executeDownloadPdf() {
    if (activeDocumentType === "UNIVERSITY_SOP") {
      await executeDownloadSopTextPdf();
      return;
    }
    const target =
      document.getElementById("sop-preview-letter-page") ||
      document.getElementById("sop-workspace-letter-page") ||
      document.getElementById("sop-printable-letter");
    if (!target) return;

    const displayName = loadedStudentName || application.studentName;

    const result = await downloadPdf(target, {
      studentName: displayName,
      country: ctx.destination.country,
      documentType: template.pdfDocumentType || "Visa_Cover_Letter",
      year: sopFilenameYear(ctx),
    });

    if (result.success && result.pdfBase64) {
      await finalizeExportedPdf(result.pdfBase64, result.filename ?? "");
    }
  }

  // Wired straight to onClick handlers: takes no arguments so a click event can never
  // be mistaken for a "skip validation" flag.
  function handleDownloadPdf() {
    guardExport(executeDownloadPdf);
  }

  function handleDownloadDocx() {
    guardExport(executeDownloadDocx);
  }

  function handleDownloadVectorPdf() {
    guardExport(executeDownloadVectorPdf);
  }

  async function executeDownloadDocx() {
    const sectionsPayload = buildExportSections();

    try {
      const res = await fetch("/api/export/docx", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: template.name,
          studentName: displayStudentName,
          studentId: selectedStudentId || undefined,
          documentType: activeDocumentType,
          sections: sectionsPayload,
        }),
      });

      if (!res.ok) throw new Error("Failed to generate DOCX");
      const blob = await res.blob();
      const safeName = displayStudentName.replace(/[^a-zA-Z0-9_-]/g, "_");
      const filename = `${safeName}_${activeDocumentType}.docx`;
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "DOCX export failed";
      setAiBannerNotice({ type: "error", message: msg });
    }
  }

  async function executeDownloadVectorPdf() {
    const sectionsPayload = buildExportSections();

    try {
      const res = await fetch("/api/export/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: template.name,
          studentName: displayStudentName,
          studentId: selectedStudentId || undefined,
          documentType: activeDocumentType,
          sections: sectionsPayload,
          maxPages: activeDocumentType === "VISA_COVER_LETTER" ? 1 : 2,
        }),
      });

      if (!res.ok) throw new Error("Failed to generate Vector PDF");
      const blob = await res.blob();
      const safeName = displayStudentName.replace(/[^a-zA-Z0-9_-]/g, "_");
      const filename = `${safeName}_${activeDocumentType}_Vector.pdf`;
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      if (res.headers.get("X-Exceeds-Page-Limit") === "true") {
        setAiBannerNotice({
          type: "info",
          message: `The exported PDF runs to ${res.headers.get("X-Page-Count")} pages, over the target length. Nothing was cut — consider trimming the letter.`,
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Vector PDF export failed";
      setAiBannerNotice({ type: "error", message: msg });
    }
  }

  // Selected section (falls back to first section if current selection doesn't exist in active template)
  // Primitive result — computed directly (no memo needed; keeps React Compiler happy).
  const effectiveSelectedId =
    selectedSectionId && sections.some((s) => s.id === selectedSectionId)
      ? selectedSectionId
      : sections[0]?.id ?? null;

  const selectedSection = sections.find((s) => s.id === effectiveSelectedId) ?? null;
  const displayStudentName = loadedStudentName || (useSampleData ? application.studentName : "No Student Selected");

  const destinationSummary = useMemo(() => {
    if (!useSampleData && !isStudentLoaded) return undefined;
    const parts = [ctx.destination.country, ctx.destination.university, ctx.destination.course].filter(Boolean);
    return parts.join(" · ");
  }, [useSampleData, isStudentLoaded, ctx.destination]);

  // Show empty state if no student has been loaded and counsellor hasn't chosen to view sample
  const showEmptyState = !isStudentLoaded && !loadedStudentName && !useSampleData;

  const isUniversitySop = activeDocumentType === "UNIVERSITY_SOP";

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Slim Calm App Navigation */}
      <AppHeader />

      {/* Editorial Workspace Header */}
      <WorkspaceHeader
        activeDocumentType={activeDocumentType}
        onDocumentTypeChange={(type) => {
          setActiveDocumentType(type);
          setCanvasEditingSectionId(null);
        }}
        templateName={template.name}
        studentName={displayStudentName}
        destinationSummary={destinationSummary}
        documentStatus={docApproved ? "approved" : application.status}
        approvedCount={approvedCount}
        requiredCount={requiredSections.length}
        totalCount={sections.length}
        hasErrors={documentHasErrors || isAlignmentBlocked || isAlignmentUnknown}
        isGenerationBlocked={
          !alignmentResult.generationAllowed &&
          sections.filter((s) => s.regeneratable && isSensitiveSection(s.id, activeDocumentType)).length ===
            sections.filter((s) => s.regeneratable).length
        }
        generationBlockedReason={alignmentResult.blockingReason}
        onSaveDraft={handleSaveDraft}
        isSavingDraft={isSavingDraft}
        draftCount={draftCount}
        onOpenDrafts={() => setDraftsModalOpen(true)}
        savedNoticeText={savedNoticeText}
        onPreview={() => setPreviewOpen(true)}
        onApproveDocument={handleApproveDocument}
        onApproveAll={handleApproveAll}
        onGenerateAllAi={handleGenerateAllAi}
        isGeneratingAllAi={isGeneratingAllAi}
        onDownloadPdf={handleDownloadPdf}
        onDownloadDocx={handleDownloadDocx}
        onDownloadVectorPdf={handleDownloadVectorPdf}
        isGeneratingPdf={isGeneratingPdf}
        totalWordCount={totalWordCount}
        isStudentLoaded={isStudentLoaded}
        currentSource={currentSource}
        availablePrograms={availablePrograms}
        selectedProgramId={selectedProgramId}
        onProgramChange={handleProgramChange}
        onClearStudent={handleClearStudent}
        onOpenStudentSelect={() => setIsStudentSelectOpen(true)}
        onOpenImport={() => setImportModalOpen(true)}
        isContextOpen={!isContextCollapsed}
        onToggleContext={() => setIsContextCollapsed((prev) => !prev)}
        isStoryStructureOpen={showStoryStructure}
        onToggleStoryStructure={() => setShowStoryStructure((prev) => !prev)}
        isAiAssistantOpen={showAiAssistant}
        onToggleAiAssistant={() => setShowAiAssistant((prev) => !prev)}
        onOpenMasterDocument={() => setMasterDocumentOpen(true)}
      />

      {/* Academic Mismatch / Stale / Unknown Banner */}
      {alignmentResult &&
        (alignmentResult.status === "ACADEMIC_MISMATCH" ||
          alignmentResult.status === "UNKNOWN" ||
          isStale) && (
          <div className="flex-shrink-0 px-6 py-2 bg-white border-b border-slate-200">
            <AcademicMismatchBanner
              result={alignmentResult}
              isStale={isStale}
              staleReason={staleReason}
              onReviewTargetCourse={() => {
                setIsContextCollapsed(false);
                setContextPanelTab("destination");
              }}
              onConfirmIntentionalTransition={() => {
                setIsJustifyModalOpen(true);
              }}
              onResetResolution={resetResolution}
            />
          </div>
        )}

      {/* AI banner notice */}
      {aiBannerNotice && (
        <div
          role="status"
          aria-live="polite"
          className={`flex-shrink-0 px-6 py-2 border-b text-xs flex items-center justify-between ${
            aiBannerNotice.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : aiBannerNotice.type === "info"
              ? "bg-blue-50 border-blue-200 text-blue-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <span>{aiBannerNotice.message}</span>
          <button
            onClick={() => setAiBannerNotice(null)}
            className="text-slate-400 hover:text-slate-600 font-bold ml-3 text-xs"
          >
            ✕
          </button>
        </div>
      )}

      {/* PDF Error alert */}
      {pdfError && (
        <div
          role="alert"
          className="flex-shrink-0 px-6 py-2 bg-rose-50 border-b border-rose-200 text-rose-800 text-xs font-medium flex items-center gap-2"
        >
          <span>⚠️ PDF generation error: {pdfError}</span>
        </div>
      )}

      {/* Document Approved Banner */}
      {docApproved && (
        <div
          role="status"
          className="flex-shrink-0 px-6 py-2.5 bg-emerald-800 text-white text-xs font-medium flex items-center justify-between gap-4 flex-wrap"
        >
          <div className="flex items-center gap-2">
            <span className="font-semibold">✓ Document Approved.</span>
            <span className="opacity-90 text-[11px]">
              All required sections have been reviewed and verified for submission.
            </span>
          </div>
          <button
            id="sop-approved-banner-download-btn"
            onClick={handleDownloadPdf}
            disabled={isGeneratingPdf}
            className="bg-white text-emerald-900 hover:bg-emerald-50 px-3 py-1 rounded-md text-[11px] font-semibold transition-all flex items-center gap-1.5 shadow-xs"
          >
            {isGeneratingPdf ? "Generating PDF…" : "📥 Download Official PDF"}
          </button>
        </div>
      )}

      {/* Main Document-First Editorial Workspace */}
      <div className="flex flex-1 overflow-hidden relative bg-[#E2E6EE]">
        {/* Left: Story Structure Navigation (Collapsible / Legacy Reversible) */}
        {showStoryStructure && (
          <SectionSidebar
            sections={sections}
            selectedId={effectiveSelectedId}
            statuses={sectionStatuses}
            onSelectSection={setSelectedSectionId}
            onToggleStatus={handleToggleSectionStatus}
            groups={template.sidebarGroups}
            onClose={() => setShowStoryStructure(false)}
          />
        )}

        {/* Left: Admissions AI Assistant Drawer */}
        {showAiAssistant && (
          <div className="relative z-20 flex-shrink-0 flex h-full shadow-lg">
            <AdmissionsAiAssistant
              isAiLoading={isFloatingAiLoading || regeneratingSectionId !== null}
              onRunAction={(actionKey, customInstruction) => {
                let prompt = customInstruction || "";
                if (actionKey === "HINGLISH_ELEVATE") {
                  prompt = "Fix Hinglish and colloquial phrasing into articulate, authentic academic English.";
                } else if (actionKey === "ALIGN_SYLLABUS") {
                  prompt = "Align this section closely with target syllabus modules and academic prerequisites.";
                } else if (actionKey === "STUDY_GAP") {
                  prompt = "Justify the study gap or academic pivot positively and convincingly.";
                } else if (actionKey === "TRIM_BUDGET") {
                  prompt = "Condense and trim this paragraph to fit tightly into a 1-page budget without losing concrete evidence.";
                }
                handleRunTargetedAi(prompt, actionKey);
              }}
            />
          </div>
        )}

        {/* Center: Document-First Canvas Workspace */}
        <main
          className="flex-1 overflow-y-auto overflow-x-hidden bg-[#E2E6EE] flex flex-col items-center py-6 px-4"
          aria-label="SOP Document Workspace"
        >
          {showEmptyState ? (
            <div className="flex-1 flex items-center justify-center p-8">
              <div className="max-w-md w-full text-center p-8 md:p-10 bg-white rounded-2xl border border-slate-200/90 shadow-2xs space-y-5">
                <div className="w-12 h-12 rounded-xl bg-slate-100 flex items-center justify-center mx-auto text-slate-700">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline points="14 2 14 8 20 8" />
                    <line x1="16" y1="13" x2="8" y2="13" />
                    <line x1="16" y1="17" x2="8" y2="17" />
                    <polyline points="10 9 9 9 8 9" />
                  </svg>
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Review a Student&apos;s {isUniversitySop ? "Statement of Purpose" : "Visa Letter"}
                  </h2>
                  <p className="text-xs text-slate-500 leading-relaxed mt-1.5 max-w-sm mx-auto">
                    Select a student to load their academic credentials, course destination, and personal story into the workspace.
                  </p>
                </div>

                <div className="pt-2 flex flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsStudentSelectOpen(true)}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-2xs transition-colors cursor-pointer"
                  >
                    <span>👥</span>
                    <span>Select Student from CRM</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setImportModalOpen(true)}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg shadow-2xs transition-colors cursor-pointer"
                  >
                    <span>📥</span>
                    <span>Import Existing SOP (PDF / DOCX)</span>
                  </button>
                </div>

                <div className="pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      loadSampleStudent("aafia-ameen");
                      setUseSampleData(true);
                    }}
                    className="text-xs text-slate-500 hover:text-slate-900 underline underline-offset-2 transition-colors cursor-pointer"
                  >
                    Or explore template with sample applicant (Aafia Ameen) →
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="w-full max-w-[794px] flex flex-col items-center">
              {/* Document Meta Header (Europass / Embassy Standard) */}
              <div
                data-html2canvas-ignore="true"
                data-no-print="true"
                className="w-full px-1 mb-2.5 flex items-center justify-between text-xs text-slate-500 select-none flex-shrink-0"
              >
                <div className="flex items-center gap-2">
                  <span className="font-semibold uppercase tracking-wider text-[11px] text-slate-700 bg-white/70 px-2 py-0.5 rounded border border-slate-200/60 shadow-2xs">
                    {template.name}
                  </span>
                  {destinationSummary && (
                    <span className="text-[11px] text-slate-500 hidden sm:inline">
                      · {destinationSummary}
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-slate-500 font-medium">
                  {isUniversitySop
                    ? "University SOP · Formatted Academic Standard"
                    : "Official Embassy Letter · Single-Page A4"}
                </span>
              </div>

              {/* Floating Canva-Style Contextual AI Toolbar */}
              <CanvaFloatingToolbar
                currentWordCount={totalWordCount}
                maxWords={isUniversitySop ? 1000 : 650}
                currentPage={1}
                maxPages={isUniversitySop ? 2 : 1}
                onAskAi={(prompt) => handleRunTargetedAi(prompt)}
                isAiLoading={isFloatingAiLoading || regeneratingSectionId !== null}
                onBold={() => {
                  const secId = effectiveSelectedId;
                  if (!secId) return;
                  const current = sectionContents[secId] ?? "";
                  handleContentChange(secId, `**${current.replace(/^\*\*|\*\*$/g, "")}**`);
                }}
                onItalic={() => {
                  const secId = effectiveSelectedId;
                  if (!secId) return;
                  const current = sectionContents[secId] ?? "";
                  handleContentChange(secId, `*${current.replace(/^\*|\*$/g, "")}*`);
                }}
              />

              {/* Centered A4 Full Document Paper Canvas */}
              <div className="w-full flex justify-center pb-16">
                <SopDocumentLetter
                  sections={sections}
                  sectionContents={sectionContents}
                  ctx={ctx}
                  template={template}
                  id="sop-workspace-letter-page"
                  activeSectionId={effectiveSelectedId}
                  onSelectSection={handleSelectSectionFromCanvas}
                  isInteractive={true}
                  editingSectionId={canvasEditingSectionId}
                  onStartEdit={(secId) => {
                    setCanvasEditingSectionId(secId);
                    handleSelectSectionFromCanvas(secId);
                  }}
                  onFinishEdit={() => setCanvasEditingSectionId(null)}
                  onContentChange={(secId, newText) => handleContentChange(secId, newText)}
                  onApproveSection={handleApproveSection}
                  statuses={sectionStatuses}
                />
              </div>
            </div>
          )}
        </main>

        {/* Right: Collapsible Story Context Panel */}
        <ContextPanel
          ctx={ctx}
          validationIssues={validation}
          isCollapsed={isContextCollapsed}
          onToggleCollapse={() => setIsContextCollapsed((v) => !v)}
          onOpenStudentDetails={() => setStudentDetailsOpen(true)}
          onSelectSection={handleSelectSectionFromCanvas}
          onRefreshValidation={handleRefreshValidation}
          showLogistics={template.showLogisticsInContext !== false}
          activeDocumentType={activeDocumentType}
          alignmentResult={alignmentResult}
          isStale={isStale}
          staleReason={staleReason}
          onConfirmIntentionalTransition={confirmIntentionalTransition}
          onResetResolution={resetResolution}
          isConfirmingTransition={alignmentLoading}
          availableCertifications={availableCertifications}
          availableProjects={availableProjects}
          availableSkills={availableSkills}
          availableInternships={availableInternships}
          activeTab={contextPanelTab}
          onTabChange={setContextPanelTab}
          applicationTarget={applicationTarget}
          onTargetChange={setApplicationTarget}
          availablePrograms={availablePrograms}
          selectedProgramId={selectedProgramId}
          onProgramChange={handleProgramChange}
          onOpenJustifyModal={() => setIsJustifyModalOpen(true)}
          // ── Section Inspector & Actions Props ──
          selectedSection={selectedSection}
          sectionContent={selectedSection ? (sectionContents[selectedSection.id] ?? selectedSection.content) : ""}
          sectionStatus={selectedSection ? (sectionStatuses[selectedSection.id] ?? "NOT_REVIEWED") : "NOT_REVIEWED"}
          onSectionContentChange={(c) => selectedSection && handleContentChange(selectedSection.id, c)}
          onResetSection={() => selectedSection && handleReset(selectedSection.id)}
          onApproveSection={() => selectedSection && handleApproveSection(selectedSection.id)}
          onUndoApproveSection={() => selectedSection && handleUndoApprove(selectedSection.id)}
          onRegenerateSection={handleRegenerateSection}
          isRegeneratingSection={selectedSection ? regeneratingSectionId === selectedSection.id : false}
          isGenerationBlocked={
            selectedSection
              ? isSensitiveSection(selectedSection.id, activeDocumentType) && !alignmentResult.generationAllowed
              : false
          }
          generationBlockedReason={alignmentResult.blockingReason}
          allSections={sections}
        />
      </div>

      {/* A4 Preview Modal */}
      {previewOpen && (
        <DocumentPreview
          sections={sections}
          sectionContents={sectionContents}
          ctx={ctx}
          onClose={() => setPreviewOpen(false)}
          onDownloadPdf={handleDownloadPdf}
          isGeneratingPdf={isGeneratingPdf}
          template={template}
        />
      )}

      {/* Student Details Modal (PII & sensitive records) */}
      <StudentDetailsModal
        ctx={ctx}
        isOpen={studentDetailsOpen}
        onClose={() => setStudentDetailsOpen(false)}
      />

      {/* Overwrite Confirmation Modal */}
      {showConfirmModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sop-overwrite-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4"
        >
          <div className="bg-white rounded-2xl shadow-xl p-6 max-w-sm w-full border border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900 mb-1.5" id="sop-overwrite-dialog-title">
              Replace workspace?
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed mb-5">
              Loading another student will reset current section edits and review statuses.
            </p>
            <div className="flex gap-2.5 justify-end">
              <button
                id="sop-overwrite-cancel-btn"
                onClick={handleCancelOverwrite}
                className="h-8 px-3.5 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 bg-white hover:bg-slate-50 transition-colors shadow-xs"
              >
                Cancel
              </button>
              <button
                id="sop-overwrite-confirm-btn"
                onClick={handleConfirmOverwrite}
                className="h-8 px-3.5 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700 transition-colors shadow-xs"
              >
                Continue
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fallback Notice Checklist Modal */}
      {showExportBlockedModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sop-export-blocked-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4"
        >
          <div className="bg-white rounded-2xl shadow-xl p-5 max-w-md w-full border border-slate-200 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900" id="sop-export-blocked-title">
                Export is blocked
              </h3>
              <p className="text-[11px] text-slate-500">
                Fix {sopExportBlockers.length === 1 ? "this issue" : "these issues"} before downloading the SOP:
              </p>
            </div>
            <ul className="list-disc pl-4 space-y-1.5 text-xs text-slate-800 max-h-56 overflow-y-auto">
              {sopExportBlockers.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
            <div className="flex gap-2 justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setShowExportBlockedModal(false);
                  setContextPanelTab("destination");
                  setIsContextCollapsed(false);
                }}
                className="h-8 px-3 rounded-lg border border-slate-200 text-slate-700 bg-white hover:bg-slate-50 text-xs font-medium cursor-pointer shadow-2xs"
              >
                Open details panel
              </button>
              <button
                type="button"
                onClick={() => setShowExportBlockedModal(false)}
                className="h-8 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer shadow-2xs"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {showFallbackNoticeModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sop-fallback-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4"
        >
          <div className="bg-white rounded-2xl shadow-xl p-5 max-w-md w-full border border-slate-200 space-y-4">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center text-sm font-bold flex-shrink-0">
                ⚠️
              </span>
              <div>
                <h3 className="text-sm font-semibold text-slate-900" id="sop-fallback-dialog-title">
                  Missing Student Data
                </h3>
                <p className="text-[11px] text-slate-500">
                  {criticalMissingFields.length} field{criticalMissingFields.length > 1 ? "s are" : " is"} missing from the CRM and still marked in the letter:
                </p>
              </div>
            </div>

            <div className="space-y-2 max-h-48 overflow-y-auto">
              {criticalMissingFields.map((f) => (
                <div key={f.field} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 text-xs flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800">{f.label}</p>
                    <p className="text-[11px] text-slate-500 truncate">
                      Letter says: <span className="italic text-slate-700 font-medium">&ldquo;{f.fallbackText}&rdquo;</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowFallbackNoticeModal(false);
                      setContextPanelTab("destination");
                      setIsContextCollapsed(false);
                    }}
                    className="text-[11px] font-semibold text-[#096491] hover:underline flex-shrink-0 cursor-pointer"
                  >
                    Add →
                  </button>
                </div>
              ))}
            </div>

            <div className="flex gap-2 justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setShowFallbackNoticeModal(false);
                  setContextPanelTab("destination");
                  setIsContextCollapsed(false);
                }}
                className="h-8 px-3 rounded-lg border border-slate-200 text-slate-700 bg-white hover:bg-slate-50 text-xs font-medium cursor-pointer shadow-2xs"
              >
                Configure in Panel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowFallbackNoticeModal(false);
                  const run = pendingExport;
                  setPendingExport(null);
                  if (run) void run();
                }}
                className="h-8 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer shadow-2xs"
              >
                Download Anyway
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full AI Document (document type + word limit) */}
      <MasterDocumentModal
        key={`${effectiveStudentId}:${effectiveProgramId}`}
        isOpen={masterDocumentOpen}
        onClose={() => setMasterDocumentOpen(false)}
        context={ctx}
        studentId={effectiveStudentId || undefined}
        programId={effectiveProgramId || undefined}
        isGenerationBlocked={!alignmentResult.generationAllowed}
        generationBlockedReason={alignmentResult.blockingReason}
        onApplyToWorkspace={handleApplyMasterDocument}
      />

      {/* Saved Drafts Modal */}
      <SopDraftsModal
        isOpen={draftsModalOpen}
        onClose={() => setDraftsModalOpen(false)}
        onLoadDraft={handleRestoreDraft}
        onDraftsChange={() => {
          // Refresh draft count from MongoDB after a delete
          fetch("/api/sop/drafts")
            .then((r) => r.json())
            .then((d) => { if (d.success) setDraftCount(d.drafts.length); })
            .catch(() => setDraftCount(getAllDrafts().length));
        }}
      />

      {/* Student Select Modal */}
      <StudentSelectModal
        isOpen={isStudentSelectOpen}
        onClose={() => setIsStudentSelectOpen(false)}
        onSelectStudent={(id) => {
          selectStudent(id);
          setIsStudentSelectOpen(false);
        }}
        selectedStudentId={selectedStudentId}
        onClearStudent={handleClearStudent}
      />

      {/* SOP Import Modal */}
      <SopImportModal
        isOpen={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onImportApplied={handleImportApplied}
        onSaveCurrentDraft={handleSaveDraft}
        hasUnsavedChanges={hasEdits}
        crmSnapshot={currentSnapshot}
        studentId={selectedStudentId || undefined}
        studentName={loadedStudentName || ctx.student.fullName}
        ctx={ctx}
      />

      {/* Transition Justification Modal */}
      {alignmentResult && (
        <TransitionJustificationModal
          isOpen={isJustifyModalOpen}
          onClose={() => setIsJustifyModalOpen(false)}
          result={alignmentResult}
          initialContext={
            alignmentResolution?.transitionContext ||
            (alignmentResult.safeEvidencePacket
              ? { reason: alignmentResult.safeEvidencePacket.justification }
              : undefined)
          }
          studentName={
            currentStudentName
              ? currentStudentName
                  .split(" ")
                  .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                  .join(" ")
              : ctx.student.fullName || undefined
          }
          availableCertifications={availableCertifications}
          availableProjects={availableProjects}
          availableSkills={availableSkills}
          availableInternships={availableInternships}
          onConfirm={async (transitionCtx) => {
            const success = await confirmIntentionalTransition(transitionCtx);
            if (success) {
              setIsJustifyModalOpen(false);
              setAiBannerNotice({
                type: "success",
                message: "✓ Intentional academic transition confirmed and verified with supporting evidence. AI generation unlocked.",
              });
              return true;
            }
            return false;
          }}
          isLoading={alignmentLoading}
        />
      )}

      {/* Offscreen dedicated printable container for single-page high-DPI capture */}
      <div
        style={{
          position: "fixed",
          left: "-9999px",
          top: "0",
          width: "794px",
          minHeight: "1123px",
          padding: "36px 48px",
          fontFamily: "'Times New Roman', Times, Georgia, serif",
          fontSize: "13px",
          lineHeight: "1.23",
          color: "#111827",
          backgroundColor: "#ffffff",
          textAlign: "justify",
          boxSizing: "border-box",
          pointerEvents: "none",
          zIndex: -1,
        }}
        id="sop-printable-letter"
        aria-hidden="true"
      >
        <div style={{ textAlign: "center", marginBottom: isUniversitySop ? "8px" : "12px" }}>
          <span
            style={{
              fontSize: isUniversitySop ? "15px" : "14px",
              fontWeight: "bold",
              textDecoration: "underline",
              letterSpacing: "0.08em",
            }}
          >
            {template.documentHeaderTitle || "COVER LETTER"}
          </span>
        </div>

        {/* Applicant metadata header for University SOP */}
        {isUniversitySop && (
          <div
            style={{
              textAlign: "center",
              marginBottom: "14px",
              color: "#374151",
              fontSize: "12px",
              borderBottom: "1px solid #e5e7eb",
              paddingBottom: "8px",
            }}
          >
            <strong>{ctx.student.fullName || "Student Name"}</strong> · {ctx.destination.course || "Target Program"} · {ctx.destination.university || "Target Institution"}
          </div>
        )}

        {/* Salutation if configured on template (e.g., Dear Admissions Committee,) */}
        {template.salutation && (
          <div
            style={{
              marginBottom: "10px",
              textAlign: "left",
              fontWeight: 700,
              fontSize: "13px",
            }}
          >
            {template.salutation}
          </div>
        )}

        {sections
          .slice()
          .sort((a, b) => a.order - b.order)
          .map((section) => {
            const rawContent = sectionContents[section.id] ?? section.content;
            const rendered = interpolate(rawContent, ctx, { dropOptional: true });

            if (section.id === "recipient") {
              return (
                <div
                  key={section.id}
                  style={{
                    marginBottom: "10px",
                    whiteSpace: "pre-line",
                    lineHeight: "1.22",
                    textAlign: "left",
                  }}
                >
                  {renderFormatted(rendered)}
                </div>
              );
            }

            if (section.id === "subject") {
              return (
                <div
                  key={section.id}
                  style={{
                    fontWeight: "bold",
                    marginBottom: "10px",
                    textAlign: "left",
                    lineHeight: "1.22",
                  }}
                >
                  {renderFormatted(rendered)}
                </div>
              );
            }

            if (section.id === "signature") {
              return (
                <div
                  key={section.id}
                  style={{
                    marginTop: "12px",
                    whiteSpace: "pre-line",
                    lineHeight: "1.22",
                    textAlign: "left",
                  }}
                >
                  {renderFormatted(rendered)}
                </div>
              );
            }

            return (
              <div
                key={section.id}
                style={{
                  marginBottom: isUniversitySop ? "10px" : "5.5px",
                  textIndent: "0",
                }}
              >
                <p style={{ margin: 0, padding: 0, whiteSpace: "pre-line" }}>
                  {renderFormatted(rendered)}
                </p>
              </div>
            );
          })}
      </div>
    </div>
  );
}
