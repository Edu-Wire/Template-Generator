import type { CustomSectionEntry, DocumentData, EnglishCertificate, PersonalDetails } from "@/types";
import { ALL_MOVABLE_SECTION_IDS } from "@/types";
import { findCustomSection, getCompleteSectionOrder } from "../lib/customSections";
import { createEmptyDocumentData } from "../utils/documentDefaults";
import { testStudentData } from "../utils/testStudentData";

// ---------------------------------------------------------------------------
// Generic list-section machinery
//
// Every repeatable section (education, recommendations, languages, skills,
// hobbies, volunteering) is an array of entries keyed by a stable `id`.
// Adding a new list section only means: add the array field to
// `DocumentData`, add its key here, and add one `listFieldActions(...)` call
// in useDocumentState — no new reducer cases or action types required.
// ---------------------------------------------------------------------------

type ListKey =
  | "education"
  | "employment"
  | "languageExams"
  | "internships"
  | "recommendations"
  | "languages"
  | "skills"
  | "hobbies"
  | "volunteering"
  | "academicInterests"
  | "academicProjects"
  | "achievements"
  | "leadershipActivities"
  | "certifications";

type ListEntry<K extends ListKey> = NonNullable<DocumentData[K]>[number];

type ListAction = {
  [K in ListKey]:
    | { type: "ADD_LIST_ITEM"; key: K; payload: ListEntry<K> }
    | {
        type: "UPDATE_LIST_ITEM";
        key: K;
        payload: { id: string; patch: Partial<ListEntry<K>> };
      }
    | { type: "REMOVE_LIST_ITEM"; key: K; payload: string }
    | { type: "DUPLICATE_LIST_ITEM"; key: K; payload: { id: string; newId: string } };
}[ListKey];

// ---------------------------------------------------------------------------
// Action types
// ---------------------------------------------------------------------------

export type DocumentAction =
  // Singleton fields
  | { type: "SET_PERSONAL"; payload: Partial<PersonalDetails> }
  | { type: "SET_ABOUT_ME"; payload: string }
  | { type: "SET_DECLARATION"; payload: string }
  | { type: "SET_SKILLS_TITLE"; payload: string }
  | { type: "SET_MOTHER_TONGUE"; payload: string }
  | { type: "SET_MOTHER_TONGUES"; payload: string[] }
  | { type: "SET_META"; payload: Partial<NonNullable<DocumentData["meta"]>> }
  | { type: "SET_ENGLISH_CERTIFICATE"; payload: Partial<EnglishCertificate> }
  // Section Reordering & Deletion
  | { type: "MOVE_SECTION"; payload: { sectionId: string; direction: "up" | "down" } }
  | { type: "SET_SECTION_ORDER"; payload: string[] }
  | { type: "RESET_SECTION_ORDER" }
  | { type: "DELETE_SECTION"; payload: string }
  // User-defined free-text sections
  | { type: "ADD_CUSTOM_SECTION"; payload: CustomSectionEntry }
  | { type: "UPDATE_CUSTOM_SECTION"; payload: { id: string; patch: Partial<Omit<CustomSectionEntry, "id">> } }
  // Repeatable list sections (education, recommendations, languages, skills,
  // hobbies, volunteering, …)
  | ListAction
  // Reset
  | { type: "RESET" }
  // Load static test student into state (hardcoded fixture)
  | { type: "LOAD_TEST_STUDENT" }
  // Load any student data from external source (mock API, real API, etc.)
  | { type: "LOAD_STUDENT"; payload: import("@/types").DocumentData };

// ---------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------

export function documentReducer(
  state: DocumentData,
  action: DocumentAction
): DocumentData {
  switch (action.type) {
    // --- Singleton fields -----------------------------------------------------
    case "SET_PERSONAL":
      return { ...state, personal: { ...state.personal, ...action.payload } };

    case "SET_ABOUT_ME":
      return { ...state, aboutMe: action.payload };

    case "SET_SKILLS_TITLE":
      return { ...state, skillsTitle: action.payload };

    case "SET_DECLARATION":
      return { ...state, declaration: action.payload };

    case "SET_MOTHER_TONGUE":
      return { ...state, motherTongue: action.payload };

    case "SET_MOTHER_TONGUES": {
      // Multiple mother tongues: the list is the source of truth, the legacy string stays in sync
      // so every renderer (preview, PDF, DOCX) keeps working unchanged.
      const list = action.payload.map((v) => v.trim()).filter(Boolean);
      return { ...state, motherTongues: action.payload, motherTongue: list.join(", ") };
    }

    case "SET_META":
      return { ...state, meta: { ...state.meta, ...action.payload } };

    case "SET_ENGLISH_CERTIFICATE":
      return {
        ...state,
        englishCertificate: { ...state.englishCertificate, ...action.payload },
      };

    // --- Section Reordering ----------------------------------------------------
    case "MOVE_SECTION": {
      const { sectionId, direction } = action.payload;
      let currentOrder = [...(state.sectionOrder ?? ALL_MOVABLE_SECTION_IDS)];
      let idx = currentOrder.indexOf(sectionId);
      if (idx === -1 && findCustomSection(state, sectionId)) {
        // A custom section the saved order does not mention yet (e.g. imported).
        currentOrder = getCompleteSectionOrder(state);
        idx = currentOrder.indexOf(findCustomSection(state, sectionId)!.id);
      }
      if (idx === -1) return state;

      const targetIdx = direction === "up" ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= currentOrder.length) return state;

      const temp = currentOrder[idx];
      currentOrder[idx] = currentOrder[targetIdx];
      currentOrder[targetIdx] = temp;

      return { ...state, sectionOrder: currentOrder };
    }

    case "SET_SECTION_ORDER":
      return { ...state, sectionOrder: action.payload };

    case "RESET_SECTION_ORDER":
      return { ...state, sectionOrder: undefined };

    case "DELETE_SECTION": {
      const rawKey = action.payload;
      const canonicalKey =
        rawKey === "about"
          ? "aboutMe"
          : rawKey === "leadership"
          ? "leadershipActivities"
          : rawKey;

      const baseOrder = state.sectionOrder ?? ALL_MOVABLE_SECTION_IDS;
      const nextOrder = baseOrder.filter(
        (id) => id !== rawKey && id !== canonicalKey
      );

      const clearedPatch: Partial<DocumentData> = {
        sectionOrder: nextOrder,
      };
      if (state.pendingSections) {
        clearedPatch.pendingSections = state.pendingSections.filter(
          (id) => id !== rawKey && id !== canonicalKey
        );
      }

      const listFields: ListKey[] = [
        "education",
        "employment",
        "languageExams",
        "internships",
        "recommendations",
        "languages",
        "skills",
        "hobbies",
        "volunteering",
        "academicInterests",
        "academicProjects",
        "achievements",
        "leadershipActivities",
        "certifications",
      ];

      if (canonicalKey === "aboutMe") {
        clearedPatch.aboutMe = "";
      } else if (canonicalKey === "declaration") {
        clearedPatch.declaration = "";
      } else if (canonicalKey === "englishCertificate") {
        clearedPatch.englishCertificate = undefined;
      } else if (canonicalKey === "languages") {
        clearedPatch.motherTongue = "";
        clearedPatch.languages = [];
      } else if (listFields.includes(canonicalKey as ListKey)) {
        (clearedPatch as Record<string, unknown>)[canonicalKey] = [];
      } else {
        // Custom section cleanup
        clearedPatch.customSections = (state.customSections ?? []).filter(
          (c) =>
            c.id !== rawKey &&
            `custom_${c.id}` !== rawKey &&
            c.title.toLowerCase() !== rawKey.toLowerCase()
        );
      }

      return { ...state, ...clearedPatch };
    }

    // --- Custom (free-text) sections -------------------------------------------
    case "ADD_CUSTOM_SECTION": {
      const entry = action.payload;
      const order = getCompleteSectionOrder(state).filter((id) => id !== entry.id);
      return {
        ...state,
        customSections: [...(state.customSections ?? []), entry],
        sectionOrder: [...order, entry.id],
      };
    }

    case "UPDATE_CUSTOM_SECTION":
      return {
        ...state,
        customSections: (state.customSections ?? []).map((c) =>
          c.id === action.payload.id ? { ...c, ...action.payload.patch } : c
        ),
      };

    // --- Repeatable list sections ----------------------------------------------
    case "ADD_LIST_ITEM": {
      const list = (state[action.key] as ListEntry<typeof action.key>[] | undefined) ?? [];
      return { ...state, [action.key]: [...list, action.payload] };
    }

    case "UPDATE_LIST_ITEM": {
      const list = (state[action.key] as ListEntry<typeof action.key>[] | undefined) ?? [];
      return {
        ...state,
        [action.key]: list.map((entry) =>
          entry.id === action.payload.id
            ? { ...entry, ...action.payload.patch }
            : entry
        ),
      };
    }

    case "DUPLICATE_LIST_ITEM": {
      const list = (state[action.key] as ListEntry<typeof action.key>[] | undefined) ?? [];
      const idx = list.findIndex((e) => e.id === action.payload.id);
      if (idx < 0) return state;
      const copy = { ...JSON.parse(JSON.stringify(list[idx])), id: action.payload.newId };
      return { ...state, [action.key]: [...list.slice(0, idx + 1), copy, ...list.slice(idx + 1)] };
    }

    case "REMOVE_LIST_ITEM": {
      const list = (state[action.key] as ListEntry<typeof action.key>[] | undefined) ?? [];
      return {
        ...state,
        [action.key]: list.filter((entry) => entry.id !== action.payload),
      };
    }

    // --- Load test student (hardcoded fixture) --------------------------------
    case "LOAD_TEST_STUDENT":
      return { ...testStudentData };

    // --- Load student from external source ------------------------------------
    // Used by "Load Student From Webhook" — accepts any DocumentData payload.
    // This means when a real API URL replaces the mock, no reducer change needed.
    case "LOAD_STUDENT":
      return { ...action.payload };

    // --- Reset ------------------------------------------------------------------
    case "RESET":
      return createEmptyDocumentData();

    default:
      return state;
  }
}
