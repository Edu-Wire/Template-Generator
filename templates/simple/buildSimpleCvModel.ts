/**
 * templates/simple/buildSimpleCvModel.ts
 *
 * Pure DocumentData -> display model for the "Simple CV" layout. The on-screen template and the
 * DOCX exporter both render THIS model, so the preview, the PDF (a capture of the preview) and
 * the Word file can never disagree about what a simple CV contains.
 *
 * Rules:
 *  - Presentation only. It never invents, defaults or derives a value (no CEFR from IELTS, no
 *    exam names, no scores). A field that is empty is simply not shown.
 *  - No photo, nationality, date of birth or gender by default (a plain CV). The passport / ID
 *    number is printed only when the counsellor explicitly opted in (`includeIdentityDocumentInExport`).
 *  - Hidden sections are dropped, matching every other export.
 */

import { joinOrphanBullets } from "@/lib/joinOrphanBullets";
import type { DocumentData, EducationEntry, InternshipEntry, WorkExperienceEntry } from "@/types";
import { ALL_MOVABLE_SECTION_IDS } from "@/types";
import { applyHiddenSections } from "@/features/document-generator/lib/sectionStatus";
import { formatDateDMY } from "@/features/document-generator/utils/dateRange";

export interface SimpleCvLine {
  text: string;
  bullet: boolean;
}

export interface SimpleCvEntry {
  title: string;
  subtitle: string;
  dates: string;
  /** Short supporting facts (grade, type, link …), one per line. */
  meta: string[];
  body: SimpleCvLine[];
}

export interface SimpleCvRow {
  label: string;
  value: string;
}

export type SimpleCvSection =
  | { id: string; title: string; kind: "text"; lines: SimpleCvLine[] }
  | { id: string; title: string; kind: "entries"; entries: SimpleCvEntry[] }
  | { id: string; title: string; kind: "inline"; items: string[] }
  | { id: string; title: string; kind: "rows"; rows: SimpleCvRow[] };

export interface SimpleCvModel {
  name: string;
  /** Contact facts, in print order (email, phone, address …). */
  contact: string[];
  /** Web profiles. */
  links: string[];
  sections: SimpleCvSection[];
}

const BULLET_RE = /^\s*[•◦▪●·*\-–—]\s+/;

const clean = (v?: string | null): string => (typeof v === "string" ? v.trim() : "");

export function toLines(text?: string): SimpleCvLine[] {
  return clean(text)
    .split(/\r?\n/)
    .map((raw) => raw.trim())
    .filter(Boolean)
    .map((raw) => ({ bullet: BULLET_RE.test(raw), text: raw.replace(BULLET_RE, "").trim() }))
    .filter((l) => l.text.length > 0);
}

function joinNonEmpty(parts: Array<string | undefined>, sep = ", "): string {
  return parts.map(clean).filter(Boolean).join(sep);
}

function dateRange(start?: string, end?: string, current?: boolean): string {
  const s = formatDateDMY(clean(start));
  const e = formatDateDMY(clean(end)) || (current && s ? "Present" : "");
  return joinNonEmpty([s, e], " – ");
}

// ── Contact ───────────────────────────────────────────────────────────────────

function buildContact(data: DocumentData): { contact: string[]; links: string[] } {
  const p = data.personal ?? {};
  const contact: string[] = [];
  const push = (v?: string) => {
    const t = clean(v);
    if (t && !contact.includes(t)) contact.push(t);
  };
  push(p.email);
  (p.additionalEmails ?? []).forEach(push);
  push(p.phone);
  (p.additionalPhones ?? []).forEach(push);

  const structured = joinNonEmpty([p.addressLine1, p.addressLine2, p.city, joinNonEmpty([p.state, p.postalCode], " "), p.country]);
  push(structured || p.address);

  if (p.includeIdentityDocumentInExport === true && clean(p.passportNumber)) {
    push(`Passport / ID: ${clean(p.passportNumber)}`);
  }

  const links: string[] = [];
  const addLink = (v?: string) => {
    const t = clean(v);
    if (t && !links.includes(t)) links.push(t);
  };
  addLink(p.linkedinUrl || data.linkedinUrl);
  addLink(p.githubUrl || data.githubUrl);
  addLink(p.portfolioUrl || data.portfolioUrl);
  (p.websites ?? []).forEach((w) => addLink(w?.url));
  return { contact, links };
}


// ── Redundant entries ─────────────────────────────────────────────────────────

const norm = (v: string) => v.toLowerCase().replace(/\s+/g, " ").trim();

/** Grades are compared by their number, so "70.00%/100" and "70.00%/Percentage" are the same fact. */
function metaKey(m: string): string {
  const g = /^(final grade|percentage|cgpa)\s*:\s*([\d.]+)/i.exec(m.trim());
  return g ? `grade:${parseFloat(g[2])}` : norm(m);
}

const gradeKeys = (e: SimpleCvEntry) => e.meta.map(metaKey).filter((k) => k.startsWith("grade:"));
const GENERIC_SCHOOL_TITLE = /^(grade|class|standard)\s*\d+/i;

/** True when `a` says nothing that `b` does not already say (same record, poorer copy). */
function isCoveredBy(a: SimpleCvEntry, b: SimpleCvEntry): boolean {
  if (a.dates && !norm(b.dates).includes(norm(a.dates))) return false;
  const bText = norm(`${b.subtitle} ${b.meta.join(" ")}`);
  if (a.subtitle && !bText.includes(norm(a.subtitle))) return false;
  const sameTitle = norm(a.title) === norm(b.title);
  // A bare school-level row ("Grade 12th") is also the same record as a fuller one for the same
  // date and grade (e.g. "Commerce, <school>").
  const bareSchoolRow = GENERIC_SCHOOL_TITLE.test(a.title) && a.dates !== "" && gradeKeys(a).length > 0;
  if (!sameTitle && !bareSchoolRow) return false;
  const bKeys = new Set(b.meta.map(metaKey));
  if (!a.meta.every((m) => bKeys.has(metaKey(m)) || norm(b.subtitle).includes(norm(m)))) return false;
  const bBody = b.body.map((l) => norm(l.text));
  return a.body.every((l) => bBody.includes(norm(l.text)));
}

/**
 * The CRM sometimes holds the same record twice (one copy poorer than the other). An entry is hidden
 * only when another entry already contains everything it says; entries that differ in any fact
 * (e.g. two different grade strings) are all kept — choosing between them is the counsellor's call.
 */
export function dropRedundantEntries(entries: SimpleCvEntry[]): SimpleCvEntry[] {
  return entries.filter((a, i) =>
    !entries.some((b, j) => j !== i && isCoveredBy(a, b) && (!isCoveredBy(b, a) || j < i))
  );
}

// ── Entry builders ────────────────────────────────────────────────────────────

/**
 * CRM-hydrated education descriptions often carry a pipe-separated recap of fields that are also
 * stored (and printed) separately: "Address: … | Website: … | Final grade: … | Language of instruction: …".
 * Printing both duplicates the facts, so tokens that repeat a printed field are dropped and the rest
 * become short facts. A line with any other text is a real description and is left untouched.
 */
const RECAP_LABEL_RE = /^([A-Za-z][A-Za-z ()/]{1,40}?)\s*:\s*(.+)$/;

/** Labels the CRM recap uses; a lone "Label: value" with one of these is still a recap, not prose. */
const KNOWN_RECAP_LABELS = /^(address|website|final grade|language of instruction|backlogs?|specialisation|percentage|cgpa|location)$/i;

/** A recap line is pipe-separated "Label: value" tokens only (any label, e.g. "Backlogs: 1"). */
function isRecapLine(tokens: string[]): boolean {
  if (tokens.length === 0 || !tokens.every((t) => RECAP_LABEL_RE.test(t))) return false;
  if (tokens.length >= 2) return true;
  const m = RECAP_LABEL_RE.exec(tokens[0]);
  return Boolean(m && KNOWN_RECAP_LABELS.test(m[1].trim()));
}

function foldEducationRecap(lines: SimpleCvLine[], printed: Set<string>, subtitle = ""): { body: SimpleCvLine[]; facts: string[] } {
  const body: SimpleCvLine[] = [];
  const facts: string[] = [];
  for (const line of lines) {
    const tokens = line.text.split(/\s*\|\s*/).filter(Boolean);
    const parsed = tokens.map((t) => RECAP_LABEL_RE.exec(t));
    if (line.bullet || !isRecapLine(tokens)) {
      body.push(line);
      continue;
    }
    tokens.forEach((t, i) => {
      const m = parsed[i] as RegExpExecArray;
      const label = m[1].toLowerCase();
      const value = m[2].trim().toLowerCase();
      // Already shown as a field, as part of the school line, or already listed.
      if (printed.has(label) || (subtitle && subtitle.toLowerCase().includes(value)) || facts.includes(t)) return;
      facts.push(t);
    });
  }
  return { body, facts };
}

function educationEntry(e: EducationEntry): SimpleCvEntry | null {
  const title = joinNonEmpty([e.qualification, e.fieldOfStudy]);
  const subtitle = joinNonEmpty([e.institution, e.city, e.country]) || clean(e.address);
  if (!title && !subtitle && !clean(e.description)) return null;
  const meta: string[] = [];
  if (clean(e.specialisation)) meta.push(`Specialisation: ${clean(e.specialisation)}`);
  if (clean(e.finalGrade)) meta.push(`Final grade: ${clean(e.finalGrade)}`);
  if (clean(e.cgpa)) meta.push(`CGPA: ${clean(e.cgpa)}${clean(e.cgpaScale) ? ` / ${clean(e.cgpaScale)}` : ""}`);
  if (clean(e.percentage)) meta.push(`Percentage: ${clean(e.percentage)}`);
  if (clean(e.eqfLevel)) meta.push(`EQF level: ${clean(e.eqfLevel)}`);
  if (clean(e.credits)) meta.push(`Credits: ${clean(e.credits)}${clean(e.creditType) ? ` ${clean(e.creditType)}` : ""}`);
  if (clean(e.mainSubjects)) meta.push(`Main subjects: ${clean(e.mainSubjects)}`);
  if (clean(e.thesisTitle)) meta.push(`Thesis: ${clean(e.thesisTitle)}`);
  if (clean(e.website)) meta.push(clean(e.website));
  const printed = new Set<string>(["website"]);
  if (clean(e.finalGrade)) printed.add("final grade");
  if (clean(e.cgpa)) printed.add("cgpa");
  if (clean(e.percentage)) printed.add("percentage");
  if (clean(e.specialisation)) printed.add("specialisation");
  if (subtitle.includes(clean(e.address)) && clean(e.address)) printed.add("address");
  const { body, facts } = foldEducationRecap(toLines(e.description), printed, subtitle);
  meta.push(...facts);
  return {
    title,
    subtitle,
    dates: dateRange(e.startDate, e.endDate, e.currentlyStudying),
    meta,
    body,
  };
}

function workEntry(e: WorkExperienceEntry | InternshipEntry): SimpleCvEntry | null {
  const w = e as WorkExperienceEntry;
  const title = clean(e.role);
  const subtitle = joinNonEmpty([e.company, w.department, joinNonEmpty([w.city, w.country]) || e.location]);
  const body = toLines(e.description).length > 0 ? toLines(e.description) : toLines(w.responsibilities);
  if (!title && !subtitle && body.length === 0) return null;
  const meta: string[] = [];
  if (clean(w.employmentType)) meta.push(clean(w.employmentType));
  if (clean(w.sector)) meta.push(`Sector: ${clean(w.sector)}`);
  if (clean(w.achievements)) meta.push(`Achievements: ${clean(w.achievements).replace(/\s*\n+\s*/g, "; ")}`);
  if (clean(w.skillsAcquired)) meta.push(`Skills acquired: ${clean(w.skillsAcquired).replace(/\s*\n+\s*/g, "; ")}`);
  if (clean(w.website)) meta.push(clean(w.website));
  return { title, subtitle, dates: dateRange(e.startDate, e.endDate, w.currentlyWorking), meta, body };
}

// ── Languages & English certificate (never derived or invented) ─────────────

function buildLanguageRows(data: DocumentData): SimpleCvRow[] {
  const rows: SimpleCvRow[] = [];
  const mother = (data.motherTongues && data.motherTongues.length > 0 ? data.motherTongues : data.motherTongue ? [data.motherTongue] : [])
    .map(clean)
    .filter(Boolean);
  if (mother.length > 0) rows.push({ label: mother.length > 1 ? "Mother tongues" : "Mother tongue", value: mother.join(", ") });

  for (const l of data.languages ?? []) {
    const name = clean(l.language);
    if (!name) continue;
    const skills = [
      ["Listening", l.listening],
      ["Reading", l.reading],
      ["Writing", l.writing],
      ["Spoken production", l.spokenProduction],
      ["Spoken interaction", l.spokenInteraction],
    ]
      .filter(([, v]) => clean(v))
      .map(([k, v]) => `${k} ${clean(v)}`);
    rows.push({ label: name, value: skills.length > 0 ? skills.join(" · ") : clean(l.level) });
  }
  return rows.filter((r) => r.value);
}

function buildExamRows(data: DocumentData): SimpleCvRow[] {
  const rows: SimpleCvRow[] = [];
  const cert = data.englishCertificate;
  if (cert) {
    const parts = [
      clean(cert.score) ? `Overall ${clean(cert.score)}` : "",
      joinNonEmpty(
        [
          clean(cert.listening) ? `Listening ${clean(cert.listening)}` : "",
          clean(cert.reading) ? `Reading ${clean(cert.reading)}` : "",
          clean(cert.writing) ? `Writing ${clean(cert.writing)}` : "",
          clean(cert.speaking) ? `Speaking ${clean(cert.speaking)}` : "",
        ],
        ", "
      ),
      clean(cert.cefrLevel) ? `CEFR ${clean(cert.cefrLevel)}` : "",
      clean(cert.dateTaken) ? formatDateDMY(clean(cert.dateTaken)) : "",
      clean(cert.issuingBody),
    ].filter(Boolean);
    if (parts.length > 0) rows.push({ label: clean(cert.examName) || "English test", value: parts.join(" · ") });
  }
  for (const x of data.languageExams ?? []) {
    const parts = [
      clean(x.overallScore) ? `Overall ${clean(x.overallScore)}` : "",
      joinNonEmpty(
        [
          clean(x.listening) ? `Listening ${clean(x.listening)}` : "",
          clean(x.reading) ? `Reading ${clean(x.reading)}` : "",
          clean(x.writing) ? `Writing ${clean(x.writing)}` : "",
          clean(x.speaking) ? `Speaking ${clean(x.speaking)}` : "",
        ],
        ", "
      ),
      clean(x.examDate) ? formatDateDMY(clean(x.examDate)) : "",
      clean(x.issuingOrganisation),
    ].filter(Boolean);
    const label = joinNonEmpty([x.examName, x.language], " – ");
    if (label && parts.length > 0) rows.push({ label, value: parts.join(" · ") });
  }
  return rows;
}

// ── Section order ─────────────────────────────────────────────────────────────

function resolveOrder(data: DocumentData): string[] {
  const hasOrder = Array.isArray(data.sectionOrder) && data.sectionOrder.length > 0;
  let order = hasOrder ? [...(data.sectionOrder as string[])] : [...ALL_MOVABLE_SECTION_IDS];
  // Employment was added after the original order was saved: keep it next to internships.
  if (!order.includes("employment")) {
    const at = order.indexOf("internships");
    if (at >= 0) order.splice(at, 0, "employment");
    else order.push("employment");
  }
  for (const id of ALL_MOVABLE_SECTION_IDS) if (!order.includes(id)) order.push(id);
  const hidden = data.meta?.hiddenSections ?? [];
  order = order.filter((id) => !hidden.includes(id));
  return order;
}

// ── Model ─────────────────────────────────────────────────────────────────────

export function buildSimpleCvModel(input: DocumentData): SimpleCvModel {
  const data = applyHiddenSections(input);
  const { contact, links } = buildContact(data);
  const split = (data.meta?.schemaVersion ?? 1) >= 2;
  const sections: SimpleCvSection[] = [];

  const entries = (id: string, title: string, list: Array<SimpleCvEntry | null>) => {
    const filled = dropRedundantEntries(list.filter((e): e is SimpleCvEntry => e !== null));
    if (filled.length > 0) sections.push({ id, title, kind: "entries", entries: filled });
  };

  const customById = new Map((data.customSections ?? []).map((c) => [c.id, c]));
  const placedCustom = new Set<string>();
  const hiddenIds = data.meta?.hiddenSections ?? [];

  const addCustom = (id: string) => {
    const key = id.replace(/^custom_/, "");
    const c = customById.get(key);
    if (!c || placedCustom.has(c.id) || hiddenIds.includes(`custom:${c.title}`)) return;
    placedCustom.add(c.id);
    const lines = toLines(joinOrphanBullets(c.content));
    if (lines.length > 0) sections.push({ id: `custom_${c.id}`, title: clean(c.title) || "Additional information", kind: "text", lines });
  };

  for (const id of resolveOrder(data)) {
    switch (id) {
      case "aboutMe": {
        const lines = toLines(data.aboutMe);
        if (lines.length > 0) sections.push({ id, title: "Profile", kind: "text", lines });
        break;
      }
      case "education":
        entries(id, "Education", (data.education ?? []).map(educationEntry));
        break;
      case "employment":
        entries(id, "Work Experience", (data.employment ?? []).map(workEntry));
        break;
      case "internships":
        entries(id, split ? "Internships and Training" : "Work Experience / Internships", (data.internships ?? []).map(workEntry));
        break;
      case "academicProjects":
        entries(
          id,
          "Academic Projects",
          (data.academicProjects ?? []).map((p) => {
            const title = clean(p.title);
            const body = toLines(p.description);
            if (!title && body.length === 0) return null;
            const meta: string[] = [];
            if (clean(p.skills)) meta.push(`Skills: ${clean(p.skills)}`);
            if (clean(p.link)) meta.push(clean(p.link));
            return { title, subtitle: clean(p.role), dates: clean(p.dateYear), meta, body };
          })
        );
        break;
      case "certifications":
        entries(
          id,
          "Certifications",
          (data.certifications ?? []).map((c) => {
            const title = clean(c.name);
            if (!title) return null;
            return {
              title,
              subtitle: clean(c.provider),
              dates: clean(c.completionDate),
              meta: clean(c.credentialLink) ? [clean(c.credentialLink)] : [],
              body: toLines(c.description),
            };
          })
        );
        break;
      case "academicInterests": {
        const items = (data.academicInterests ?? []).map((a) => clean(a.name)).filter(Boolean);
        if (items.length > 0) sections.push({ id, title: "Academic Interests", kind: "inline", items });
        break;
      }
      case "achievements":
        entries(
          id,
          "Achievements and Awards",
          (data.achievements ?? []).map((a) => {
            const title = clean(a.title);
            const body = toLines(a.description);
            if (!title && body.length === 0) return null;
            return { title, subtitle: clean(a.organisation), dates: clean(a.dateYear), meta: [], body };
          })
        );
        break;
      case "leadershipActivities":
        entries(
          id,
          "Leadership and Extracurricular",
          (data.leadershipActivities ?? []).map((l) => {
            const title = clean(l.activity);
            const body = toLines(l.description);
            if (!title && body.length === 0) return null;
            return {
              title,
              subtitle: clean(l.organisation),
              dates: clean(l.duration),
              meta: clean(l.impact) ? [`Impact: ${clean(l.impact)}`] : [],
              body,
            };
          })
        );
        break;
      case "volunteering":
        entries(
          id,
          "Volunteering",
          (data.volunteering ?? []).map((v) => {
            const title = clean(v.role);
            const subtitle = clean(v.organization);
            const body = toLines(v.description);
            if (!title && !subtitle && body.length === 0) return null;
            return { title, subtitle, dates: dateRange(v.startDate, v.endDate), meta: [], body };
          })
        );
        break;
      case "languages": {
        const rows = buildLanguageRows(data);
        if (rows.length > 0) sections.push({ id, title: "Languages", kind: "rows", rows });
        break;
      }
      case "englishCertificate": {
        const rows = buildExamRows(data);
        if (rows.length > 0) sections.push({ id, title: "Language Tests", kind: "rows", rows });
        break;
      }
      case "skills": {
        const items = (data.skills ?? [])
          .map((s) => joinNonEmpty([s.name, clean(s.proficiency) ? `(${clean(s.proficiency)})` : ""], " "))
          .filter(Boolean);
        if (items.length > 0) sections.push({ id, title: clean(data.skillsTitle) || "Skills", kind: "inline", items });
        break;
      }
      case "hobbies": {
        const items = (data.hobbies ?? []).map((h) => clean(h.name)).filter(Boolean);
        if (items.length > 0) sections.push({ id, title: "Interests", kind: "inline", items });
        break;
      }
      case "recommendations":
        entries(
          id,
          "References",
          (data.recommendations ?? []).map((r) => {
            const title = clean(r.recommenderName);
            const body = toLines(r.text);
            if (!title && body.length === 0) return null;
            return { title, subtitle: joinNonEmpty([r.recommenderTitle, r.organization]), dates: "", meta: [], body };
          })
        );
        break;
      case "declaration": {
        const lines = toLines(data.declaration);
        if (lines.length > 0) sections.push({ id, title: "Declaration", kind: "text", lines });
        break;
      }
      default:
        addCustom(id);
    }
  }
  // Custom sections the saved order does not mention still belong in the CV.
  for (const c of data.customSections ?? []) addCustom(c.id);

  return { name: clean(data.personal?.fullName), contact, links, sections };
}
