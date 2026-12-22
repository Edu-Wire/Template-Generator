"use client";

import { joinOrphanBullets } from "@/lib/joinOrphanBullets";
import {
  Fragment,
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  useMemo,
  useCallback,
} from "react";
import { DEFAULT_MOVABLE_SECTION_ORDER, type DocumentData } from "@/types";
import styles from "./europass.module.css";
import { EuropassPage } from "./EuropassPage";
import { EuropassHeader } from "./EuropassHeader";
import { EuropassSectionTitle } from "./EuropassSectionTitle";
import { AboutSection } from "./sections/AboutSection";
import { EducationSection } from "./sections/EducationSection";
import { sortEducationEntries } from "@/features/document-generator/utils/educationSequence";
import { InternshipSection } from "./sections/InternshipSection";
import { AcademicInterestsSection } from "./sections/AcademicInterestsSection";
import { AcademicProjectsSection } from "./sections/AcademicProjectsSection";
import { AchievementsSection } from "./sections/AchievementsSection";
import { LeadershipSection } from "./sections/LeadershipSection";
import { CertificationsSection } from "./sections/CertificationsSection";
import { VolunteeringSection } from "./sections/VolunteeringSection";
import { RecommendationsSection } from "./sections/RecommendationsSection";
import { LanguageSkillsSection } from "./sections/LanguageSkillsSection";
import { EnglishCertificateSection } from "./sections/EnglishCertificateSection";
import { SkillsSection } from "./sections/SkillsSection";
import { HobbiesSection } from "./sections/HobbiesSection";
import { DeclarationSection } from "./sections/DeclarationSection";
import { ResumeInteractiveSection } from "@/features/document-generator/components/ResumeInteractiveSection";
import { RESUME_SECTION_METADATA } from "@/features/document-generator/components/ResumeSectionSidebar";
import { parseDescriptionToBullets, stripLeadingMarkers } from "./utils/descriptionParser";
import { useDocumentState } from "@/features/document-generator/hooks/useDocumentState";
import { requestSectionEditor } from "./sections/PendingSectionForm";

interface EuropassTemplateProps {
  data: DocumentData;
  isInteractive?: boolean;
  activeSectionId?: string;
  onSelectSection?: (sectionId: string) => void;
}

interface PageItemAssignment {
  key: string;
  secKey: string;
  title?: string;
  startIndex?: number;
  endIndex?: number;
  splitEntryIndex?: number;
  bulletSplitCount?: number;
  splitPart?: 1 | 2;
}

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

function getElementHeightWithMargins(el: HTMLElement): number {
  const inner = (el.firstElementChild as HTMLElement) || el;
  const style = window.getComputedStyle(inner);
  const marginTop = parseFloat(style.marginTop) || 0;
  const marginBottom = parseFloat(style.marginBottom) || 0;
  return el.offsetHeight + marginTop + marginBottom;
}

function getSplittableEntryHeight(el: HTMLElement): number {
  const section = (el.firstElementChild as HTMLElement) || el;
  const entryChild = (section.firstElementChild as HTMLElement) || section;
  const elStyle = window.getComputedStyle(el);
  const secStyle = window.getComputedStyle(section);
  const childStyle = window.getComputedStyle(entryChild);

  const elMarginBottom = parseFloat(elStyle.marginBottom) || 0;
  const secMarginBottom = parseFloat(secStyle.marginBottom) || 0;
  const childMarginBottom = parseFloat(childStyle.marginBottom) || 0;

  const maxMargin = Math.max(elMarginBottom, secMarginBottom, childMarginBottom);
  return Math.max(
    el.offsetHeight + elMarginBottom,
    section.offsetHeight + secMarginBottom,
    entryChild.offsetHeight + maxMargin
  );
}

function arePagesEqual(
  a: PageItemAssignment[][] | null,
  b: PageItemAssignment[][]
): boolean {
  if (!a || a.length !== b.length) return false;
  return a.every(
    (page, i) =>
      page.length === b[i].length &&
      page.every(
        (item, j) =>
          item.key === b[i][j].key &&
          item.title === b[i][j].title &&
          item.startIndex === b[i][j].startIndex &&
          item.endIndex === b[i][j].endIndex &&
          item.splitEntryIndex === b[i][j].splitEntryIndex &&
          item.bulletSplitCount === b[i][j].bulletSplitCount &&
          item.splitPart === b[i][j].splitPart
      )
  );
}

const PENDING_SECTION_TITLES: Record<string, string> = {
  aboutMe: "ABOUT ME",
  education: "EDUCATION AND TRAINING",
  employment: "WORK EXPERIENCE",
  internships: "WORK EXPERIENCE / INTERNSHIPS",
  academicProjects: "ACADEMIC PROJECTS",
  achievements: "ACHIEVEMENTS & AWARDS",
  leadershipActivities: "LEADERSHIP & EXTRACURRICULAR",
  volunteering: "VOLUNTEERING / COMMUNITY ENGAGEMENT",
  certifications: "CERTIFICATIONS",
  languages: "LANGUAGE SKILLS",
  englishCertificate: "ENGLISH LANGUAGE CERTIFICATE",
  skills: "SKILLS",
  hobbies: "HOBBIES AND INTERESTS",
  recommendations: "RECOMMENDATIONS",
  academicInterests: "ACADEMIC INTERESTS",
  declaration: "DECLARATION",
};

export const EUROPASS_DEFAULT_SECTION_ORDER: string[] = [
  "aboutMe",
  "education",
  "languages",
  "englishCertificate",
  "hobbies",
  "employment",
  "internships",
  "academicProjects",
  "achievements",
  "certifications",
  "skills",
  "leadershipActivities",
  "volunteering",
  "academicInterests",
  "recommendations",
  "declaration",
];

/**
 * Authoritative Europass template renderer.
 * Reconstructs the exact single-column layout, header, and light-blue decorations
 * from the reference Cairo-generated PDF.
 *
 * Dynamic Flow & Entry-Level Splitting:
 * Measures actual rendered heights and distributes content into physical A4 pages.
 * Multi-item sections (Education, Projects, Internships, etc.) can split their cards
 * across pages so that unused space on Page 1 is fully utilized, while preventing
 * overflow clipping on subsequent pages.
 */
export function EuropassTemplate({
  data,
  isInteractive = false,
  activeSectionId,
  onSelectSection,
}: EuropassTemplateProps) {
  const measureRef = useRef<HTMLDivElement>(null);

  const {
    setPersonal,
    setAboutMe,
    setDeclaration,
    setMotherTongue,
    setEnglishCertificate,
    addEducation,
    updateEducation,
    removeEducation,
    addEmployment,
    updateEmployment,
    removeEmployment,
    addInternship,
    updateInternship,
    removeInternship,
    addAcademicProject,
    updateAcademicProject,
    removeAcademicProject,
    addAchievement,
    updateAchievement,
    removeAchievement,
    addLeadershipActivity,
    updateLeadershipActivity,
    removeLeadershipActivity,
    addCertification,
    updateCertification,
    removeCertification,
    addVolunteering,
    updateVolunteering,
    removeVolunteering,
    addLanguage,
    updateLanguage,
    removeLanguage,
    addSkill,
    updateSkill,
    removeSkill,
    addHobby,
    updateHobby,
    removeHobby,
    addRecommendation,
    updateRecommendation,
    removeRecommendation,
    addAcademicInterest,
    updateAcademicInterest,
    removeAcademicInterest,
    deleteSection,
  } = useDocumentState();

  // Normalize repeatable arrays
  const educationEntries = useMemo(
    () =>
      sortEducationEntries(
        (data.education ?? []).filter((e) => e.institution || e.qualification)
      ),
    [data.education]
  );
  const employmentEntries = useMemo(
    () => (data.employment ?? []).filter((e) => e.role || e.company),
    [data.employment]
  );
  const internshipEntries = useMemo(
    () => (data.internships ?? []).filter((e) => e.role || e.company),
    [data.internships]
  );
  // Legacy documents (no schemaVersion) keep the combined heading; schemaVersion >= 2 documents
  // keep employment and internships as separate sections.
  const internshipsHeading =
    (data.meta?.schemaVersion ?? 1) >= 2 ? "INTERNSHIPS AND TRAINING" : "WORK EXPERIENCE / INTERNSHIPS";
  const projectEntries = useMemo(
    () => (data.academicProjects ?? []).filter((e) => e.title || e.description),
    [data.academicProjects]
  );
  const achievementEntries = useMemo(
    () => (data.achievements ?? []).filter((e) => e.title || e.description),
    [data.achievements]
  );
  const leadershipEntries = useMemo(
    () =>
      (data.leadershipActivities ?? []).filter(
        (e) => e.activity || e.description
      ),
    [data.leadershipActivities]
  );
  const volunteeringEntries = useMemo(
    () => (data.volunteering ?? []).filter((e) => e.organization || e.role),
    [data.volunteering]
  );
  const certificationEntries = useMemo(
    () => (data.certifications ?? []).filter((e) => e.name || e.provider),
    [data.certifications]
  );

  // ── Stable primitive/memoized refs for fields used directly in useIsomorphicLayoutEffect ──
  // Using individual stable values instead of the whole `data` object prevents the
  // effect from re-running on every render (data is a new object reference each time).
  const aboutMe = data.aboutMe ?? "";
  const academicInterests = useMemo(() => data.academicInterests ?? [], [data.academicInterests]);
  const motherTongue = data.motherTongue ?? "";
  const languages = useMemo(() => data.languages ?? [], [data.languages]);
  const hasLanguages = useMemo(
    () =>
      Boolean(
        motherTongue.trim() ||
        (languages &&
          languages.length > 0 &&
          languages.some((l) => l.language?.trim()))
      ),
    [motherTongue, languages]
  );
  const isSkillSectionHeading = (text: string) => {
    const norm = text.toLowerCase().replace(/[^a-z]/g, "");
    return (
      norm === "skills" ||
      norm === "keyskills" ||
      norm === "technicalskills" ||
      norm === "softskills"
    );
  };

  const skillsHeading = (data.skillsTitle || "").trim().toUpperCase() || "SKILLS";

  const isHobbySectionHeading = (text: string) => {
    const norm = text.toLowerCase().replace(/[^a-z]/g, "");
    return (
      norm === "hobbiesandinterests" ||
      norm === "hobbiesinterests" ||
      norm === "hobbies" ||
      norm === "interests"
    );
  };

  const skillEntries = useMemo(() => {
    const raw = data.skills ?? [];
    const flattened: Array<{ id: string; name: string }> = [];
    raw.forEach((skill, entryIdx) => {
      if (!skill.name || !skill.name.trim()) return;
      const parts = skill.name
        .split(/[\n\r•]+/g)
        .map((p) => p.replace(/^[•*\-\s/]+/, "").trim())
        .filter((p) => p.length > 0 && !isSkillSectionHeading(p));

      if (parts.length > 1) {
        parts.forEach((p, pIdx) => {
          flattened.push({
            id: `${skill.id || entryIdx}-${pIdx}`,
            name: p,
          });
        });
      } else if (parts.length === 1) {
        flattened.push({
          id: skill.id || `skill-${entryIdx}`,
          name: parts[0],
        });
      }
    });
    return flattened;
  }, [data.skills]);

  const hobbyEntries = useMemo(() => {
    const raw = data.hobbies ?? [];
    const flattened: Array<{ id: string; name: string; description?: string }> = [];
    raw.forEach((hobby, entryIdx) => {
      if (!hobby.name || !hobby.name.trim()) return;
      const parts = hobby.name
        .split(/[\n,;•·]+/g)
        .map((p) => p.replace(/^[•*\-\s]+/, "").trim())
        .filter((p) => p.length > 0 && !isHobbySectionHeading(p));

      if (parts.length > 1) {
        parts.forEach((p, pIdx) => {
          flattened.push({
            id: `${hobby.id || entryIdx}-${pIdx}`,
            name: p,
            description: hobby.description?.trim(),
          });
        });
      } else if (parts.length === 1) {
        flattened.push({
          id: hobby.id || `hobby-${entryIdx}`,
          name: parts[0],
          description: hobby.description?.trim(),
        });
      }
    });
    return flattened;
  }, [data.hobbies]);
  const recommendations = useMemo(() => data.recommendations ?? [], [data.recommendations]);
  const declaration = data.declaration ?? "";
  const englishCertificate = useMemo(() => data.englishCertificate ?? null, [data.englishCertificate]);
  const hasPrimaryCert = useMemo(
    () =>
      Boolean(
        englishCertificate &&
        (englishCertificate.examName ||
          englishCertificate.score ||
          englishCertificate.listening ||
          englishCertificate.reading ||
          englishCertificate.writing ||
          englishCertificate.speaking ||
          englishCertificate.issuingBody ||
          englishCertificate.trfNumber)
      ),
    [englishCertificate]
  );
  // Additional language examinations (TOEFL, PTE, ...) render beside the primary certificate.
  const languageExamCerts = useMemo(
    () =>
      (data.languageExams ?? [])
        .filter((e) => e.examName || e.overallScore || e.listening || e.reading || e.writing || e.speaking || e.certificateReference)
        .map((e) => ({
          id: e.id,
          cert: {
            examName: e.examName,
            score: e.overallScore,
            dateTaken: e.examDate,
            issuingBody: e.issuingOrganisation,
            listening: e.listening,
            reading: e.reading,
            writing: e.writing,
            speaking: e.speaking,
            trfNumber: e.certificateReference,
          } as import("@/types").EnglishCertificate,
        })),
    [data.languageExams]
  );
  const hasEnglishCert = hasPrimaryCert || languageExamCerts.length > 0;

  // Newly created sections that are still empty: shown as a placeholder on the
  // interactive canvas only (never in exports) so the section is visible immediately.
  const pendingKey = useMemo(() => {
    if (!isInteractive) return "";
    const hasContent: Record<string, boolean> = {
      aboutMe: aboutMe.trim().length > 0,
      education: educationEntries.length > 0,
      employment: employmentEntries.length > 0,
      internships: internshipEntries.length > 0,
      academicProjects: projectEntries.length > 0,
      achievements: achievementEntries.length > 0,
      leadershipActivities: leadershipEntries.length > 0,
      volunteering: volunteeringEntries.length > 0,
      certifications: certificationEntries.length > 0,
      languages: hasLanguages,
      englishCertificate: hasEnglishCert,
      skills: skillEntries.length > 0,
      hobbies: hobbyEntries.length > 0,
      recommendations: (recommendations?.length ?? 0) > 0,
      academicInterests: (academicInterests?.length ?? 0) > 0,
      declaration: declaration.trim().length > 0,
    };
    for (const c of data.customSections ?? []) {
      hasContent[c.id] = (c.content ?? "").trim().length > 0;
    }
    return (data.pendingSections ?? [])
      .filter((id) => id in hasContent && !hasContent[id])
      .join("|");
  }, [
    isInteractive,
    data.pendingSections,
    data.customSections,
    aboutMe,
    educationEntries.length,
    employmentEntries.length,
    internshipEntries.length,
    projectEntries.length,
    achievementEntries.length,
    leadershipEntries.length,
    volunteeringEntries.length,
    certificationEntries.length,
    hasLanguages,
    hasEnglishCert,
    languageExamCerts,
    skillEntries.length,
    hobbyEntries.length,
    recommendations,
    academicInterests,
    declaration,
  ]);
  const pendingEmptyIds = useMemo(
    () => new Set(pendingKey ? pendingKey.split("|") : []),
    [pendingKey]
  );

  const movableOrder = useMemo(() => {
    const custom = data.sectionOrder;
    const isGenericDefault =
      custom &&
      custom.length === DEFAULT_MOVABLE_SECTION_ORDER.length &&
      custom.every((id, idx) => id === DEFAULT_MOVABLE_SECTION_ORDER[idx]);

    if (!custom || custom.length === 0 || isGenericDefault) {
      return EUROPASS_DEFAULT_SECTION_ORDER;
    }
    return [
      ...custom,
      ...EUROPASS_DEFAULT_SECTION_ORDER.filter((id) => !custom.includes(id)),
    ];
  }, [data.sectionOrder]);

  // Fallback initial distribution before layout measurement runs
  const fallbackPages = useMemo<PageItemAssignment[][]>(() => {
    const allItems: PageItemAssignment[] = [];

    for (const secId of movableOrder) {
      if (pendingEmptyIds.has(secId)) {
        allItems.push({
          key: `pending_${secId}`,
          secKey: `pending_${secId}`,
          title:
            (secId === "skills" ? skillsHeading : undefined) ??
            PENDING_SECTION_TITLES[secId] ??
            (data.customSections ?? []).find((c) => c.id === secId)?.title.toUpperCase() ??
            secId.toUpperCase(),
        });
        continue;
      }
      switch (secId) {
        case "aboutMe":
        case "about":
          if (aboutMe && aboutMe.trim().length > 0) {
            allItems.push({ key: "about", secKey: "about", title: "ABOUT ME" });
          }
          break;
        case "education":
          if (educationEntries.length > 0) {
            allItems.push({
              key: "education_all",
              secKey: "education",
              startIndex: 0,
              endIndex: educationEntries.length,
            });
          }
          break;
        case "employment":
          if (employmentEntries.length > 0) {
            allItems.push({
              key: "employment_all",
              secKey: "employment",
              startIndex: 0,
              endIndex: employmentEntries.length,
            });
          }
          break;
        case "internships":
          if (internshipEntries.length > 0) {
            allItems.push({
              key: "internships_all",
              secKey: "internships",
              startIndex: 0,
              endIndex: internshipEntries.length,
            });
          }
          break;
        case "academicInterests":
          if (academicInterests && academicInterests.length > 0) {
            allItems.push({ key: "academicInterests", secKey: "academicInterests" });
          }
          break;
        case "academicProjects":
          if (projectEntries.length > 0) {
            allItems.push({
              key: "academicProjects_all",
              secKey: "academicProjects",
              startIndex: 0,
              endIndex: projectEntries.length,
            });
          }
          break;
        case "achievements":
          if (achievementEntries.length > 0) {
            allItems.push({
              key: "achievements_all",
              secKey: "achievements",
              startIndex: 0,
              endIndex: achievementEntries.length,
            });
          }
          break;
        case "leadershipActivities":
        case "leadership":
          if (leadershipEntries.length > 0) {
            allItems.push({
              key: "leadership_all",
              secKey: "leadership",
              startIndex: 0,
              endIndex: leadershipEntries.length,
            });
          }
          break;
        case "volunteering":
          if (volunteeringEntries.length > 0) {
            allItems.push({
              key: "volunteering_all",
              secKey: "volunteering",
              startIndex: 0,
              endIndex: volunteeringEntries.length,
            });
          }
          break;
        case "certifications":
          if (certificationEntries.length > 0) {
            allItems.push({
              key: "certifications_all",
              secKey: "certifications",
              startIndex: 0,
              endIndex: certificationEntries.length,
            });
          }
          break;
        case "languages":
          if (hasLanguages) {
            allItems.push({ key: "languages", secKey: "languages", title: "LANGUAGE SKILLS" });
          }
          break;
        case "englishCertificate":
          if (hasEnglishCert) {
            allItems.push({ key: "englishCertificate", secKey: "englishCertificate", title: "ENGLISH LANGUAGE CERTIFICATE" });
          }
          break;
        case "skills":
          if (skillEntries.length > 0) {
            allItems.push({
              key: "skills_all",
              secKey: "skills",
              title: skillsHeading,
              startIndex: 0,
              endIndex: skillEntries.length,
            });
          }
          break;
        case "hobbies":
          if (hobbyEntries.length > 0) {
            allItems.push({
              key: "hobbies_all",
              secKey: "hobbies",
              startIndex: 0,
              endIndex: hobbyEntries.length,
            });
          }
          break;
        case "recommendations":
          if (recommendations && recommendations.length > 0) {
            allItems.push({ key: "recommendations", secKey: "recommendations", title: "RECOMMENDATIONS" });
          }
          break;
        case "declaration":
          if (declaration && declaration.trim().length > 0) {
            allItems.push({ key: "declaration", secKey: "declaration", title: "DECLARATION" });
          }
          break;
        default: {
          const customEntry = (data.customSections || []).find(
            (c) => c.id === secId || `custom_${c.id}` === secId || c.title.toLowerCase() === secId.toLowerCase()
          );
          if (customEntry && customEntry.content?.trim()) {
            allItems.push({
              key: `custom_${customEntry.id}`,
              secKey: `custom_${customEntry.id}`,
              title: customEntry.title.toUpperCase(),
            });
          }
          break;
        }
      }
    }

    // Estimated packing for initial fallback before layout measurement completes
    const pages: PageItemAssignment[][] = [[]];
    let pIdx = 0;
    // Page 1 has header (~220px), so ~820px remaining. Subsequent pages ~1040px.
    let remH = 820;

    const estimateItemHeight = (item: PageItemAssignment) => {
      switch (item.secKey) {
        case "about":
        case "aboutMe":
          return 140;
        case "education":
          return 38 + educationEntries.length * 110;
        case "languages":
          return 110;
        case "englishCertificate":
          return 200 * Math.max(1, (hasPrimaryCert ? 1 : 0) + languageExamCerts.length);
        case "employment":
          return 38 + employmentEntries.length * 130;
        case "internships":
          return 38 + internshipEntries.length * 130;
        case "academicProjects":
          return 38 + projectEntries.length * 120;
        case "achievements":
          return 38 + achievementEntries.length * 70;
        case "certifications":
          return 38 + certificationEntries.length * 45;
        case "skills":
          return 38 + skillEntries.length * 24;
        case "hobbies":
          return 38 + hobbyEntries.length * 24;
        case "recommendations":
          return 38 + recommendations.length * 150;
        default:
          return 100;
      }
    };

    for (const item of allItems) {
      const estH = estimateItemHeight(item);
      if (estH <= remH || pages[pIdx].length === 0) {
        pages[pIdx].push(item);
        remH -= estH;
      } else {
        pIdx++;
        pages[pIdx] = [item];
        remH = 1000 - estH;
      }
    }

    return pages;
  }, [
    movableOrder,
    pendingEmptyIds,
    aboutMe,
    academicInterests,
    motherTongue,
    hasLanguages,
    languages,
    englishCertificate,
    hasEnglishCert,
    languageExamCerts,
    skillEntries.length,
    skillsHeading,
    hobbyEntries.length,
    recommendations,
    declaration,
    educationEntries.length,
    employmentEntries.length,
    internshipEntries.length,
    projectEntries.length,
    achievementEntries.length,
    leadershipEntries.length,
    volunteeringEntries.length,
    certificationEntries.length,
  ]);

  const [pageAssignments, setPageAssignments] = useState<
    PageItemAssignment[][] | null
  >(null);
  const [fontReadyTrigger, setFontReadyTrigger] = useState(0);

  useEffect(() => {
    if (typeof document !== "undefined" && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        setFontReadyTrigger((v) => v + 1);
      });
    }
  }, []);

  const renderPageItem = useCallback(
    (item: PageItemAssignment) => {
      if (item.secKey.startsWith("pending_")) {
        const pendingId = item.secKey.slice("pending_".length);
        return (
          <section key={item.key} className={styles.sectionWrapper}>
            <EuropassSectionTitle
              title={item.title || PENDING_SECTION_TITLES[pendingId] || pendingId.toUpperCase()}
              isInteractive={isInteractive}
              onDeleteSection={() => deleteSection(pendingId)}
            />
            <div
              data-html2canvas-ignore="true"
              data-pdf-ignore="true"
              data-no-print="true"
              style={{
                margin: "4px 0 6px",
                padding: "10px 12px",
                border: "1px dashed #9db4d6",
                borderRadius: 6,
                background: "#f5f8fd",
                color: "#6b7a90",
                fontSize: "10pt",
                fontStyle: "italic",
              }}
            >
              This section is empty. Share the details in the AI chat to fill it in, or{" "}
                  <button
                    type="button"
                    onClick={() => requestSectionEditor({ sectionId: pendingId, mode: "edit" })}                    style={{
                      font: "inherit",
                      fontStyle: "normal",
                      fontWeight: 600,
                      color: "#1d4ed8",
                      background: "none",
                      border: "none",
                      padding: 0,
                      cursor: "pointer",
                      textDecoration: "underline",
                    }}
                  >
                    fill it in manually
                  </button>
                  .
            </div>
          </section>
        );
      }
      switch (item.secKey) {
        case "about":
        case "aboutMe":
          return aboutMe.trim().length > 0 ? (
            <AboutSection
              text={aboutMe}
              title={item.title}
              isInteractive={isInteractive}
              onUpdate={setAboutMe}
              onDeleteSection={() => deleteSection("aboutMe")}
            />
          ) : null;
        case "education": {
          const slice = educationEntries.slice(
            item.startIndex ?? 0,
            item.endIndex ?? educationEntries.length
          );
          return slice.length > 0 ? (
            <EducationSection
              entries={slice}
              title={item.title}
              isInteractive={isInteractive}
              onAdd={addEducation}
              onUpdate={updateEducation}
              onRemove={removeEducation}
              onDeleteSection={() => deleteSection("education")}
            />
          ) : null;
        }
        case "employment": {
          let slice: typeof employmentEntries;
          if (
            item.splitEntryIndex !== undefined &&
            item.bulletSplitCount !== undefined &&
            item.splitPart !== undefined
          ) {
            const splitIdx = item.splitEntryIndex;
            const bCount = item.bulletSplitCount;
            const target = employmentEntries[splitIdx];
            const allBullets = parseDescriptionToBullets(target?.description || "");

            if (item.splitPart === 1) {
              const regular = employmentEntries.slice(
                item.startIndex ?? 0,
                splitIdx
              );
              const part1Target = {
                ...target,
                description: allBullets
                  .slice(0, bCount)
                  .map(stripLeadingMarkers)
                  .map((b) => `• ${b}`)
                  .join("\n"),
              };
              slice = [...regular, part1Target];
            } else {
              const part2Target = {
                ...target,
                hideHeader: true,
                description: allBullets
                  .slice(bCount)
                  .map(stripLeadingMarkers)
                  .map((b) => `• ${b}`)
                  .join("\n"),
              };
              const regular = employmentEntries.slice(
                splitIdx + 1,
                item.endIndex ?? employmentEntries.length
              );
              slice = [part2Target, ...regular];
            }
          } else {
            slice = employmentEntries.slice(
              item.startIndex ?? 0,
              item.endIndex ?? employmentEntries.length
            );
          }
          return slice.length > 0 ? (
            <InternshipSection
              entries={slice}
              title={item.title}
              isInteractive={isInteractive}
              onAdd={addEmployment}
              onUpdate={updateEmployment}
              onRemove={removeEmployment}
              onDeleteSection={() => deleteSection("employment")}
            />
          ) : null;
        }
        case "internships": {
          let slice: typeof internshipEntries;
          if (
            item.splitEntryIndex !== undefined &&
            item.bulletSplitCount !== undefined &&
            item.splitPart !== undefined
          ) {
            const splitIdx = item.splitEntryIndex;
            const bCount = item.bulletSplitCount;
            const target = internshipEntries[splitIdx];
            const allBullets = parseDescriptionToBullets(target?.description || "");

            if (item.splitPart === 1) {
              const regular = internshipEntries.slice(
                item.startIndex ?? 0,
                splitIdx
              );
              const part1Target = {
                ...target,
                description: allBullets
                  .slice(0, bCount)
                  .map(stripLeadingMarkers)
                  .map((b) => `• ${b}`)
                  .join("\n"),
              };
              slice = [...regular, part1Target];
            } else {
              const part2Target = {
                ...target,
                hideHeader: true,
                description: allBullets
                  .slice(bCount)
                  .map(stripLeadingMarkers)
                  .map((b) => `• ${b}`)
                  .join("\n"),
              };
              const regular = internshipEntries.slice(
                splitIdx + 1,
                item.endIndex ?? internshipEntries.length
              );
              slice = [part2Target, ...regular];
            }
          } else {
            slice = internshipEntries.slice(
              item.startIndex ?? 0,
              item.endIndex ?? internshipEntries.length
            );
          }
          return slice.length > 0 ? (
            <InternshipSection
              entries={slice}
              title={item.title}
              isInteractive={isInteractive}
              onAdd={addInternship}
              onUpdate={updateInternship}
              onRemove={removeInternship}
              onDeleteSection={() => deleteSection("internships")}
            />
          ) : null;
        }
        case "academicInterests":
          return academicInterests.length > 0 ? (
            <AcademicInterestsSection
              entries={academicInterests}
              title={item.title}
              isInteractive={isInteractive}
              onAdd={addAcademicInterest}
              onUpdate={updateAcademicInterest}
              onRemove={removeAcademicInterest}
              onDeleteSection={() => deleteSection("academicInterests")}
            />
          ) : null;
        case "academicProjects": {
          const slice = projectEntries.slice(
            item.startIndex ?? 0,
            item.endIndex ?? projectEntries.length
          );
          return slice.length > 0 ? (
            <AcademicProjectsSection
              entries={slice}
              title={item.title}
              isInteractive={isInteractive}
              onAdd={addAcademicProject}
              onUpdate={updateAcademicProject}
              onRemove={removeAcademicProject}
              onDeleteSection={() => deleteSection("academicProjects")}
            />
          ) : null;
        }
        case "achievements": {
          const slice = achievementEntries.slice(
            item.startIndex ?? 0,
            item.endIndex ?? achievementEntries.length
          );
          return slice.length > 0 ? (
            <AchievementsSection
              entries={slice}
              title={item.title}
              isInteractive={isInteractive}
              onAdd={addAchievement}
              onUpdate={updateAchievement}
              onRemove={removeAchievement}
              onDeleteSection={() => deleteSection("achievements")}
            />
          ) : null;
        }
        case "leadership":
        case "leadershipActivities": {
          const slice = leadershipEntries.slice(
            item.startIndex ?? 0,
            item.endIndex ?? leadershipEntries.length
          );
          return slice.length > 0 ? (
            <LeadershipSection
              entries={slice}
              title={item.title}
              isInteractive={isInteractive}
              onAdd={addLeadershipActivity}
              onUpdate={updateLeadershipActivity}
              onRemove={removeLeadershipActivity}
              onDeleteSection={() => deleteSection("leadershipActivities")}
            />
          ) : null;
        }
        case "volunteering": {
          const slice = volunteeringEntries.slice(
            item.startIndex ?? 0,
            item.endIndex ?? volunteeringEntries.length
          );
          return slice.length > 0 ? (
            <VolunteeringSection
              entries={slice}
              title={item.title}
              isInteractive={isInteractive}
              onAdd={addVolunteering}
              onUpdate={updateVolunteering}
              onRemove={removeVolunteering}
              onDeleteSection={() => deleteSection("volunteering")}
            />
          ) : null;
        }
        case "certifications": {
          const slice = certificationEntries.slice(
            item.startIndex ?? 0,
            item.endIndex ?? certificationEntries.length
          );
          return slice.length > 0 ? (
            <CertificationsSection
              entries={slice}
              title={item.title}
              isInteractive={isInteractive}
              onAdd={addCertification}
              onUpdate={updateCertification}
              onRemove={removeCertification}
              onDeleteSection={() => deleteSection("certifications")}
            />
          ) : null;
        }
        case "languages":
          return hasLanguages ? (
            <LanguageSkillsSection
              motherTongue={motherTongue}
              entries={languages}
              title={item.title}
              isInteractive={isInteractive}
              onAdd={addLanguage}
              onUpdateMotherTongue={setMotherTongue}
              onUpdateEntry={updateLanguage}
              onRemoveEntry={removeLanguage}
              onDeleteSection={() => deleteSection("languages")}
            />
          ) : null;
        case "englishCertificate":
          return hasEnglishCert ? (
            <>
              {hasPrimaryCert && englishCertificate && (
                <EnglishCertificateSection
                  cert={englishCertificate || undefined}
                  title={item.title}
                  isInteractive={isInteractive}
                  onUpdate={setEnglishCertificate}
                  onDeleteSection={() => deleteSection("englishCertificate")}
                />
              )}
              {languageExamCerts.map(({ id, cert }) => (
                <EnglishCertificateSection
                  key={id}
                  cert={cert}
                  title={(cert.examName || "LANGUAGE EXAMINATION").toUpperCase()}
                />
              ))}
            </>
          ) : null;
        case "skills": {
          const slice = skillEntries.slice(
            item.startIndex ?? 0,
            item.endIndex ?? skillEntries.length
          );
          return slice.length > 0 ? (
            <SkillsSection
              entries={slice}
              title={item.title}
              isInteractive={isInteractive}
              onAdd={addSkill}
              onUpdate={updateSkill}
              onRemove={removeSkill}
              onDeleteSection={() => deleteSection("skills")}
            />
          ) : null;
        }
        case "hobbies": {
          const slice = hobbyEntries.slice(
            item.startIndex ?? 0,
            item.endIndex ?? hobbyEntries.length
          );
          return slice.length > 0 ? (
            <HobbiesSection
              entries={slice}
              title={item.title}
              isInteractive={isInteractive}
              onAdd={addHobby}
              onUpdate={updateHobby}
              onRemove={removeHobby}
              onDeleteSection={() => deleteSection("hobbies")}
            />
          ) : null;
        }
        case "recommendations": {
          let slice: typeof recommendations;
          let continuesLetter = false;
          if (
            item.splitEntryIndex !== undefined &&
            item.bulletSplitCount !== undefined &&
            item.splitPart !== undefined
          ) {
            const splitIdx = item.splitEntryIndex;
            const n = item.bulletSplitCount;
            const target = recommendations[splitIdx];
            // Same order the section renders: paragraphs first, then contact lines.
            const lines = (target?.text ?? "").split("\n").filter((l) => l.trim().length > 0);
            const isContact = (l: string) =>
              l.startsWith("Email:") || l.startsWith("Link:") || l.startsWith("Phone number:");
            const ordered = [...lines.filter((l) => !isContact(l)), ...lines.filter(isContact)];
            if (item.splitPart === 1) {
              slice = [
                ...recommendations.slice(item.startIndex ?? 0, splitIdx),
                { ...target, text: ordered.slice(0, n).join("\n") },
              ];
            } else {
              continuesLetter = true;
              slice = [
                { ...target, text: ordered.slice(n).join("\n") },
                ...recommendations.slice(splitIdx + 1, item.endIndex ?? recommendations.length),
              ];
            }
          } else {
            slice = recommendations.slice(
              item.startIndex ?? 0,
              item.endIndex ?? recommendations.length
            );
          }
          return slice.length > 0 ? (
            <RecommendationsSection
              entries={slice}
              hideFirstEntryHeader={continuesLetter}
              title={item.title}
              isInteractive={isInteractive}
              onAdd={addRecommendation}
              onUpdate={updateRecommendation}
              onRemove={removeRecommendation}
              onDeleteSection={() => deleteSection("recommendations")}
            />
          ) : null;
        }
        case "declaration":
          return declaration.trim().length > 0 ? (
            <DeclarationSection
              text={declaration}
              title={item.title}
              isInteractive={isInteractive}
              onUpdate={setDeclaration}
              onDeleteSection={() => deleteSection("declaration")}
            />
          ) : null;
        default: {
          const customEntry = (data.customSections || []).find(
            (c) => c.id === item.secKey || `custom_${c.id}` === item.secKey || c.title.toLowerCase() === item.title?.toLowerCase()
          );
          if (customEntry && customEntry.content?.trim()) {
            return (
              <section key={item.key} className={styles.sectionWrapper}>
                <EuropassSectionTitle
                  title={item.title || customEntry.title.toUpperCase()}
                  isInteractive={isInteractive}
                  onDeleteSection={() => deleteSection(item.secKey)}
                />
                <div className={styles.bulletList}>
                  {joinOrphanBullets(customEntry.content).split("\n").filter(Boolean).map((line, idx) => {
                    const isBullet = line.startsWith("•") || line.startsWith("-");
                    const text = line.replace(/^[•\-\*]\s*/, "");
                    return (
                      <div key={idx} className={isBullet ? styles.bulletItem : undefined}>
                        {isBullet && <span className={styles.bulletDot} aria-hidden="true">•</span>}
                        <span className={isBullet ? styles.bulletText : undefined}>{text}</span>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          }
          return null;
        }
      }
    },
    [
      isInteractive,
      aboutMe,
      declaration,
      englishCertificate,
      hasEnglishCert,
      languageExamCerts,
      educationEntries,
      employmentEntries,
      internshipEntries,
      academicInterests,
      projectEntries,
      achievementEntries,
      leadershipEntries,
      volunteeringEntries,
      certificationEntries,
      motherTongue,
      hasLanguages,
      languages,
      skillEntries,
    skillsHeading,
      hobbyEntries,
      recommendations,
      setAboutMe,
      setDeclaration,
      setMotherTongue,
      setEnglishCertificate,
      updateEducation,
      updateEmployment,
      updateInternship,
      updateAcademicInterest,
      updateAcademicProject,
      updateAchievement,
      updateLeadershipActivity,
      updateVolunteering,
      updateCertification,
      updateLanguage,
      updateSkill,
      updateHobby,
      updateRecommendation,
      deleteSection,
    ]
  );

  useIsomorphicLayoutEffect(() => {
    if (!measureRef.current) return;
    const container = measureRef.current;

    // A4 height is 297mm. Padding is 10mm top + 12mm bottom = 22mm.
    // Usable height inside padding: 275mm (~1039.4px at 96 DPI).
    // Reserve safety buffer to account for sub-pixel text rendering and avoid clipping.
    const PAGE_SAFETY_BUFFER = 6;
    const A4_USABLE_HEIGHT_PX = 275 * (96 / 25.4) - PAGE_SAFETY_BUFFER;
    const pageContentEl = container.querySelector(
      "[data-measure-page]"
    ) as HTMLElement | null;
    const measuredPageH = pageContentEl?.offsetHeight ?? 0;
    const usableHeight = measuredPageH > 500 ? measuredPageH - PAGE_SAFETY_BUFFER : A4_USABLE_HEIGHT_PX;

    const headerEl = container.querySelector(
      '[data-measure="header"]'
    ) as HTMLElement | null;
    const headerHeight = headerEl ? getElementHeightWithMargins(headerEl) : 200;

    const maxPage1 = Math.max(100, usableHeight - headerHeight);
    const maxPageN = usableHeight;

    const computedPages: PageItemAssignment[][] = [[]];
    let pageIdx = 0;
    let remainingHeight = maxPage1;

    // Helper: start next page
    const advanceToNextPage = () => {
      pageIdx++;
      computedPages[pageIdx] = [];
      remainingHeight = maxPageN;
    };

    // Helper: place an atomic section with strict height check
    const placeAtomic = (key: string, defaultTitle?: string) => {
      const el = container.querySelector(
        `[data-measure="${key}"]`
      ) as HTMLElement | null;
      const h = el ? getElementHeightWithMargins(el) : 80;

      if (h <= remainingHeight || computedPages[pageIdx].length === 0) {
        computedPages[pageIdx].push({ key, secKey: key, title: defaultTitle });
        remainingHeight -= h;
      } else {
        advanceToNextPage();
        computedPages[pageIdx].push({ key, secKey: key, title: defaultTitle });
        remainingHeight = maxPageN - h;
      }
    };

    // Helper: place a repeatable/splittable section
    // Helper: place a repeatable/splittable section with bullet-level split support
    function placeSplittable<T extends { id?: string; description?: string }>(
      secKey: string,
      defaultTitle: string,
      entries: T[]
    ) {
      if (entries.length === 0) return;

      const titleEl = container.querySelector(
        `[data-measure-title="${secKey}"]`
      ) as HTMLElement | null;
      const titleHeight = titleEl ? getElementHeightWithMargins(titleEl) : 38;

      const entryHeights = entries.map((_, i) => {
        const el = container.querySelector(
          `[data-measure-entry="${secKey}"][data-index="${i}"]`
        ) as HTMLElement | null;
        return el ? getSplittableEntryHeight(el) : 100;
      });

      const totalHeight =
        titleHeight + entryHeights.reduce((acc, val) => acc + val, 0);

      // 1. Entire section fits on current page cleanly
      if (totalHeight <= remainingHeight) {
        computedPages[pageIdx].push({
          key: `${secKey}_all`,
          secKey,
          title: defaultTitle,
          startIndex: 0,
          endIndex: entries.length,
        });
        remainingHeight -= totalHeight;
        return;
      }

      // Helper function to check if entry `entryIdx` can split its bullet points
      const getBulletSplitInfo = (entryIdx: number, availableHeight: number) => {
        const entryEl = container.querySelector(
          `[data-measure-entry="${secKey}"][data-index="${entryIdx}"]`
        ) as HTMLElement | null;
        if (!entryEl) return null;

        // Recommendation letters split between paragraphs (read-only layout only:
        // the inline editor shows the whole text, so it must not be sliced).
        if (secKey === "recommendations" && isInteractive) return null;
        const bulletEls = entryEl.querySelectorAll<HTMLElement>(
          secKey === "recommendations"
            ? `.${styles.recommendationParagraph}, .${styles.recommendationContactRow}`
            : `.${styles.bulletItem}`
        );
        if (bulletEls.length < 2) return null;

        const bulletHeights = Array.from(bulletEls).map((b) => getElementHeightWithMargins(b));
        const totalBulletsHeight = bulletHeights.reduce((a, b) => a + b, 0);
        const headerHeight = Math.max(24, entryHeights[entryIdx] - totalBulletsHeight);

        // Header + at least 1 bullet must fit with small buffer
        if (headerHeight + bulletHeights[0] + 2 > availableHeight) {
          return null;
        }
        let remH = availableHeight - headerHeight - 2;
        let bCount = 0;
        while (bCount < bulletHeights.length && bulletHeights[bCount] <= remH) {
          remH -= bulletHeights[bCount];
          bCount++;
        }

        // Must fit at least 1 bullet on current page, and leave at least 1 bullet for next page
        if (bCount >= 1 && bCount < bulletHeights.length) {
          const part2Height = bulletHeights.slice(bCount).reduce((a, b) => a + b, 0);
          return { bCount, part2Height };
        }
        return null;
      };

      // 2. Section doesn't fit entirely on current page.
      // Check if at least 1 entry fits or entry 0 can split its bullets:
      if (
        titleHeight + entryHeights[0] <= remainingHeight ||
        getBulletSplitInfo(0, remainingHeight - titleHeight) !== null
      ) {
        let rem = remainingHeight - titleHeight;
        let k = 0;
        while (k < entries.length && entryHeights[k] <= rem) {
          rem -= entryHeights[k];
          k++;
        }

        // Check if entry k can split its bullets into the remaining space
        if (k < entries.length) {
          const splitInfo = getBulletSplitInfo(k, rem);
          if (splitInfo) {
            // Entry k splits its bullets across the page boundary
            computedPages[pageIdx].push({
              key: `${secKey}_part1`,
              secKey,
              title: defaultTitle,
              startIndex: 0,
              endIndex: k + 1,
              splitEntryIndex: k,
              bulletSplitCount: splitInfo.bCount,
              splitPart: 1,
            });

            advanceToNextPage();
            const remainingEntriesHeight = entryHeights.slice(k + 1).reduce((acc, val) => acc + val, 0);
            const totalPart2Height = splitInfo.part2Height + remainingEntriesHeight;

            if (totalPart2Height <= maxPageN) {
              computedPages[pageIdx].push({
                key: `${secKey}_part2`,
                secKey,
                title: "",
                startIndex: k,
                endIndex: entries.length,
                splitEntryIndex: k,
                bulletSplitCount: splitInfo.bCount,
                splitPart: 2,
              });
              remainingHeight = maxPageN - totalPart2Height;
            } else {
              let k2 = k + 1;
              let rem2 = maxPageN - splitInfo.part2Height;
              while (k2 < entries.length && entryHeights[k2] <= rem2) {
                rem2 -= entryHeights[k2];
                k2++;
              }
              computedPages[pageIdx].push({
                key: `${secKey}_part2`,
                secKey,
                title: "",
                startIndex: k,
                endIndex: k2,
                splitEntryIndex: k,
                bulletSplitCount: splitInfo.bCount,
                splitPart: 2,
              });
              advanceToNextPage();
              computedPages[pageIdx].push({
                key: `${secKey}_part3`,
                secKey,
                title: "",
                startIndex: k2,
                endIndex: entries.length,
              });
              const remHeights3 = entryHeights.slice(k2);
              remainingHeight = maxPageN - remHeights3.reduce((acc, val) => acc + val, 0);
            }
            return;
          }
        }

        if (k > 0) {
          computedPages[pageIdx].push({
            key: `${secKey}_part1`,
            secKey,
            title: defaultTitle,
            startIndex: 0,
            endIndex: k,
          });

          // Move remaining entries to next page
          advanceToNextPage();
          const remEntries = entries.slice(k);
          const remHeights = entryHeights.slice(k);
          const remTotal = remHeights.reduce((acc, val) => acc + val, 0);

          if (remTotal <= maxPageN) {
            computedPages[pageIdx].push({
              key: `${secKey}_part2`,
              secKey,
              title: "",
              startIndex: k,
              endIndex: entries.length,
            });
            remainingHeight = maxPageN - remTotal;
          } else {
            let k2 = 0;
            let rem2 = maxPageN;
            while (k2 < remEntries.length && remHeights[k2] <= rem2) {
              rem2 -= remHeights[k2];
              k2++;
            }
            const splitEntryGlobalIdx = k + k2;
            const splitInfo2 = splitEntryGlobalIdx < entries.length ? getBulletSplitInfo(splitEntryGlobalIdx, rem2) : null;
            if (splitInfo2) {
              computedPages[pageIdx].push({
                key: `${secKey}_part2`,
                secKey,
                title: "",
                startIndex: k,
                endIndex: splitEntryGlobalIdx + 1,
                splitEntryIndex: splitEntryGlobalIdx,
                bulletSplitCount: splitInfo2.bCount,
                splitPart: 1,
              });
              advanceToNextPage();
              computedPages[pageIdx].push({
                key: `${secKey}_part3`,
                secKey,
                title: "",
                startIndex: splitEntryGlobalIdx,
                endIndex: entries.length,
                splitEntryIndex: splitEntryGlobalIdx,
                bulletSplitCount: splitInfo2.bCount,
                splitPart: 2,
              });
              const remAfter = entryHeights.slice(splitEntryGlobalIdx + 1).reduce((acc, val) => acc + val, 0);
              remainingHeight = maxPageN - (splitInfo2.part2Height + remAfter);
            } else {
              computedPages[pageIdx].push({
                key: `${secKey}_part2`,
                secKey,
                title: "",
                startIndex: k,
                endIndex: k + k2,
              });
              advanceToNextPage();
              computedPages[pageIdx].push({
                key: `${secKey}_part3`,
                secKey,
                title: "",
                startIndex: k + k2,
                endIndex: entries.length,
              });
              const remHeights3 = remHeights.slice(k2);
              remainingHeight =
                maxPageN -
                remHeights3.reduce((acc, val) => acc + val, 0);
            }
          }
          return;
        }
      }

      // 3. Doesn't fit at all on current page — start new page
      advanceToNextPage();
      if (totalHeight <= maxPageN) {
        computedPages[pageIdx].push({
          key: `${secKey}_all`,
          secKey,
          title: defaultTitle,
          startIndex: 0,
          endIndex: entries.length,
        });
        remainingHeight = maxPageN - totalHeight;
      } else {
        let k = 0;
        let rem = maxPageN - titleHeight;
        while (k < entries.length && entryHeights[k] <= rem) {
          rem -= entryHeights[k];
          k++;
        }

        // Check if entry k can split its bullets into remaining space on this new page
        if (k < entries.length) {
          const splitInfo = getBulletSplitInfo(k, rem);
          if (splitInfo) {
            computedPages[pageIdx].push({
              key: `${secKey}_part1`,
              secKey,
              title: defaultTitle,
              startIndex: 0,
              endIndex: k + 1,
              splitEntryIndex: k,
              bulletSplitCount: splitInfo.bCount,
              splitPart: 1,
            });

            advanceToNextPage();
            const remainingEntriesHeight = entryHeights.slice(k + 1).reduce((acc, val) => acc + val, 0);
            const totalPart2Height = splitInfo.part2Height + remainingEntriesHeight;

            if (totalPart2Height <= maxPageN) {
              computedPages[pageIdx].push({
                key: `${secKey}_part2`,
                secKey,
                title: "",
                startIndex: k,
                endIndex: entries.length,
                splitEntryIndex: k,
                bulletSplitCount: splitInfo.bCount,
                splitPart: 2,
              });
              remainingHeight = maxPageN - totalPart2Height;
            } else {
              let k2 = k + 1;
              let rem2 = maxPageN - splitInfo.part2Height;
              while (k2 < entries.length && entryHeights[k2] <= rem2) {
                rem2 -= entryHeights[k2];
                k2++;
              }
              computedPages[pageIdx].push({
                key: `${secKey}_part2`,
                secKey,
                title: "",
                startIndex: k,
                endIndex: k2,
                splitEntryIndex: k,
                bulletSplitCount: splitInfo.bCount,
                splitPart: 2,
              });
              advanceToNextPage();
              computedPages[pageIdx].push({
                key: `${secKey}_part3`,
                secKey,
                title: "",
                startIndex: k2,
                endIndex: entries.length,
              });
              const remHeights3 = entryHeights.slice(k2);
              remainingHeight = maxPageN - remHeights3.reduce((acc, val) => acc + val, 0);
            }
            return;
          }
        }

        if (k > 0) {
          computedPages[pageIdx].push({
            key: `${secKey}_part1`,
            secKey,
            title: defaultTitle,
            startIndex: 0,
            endIndex: k,
          });
          advanceToNextPage();
          const remHeights = entryHeights.slice(k);
          const remTotal = remHeights.reduce((acc, val) => acc + val, 0);
          if (remTotal <= maxPageN) {
            computedPages[pageIdx].push({
              key: `${secKey}_part2`,
              secKey,
              title: "",
              startIndex: k,
              endIndex: entries.length,
            });
            remainingHeight = maxPageN - remTotal;
          } else {
            let k2 = 0;
            let rem2 = maxPageN;
            const remEntries = entries.slice(k);
            while (k2 < remEntries.length && remHeights[k2] <= rem2) {
              rem2 -= remHeights[k2];
              k2++;
            }
            computedPages[pageIdx].push({
              key: `${secKey}_part2`,
              secKey,
              title: "",
              startIndex: k,
              endIndex: k + k2,
            });
            advanceToNextPage();
            computedPages[pageIdx].push({
              key: `${secKey}_part3`,
              secKey,
              title: "",
              startIndex: k + k2,
              endIndex: entries.length,
            });
            const remHeights3 = remHeights.slice(k2);
            remainingHeight = maxPageN - remHeights3.reduce((acc, val) => acc + val, 0);
          }
        } else {
          computedPages[pageIdx].push({
            key: `${secKey}_all`,
            secKey,
            title: defaultTitle,
            startIndex: 0,
            endIndex: entries.length,
          });
          remainingHeight = maxPageN - totalHeight;
        }
      }
    }

    // Sequence of sections to place, dynamically determined by movableOrder:
    for (const secId of movableOrder) {
      if (pendingEmptyIds.has(secId)) {
        placeAtomic(
          `pending_${secId}`,
          (secId === "skills" ? skillsHeading : undefined) ??
            PENDING_SECTION_TITLES[secId] ??
            (data.customSections ?? []).find((c) => c.id === secId)?.title.toUpperCase() ??
            secId.toUpperCase()
        );
        continue;
      }
      switch (secId) {
        case "aboutMe":
        case "about":
          if (aboutMe && aboutMe.trim().length > 0) {
            placeAtomic("about", "ABOUT ME");
          }
          break;
        case "education":
          if (educationEntries.length > 0) {
            placeSplittable("education", "EDUCATION AND TRAINING", educationEntries);
          }
          break;
        case "employment":
          if (employmentEntries.length > 0) {
            placeSplittable("employment", "WORK EXPERIENCE", employmentEntries);
          }
          break;
        case "internships":
          if (internshipEntries.length > 0) {
            placeSplittable("internships", internshipsHeading, internshipEntries);
          }
          break;
        case "academicInterests":
          if (academicInterests && academicInterests.length > 0) {
            placeAtomic("academicInterests", "ACADEMIC INTERESTS");
          }
          break;
        case "academicProjects":
          if (projectEntries.length > 0) {
            placeSplittable("academicProjects", "ACADEMIC PROJECTS", projectEntries);
          }
          break;
        case "achievements":
          if (achievementEntries.length > 0) {
            placeSplittable("achievements", "ACHIEVEMENTS & AWARDS", achievementEntries);
          }
          break;
        case "leadershipActivities":
        case "leadership":
          if (leadershipEntries.length > 0) {
            placeSplittable("leadership", "LEADERSHIP & EXTRACURRICULAR", leadershipEntries);
          }
          break;
        case "volunteering":
          if (volunteeringEntries.length > 0) {
            placeSplittable("volunteering", "VOLUNTEERING / COMMUNITY ENGAGEMENT", volunteeringEntries);
          }
          break;
        case "certifications":
          if (certificationEntries.length > 0) {
            placeSplittable("certifications", "CERTIFICATIONS", certificationEntries);
          }
          break;
        case "languages":
          if (hasLanguages) {
            placeAtomic("languages", "LANGUAGE SKILLS");
          }
          break;
        case "englishCertificate":
          if (hasEnglishCert) {
            const isIeltsExam = (englishCertificate?.examName || "IELTS").toUpperCase().includes("IELTS");
            placeAtomic("englishCertificate", isIeltsExam ? "IELTS" : (englishCertificate?.examName?.toUpperCase() || "ENGLISH LANGUAGE CERTIFICATE"));
          }
          break;
        case "skills":
          if (skillEntries.length > 0) {
            placeSplittable("skills", skillsHeading, skillEntries);
          }
          break;
        case "hobbies":
          if (hobbyEntries.length > 0) {
            placeSplittable("hobbies", "HOBBIES AND INTERESTS", hobbyEntries);
          }
          break;
        case "recommendations":
          if (recommendations && recommendations.length > 0) {
            placeSplittable("recommendations", "RECOMMENDATIONS", recommendations);
          }
          break;
        case "declaration":
          if (declaration && declaration.trim().length > 0) {
            placeAtomic("declaration", "DECLARATION");
          }
          break;
        default: {
          const customEntry = (data.customSections || []).find(
            (c) => c.id === secId || `custom_${c.id}` === secId || c.title.toLowerCase() === secId.toLowerCase()
          );
          if (customEntry && customEntry.content?.trim()) {
            placeAtomic(`custom_${customEntry.id}`, customEntry.title.toUpperCase());
          }
          break;
        }
      }
    }

    setPageAssignments((prev) =>
      arePagesEqual(prev, computedPages) ? prev : computedPages
    );
  }, [
    movableOrder,
    pendingEmptyIds,
    aboutMe,
    academicInterests,
    motherTongue,
    hasLanguages,
    languages,
    englishCertificate,
    hasEnglishCert,
    languageExamCerts,
    skillEntries,
    skillsHeading,
    hobbyEntries,
    recommendations,
    declaration,
    educationEntries,
    internshipsHeading,
    employmentEntries,
    internshipEntries,
    projectEntries,
    achievementEntries,
    leadershipEntries,
    volunteeringEntries,
    certificationEntries,
    fontReadyTrigger,
    isInteractive,
    data.customSections,
  ]);

  const currentPages = pageAssignments ?? fallbackPages;

  return (
    <div className={styles.templateContainer}>
      {/* Invisible measurement sandbox */}
      <div
        ref={measureRef}
        className={styles.page}
        style={{
          position: "absolute",
          top: "-99999px",
          left: "-99999px",
          height: "auto",
          maxHeight: "none",
          minHeight: "auto",
          overflow: "visible",
          visibility: "hidden",
          pointerEvents: "none",
          zIndex: -9999,
        }}
        aria-hidden="true"
      >
        <div
          className={styles.pageContent}
          style={{ height: "auto", minHeight: "auto", padding: "10mm 10mm 12mm 10mm", boxSizing: "border-box" }}
        >
          <div
            data-measure-page
            style={{ height: "275mm", boxSizing: "border-box" }}
          />
          <div data-measure="header">
            <EuropassHeader personal={data.personal} schemaVersion={data.meta?.schemaVersion} />
          </div>

          {/* Atomic sections */}
          {data.aboutMe && (
            <div data-measure="about">
              <AboutSection text={data.aboutMe} />
            </div>
          )}
          {data.academicInterests && (
            <div data-measure="academicInterests">
              <AcademicInterestsSection entries={data.academicInterests} />
            </div>
          )}
          {hasLanguages && (
            <div data-measure="languages">
              <LanguageSkillsSection motherTongue={motherTongue} entries={languages} />
            </div>
          )}
          {hasEnglishCert && (
            <div data-measure="englishCertificate">
              {hasPrimaryCert && englishCertificate && <EnglishCertificateSection cert={englishCertificate} />}
              {languageExamCerts.map(({ id, cert }) => (
                <EnglishCertificateSection key={id} cert={cert} title={(cert.examName || "LANGUAGE EXAMINATION").toUpperCase()} />
              ))}
            </div>
          )}
          {data.declaration && (
            <div data-measure="declaration">
              <DeclarationSection text={data.declaration} />
            </div>
          )}

          {(data.customSections || []).map((cs) => (
            <div key={cs.id} data-measure={`custom_${cs.id}`}>
              <section className={styles.sectionWrapper}>
                <EuropassSectionTitle title={cs.title.toUpperCase()} />
                <div className={styles.bulletList}>
                  {joinOrphanBullets(cs.content).split("\n").filter(Boolean).map((line, idx) => {
                    const isBullet = line.startsWith("•") || line.startsWith("-");
                    const text = line.replace(/^[•\-\*]\s*/, "");
                    return (
                      <div key={idx} className={isBullet ? styles.bulletItem : undefined}>
                        {isBullet && <span className={styles.bulletDot} aria-hidden="true">•</span>}
                        <span className={isBullet ? styles.bulletText : undefined}>{text}</span>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          ))}

          {/* Splittable repeatable sections */}
          {/* Education */}
          <div data-measure-title="education" className={styles.sectionWrapper}>
            <EuropassSectionTitle title="EDUCATION AND TRAINING" />
          </div>
          {educationEntries.map((e, idx) => (
            <div key={e.id} data-measure-entry="education" data-index={idx}>
              <EducationSection entries={[e]} title="" />
            </div>
          ))}

          {/* Employment */}
          <div data-measure-title="employment" className={styles.sectionWrapper}>
            <EuropassSectionTitle title="WORK EXPERIENCE" />
          </div>
          {employmentEntries.map((e, idx) => (
            <div key={e.id} data-measure-entry="employment" data-index={idx}>
              <InternshipSection entries={[e]} title="" />
            </div>
          ))}

          {/* Internships */}
          <div data-measure-title="internships" className={styles.sectionWrapper}>
            <EuropassSectionTitle title={internshipsHeading} />
          </div>
          {internshipEntries.map((e, idx) => (
            <div key={e.id} data-measure-entry="internships" data-index={idx}>
              <InternshipSection entries={[e]} title="" />
            </div>
          ))}

          {/* Academic Projects */}
          <div data-measure-title="academicProjects" className={styles.sectionWrapper}>
            <EuropassSectionTitle title="ACADEMIC PROJECTS" />
          </div>
          {projectEntries.map((e, idx) => (
            <div key={e.id} data-measure-entry="academicProjects" data-index={idx}>
              <AcademicProjectsSection entries={[e]} title="" />
            </div>
          ))}

          {/* Achievements */}
          <div data-measure-title="achievements" className={styles.sectionWrapper}>
            <EuropassSectionTitle title="ACHIEVEMENTS & AWARDS" />
          </div>
          {achievementEntries.map((e, idx) => (
            <div key={e.id} data-measure-entry="achievements" data-index={idx}>
              <AchievementsSection entries={[e]} title="" />
            </div>
          ))}

          {/* Leadership */}
          <div data-measure-title="leadership" className={styles.sectionWrapper}>
            <EuropassSectionTitle title="LEADERSHIP & EXTRACURRICULAR" />
          </div>
          {leadershipEntries.map((e, idx) => (
            <div key={e.id} data-measure-entry="leadership" data-index={idx}>
              <LeadershipSection entries={[e]} title="" />
            </div>
          ))}

          {/* Volunteering */}
          <div data-measure-title="volunteering" className={styles.sectionWrapper}>
            <EuropassSectionTitle title="VOLUNTEERING / COMMUNITY ENGAGEMENT" />
          </div>
          {volunteeringEntries.map((e, idx) => (
            <div key={e.id} data-measure-entry="volunteering" data-index={idx}>
              <VolunteeringSection entries={[e]} title="" />
            </div>
          ))}

          {/* Certifications */}
          <div data-measure-title="certifications" className={styles.sectionWrapper}>
            <EuropassSectionTitle title="CERTIFICATIONS" />
          </div>
          {certificationEntries.map((e, idx) => (
            <div key={e.id} data-measure-entry="certifications" data-index={idx}>
              <CertificationsSection entries={[e]} title="" />
            </div>
          ))}

          {/* Recommendations */}
          <div data-measure-title="recommendations" className={styles.sectionWrapper}>
            <EuropassSectionTitle title="RECOMMENDATIONS" />
          </div>
          {recommendations.map((e, idx) => (
            <div key={e.id || idx} data-measure-entry="recommendations" data-index={idx}>
              <RecommendationsSection entries={[e]} title="" />
            </div>
          ))}

          {/* Skills */}
          <div data-measure-title="skills" className={styles.sectionWrapper}>
            <EuropassSectionTitle title={skillsHeading} />
          </div>
          {skillEntries.map((e, idx) => (
            <div key={e.id} data-measure-entry="skills" data-index={idx}>
              <div
                className={styles.skillsBulletItem}
                style={{ marginBottom: "1.2mm" }}
              >
                <span className={styles.skillsBulletDot} aria-hidden="true">•</span>
                <span className={styles.bulletText}>{e.name}</span>
              </div>
            </div>
          ))}

          {/* Hobbies */}
          <div data-measure-title="hobbies" className={styles.sectionWrapper}>
            <EuropassSectionTitle title="HOBBIES AND INTERESTS" />
          </div>
          {hobbyEntries.map((e, idx) => (
            <div key={e.id} data-measure-entry="hobbies" data-index={idx}>
              <div
                className={styles.hobbiesBulletItem}
                style={{ marginBottom: "1.6mm" }}
              >
                <span className={styles.hobbiesBulletDot} aria-hidden="true">•</span>
                <span className={styles.bulletText}>{e.name}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Rendered Physical Pages */}
      {currentPages.map((pageItems, pIdx) => {
        const pageNumber = pIdx + 1;
        return (
          <EuropassPage key={pageNumber} pageNumber={pageNumber} isInteractive={isInteractive}>
            {pageNumber === 1 && (
              isInteractive ? (
                <ResumeInteractiveSection
                  sectionId="personalDetails"
                  title="Personal Details"
                  isSelected={activeSectionId === "personalDetails"}
                  onEdit={() => onSelectSection?.("personalDetails")}
                >
                  <EuropassHeader
                    personal={data.personal}
                    schemaVersion={data.meta?.schemaVersion}
                    isInteractive={isInteractive}
                    onUpdatePersonal={setPersonal}
                  />
                </ResumeInteractiveSection>
              ) : (
                <EuropassHeader personal={data.personal} schemaVersion={data.meta?.schemaVersion} />
              )
            )}
            {pageItems.map((item) => {
              const content = renderPageItem(item);
              if (!content) return null;
              if (!isInteractive) {
                return <Fragment key={item.key}>{content}</Fragment>;
              }

              const canonicalKey =
                item.secKey === "about"
                  ? "aboutMe"
                  : item.secKey === "leadership"
                    ? "leadershipActivities"
                    : item.secKey;

              const meta = RESUME_SECTION_METADATA[canonicalKey] ?? { title: canonicalKey };

              const isContinuation = item.title === "";

              return (
                <Fragment key={item.key}>
                  {/* "+" and pencil on a section title open the paste-style section editor */}
                  <div
                    style={{ display: "contents" }}
                    onClickCapture={(e) => {
                      const target = e.target as HTMLElement;
                      const strippedKey = canonicalKey.replace(/^pending_/, "");
                      const customMatch = (data.customSections ?? []).find(
                        (c) => c.id === strippedKey || `custom_${c.id}` === strippedKey
                      );
                      const editorId = customMatch ? customMatch.id : strippedKey;
                      if (!customMatch && !(editorId in PENDING_SECTION_TITLES)) return;
                      const isAdd = Boolean(target.closest(`.${styles.addSectionEntryBtn}`));
                      const isEdit = Boolean(target.closest('[data-action="edit-section"]'));
                      if (!isAdd && !isEdit) return;
                      e.preventDefault();
                      e.stopPropagation();
                      requestSectionEditor({ sectionId: editorId, mode: isAdd ? "add" : "edit" });
                    }}
                  >
                    <ResumeInteractiveSection
                      sectionId={canonicalKey}
                      title={meta.title}
                      isSelected={activeSectionId === canonicalKey}
                      onEdit={() => onSelectSection?.(canonicalKey)}
                    >
                      {content}
                    </ResumeInteractiveSection>
                  </div>
                </Fragment>
              );
            })}
          </EuropassPage>
        );
      })}
    </div>
  );
}
