# Euro CV Builder: integration notes

## Data flow
CRM → `/api/student/[id]` (session + per-student ACL) → `CrmSnapshot` → `mapCrmToNormalizedStudent` → `mapNormalizedToResume` → `DocumentData` → editor forms + Europass preview → drafts (localStorage + MongoDB via `/api/resume/drafts`) → PDF (client) / DOCX (`/api/export/docx`).
Editing a CV never writes back to the CRM.

## Launching from the CRM
Use the existing launch contract in [crm-auth-contract.md](./crm-auth-contract.md):

```
GET /api/auth/launch?token=<crm-token>&next=/resume-builder?studentId=<studentId>
```

`studentId` is the CRM student id. The app fetches the student server-side and auto-populates the CV. `next` must be a same-origin path. `?program=<id>` is not required; applications are chosen in the editor, and each (student, application) pair has its own draft.

## CRM fields with no source (left empty, never invented)
- Mother tongue(s), other languages and CEFR levels (CEFR is never derived from IELTS/other scores)
- Skills, hobbies and interests, declaration
- Photo (unless supplied by the CRM)
- EQF level, credits and credit type (only shown if the CRM or user supplies them)
- Digital skills, driving licence
- Certifications and achievements only when the CRM carries them

These stay editable and are persisted when the counsellor fills them in.

## CRM field coverage (mapped)
Personal: name, DOB, place/country of birth, nationality + extra citizenships, email + alternate email, phone, address (structured when available), passport (only printed if opted in). Education (multiple entries, with grade/percentage/CGPA where present), employment and internships (separate sections, `schemaVersion >= 2`), primary English test and other language tests, applied programme/university context.

## Access control
- Every API route requires a session (`proxy.ts` plus `requireSession`).
- Student access is enforced per student id (`canAccessStudent`); stored records (drafts, imports) follow `canAccessRecord` / `accessibleRecordsFilter`.
- Sample (fictional) students are open to any authenticated operator by design and are only offered in the UI outside production, or when `NEXT_PUBLIC_ENABLE_SAMPLE_STUDENTS=true`.

## No tenant isolation
The app enforces **operator-to-student** access only. It has no tenant concept: CRM data carries a `tenant_id`, but nothing here checks or filters on it, and there are no tests for cross-tenant access. Cross-tenant protection must therefore not be assumed; it depends entirely on the CRM issuing tokens whose `allowedStudentIds` contain only students that operator may see. Implementing tenant scoping would require the CRM to put a tenant claim in the verify response, plus filters and tests in the app.

## Legacy compatibility
Documents without `meta.schemaVersion` keep the combined "WORK EXPERIENCE / INTERNSHIPS" layout and are never reclassified.

## Export pipeline and privacy
- **One transformation for every output.** `prepareExportData()` (`lib/export/prepareExportData.ts`) is applied to the live preview, the PDF, the DOCX route and the flat-section export. It removes hidden sections (content, section order), blanks the passport/ID number unless the counsellor opted in (legacy documents keep their previous behaviour), and strips editor-only bookkeeping (`crmBaseline`, `fieldSource`, `hiddenSections`, student/application ids).
- **Standard PDFs embed no CV data.** The PDF metadata contains only title, author (the name printed on the CV), keywords and creator.
- **Editable PDF is an explicit, disclosed option** ("Download editable PDF…" in the More menu, with a confirmation). It embeds the structured CV in the PDF `Subject` so the importer can read it, but the payload still goes through `prepareExportData(…, "embed")`: hidden sections and unprinted sensitive fields are not included. Older PDFs that already contain embedded data remain importable.
- **Editable drafts** live in MongoDB (`/api/resume/drafts`) and are unaffected.
- **DOCX** is available from the CV builder ("Download Word (.docx)") and from the dashboard. Both go through `/api/export/docx`, which re-applies the same transformation server-side, so a client cannot export hidden sections by omission.
- The flat dashboard text carries the new fields in a lossless, parseable form (`lib/export/cvSectionText.ts`): education extras, employment details, mother tongues, per-skill CEFR, and other language examinations. The English certificate is never defaulted (no invented exam name or score).

## Applications (programmes)
Each (student, application) pair has its own draft. Switching applications saves the current one first and verifies the save; on failure the editor is left untouched and the counsellor chooses Retry, Discard and switch, or Stay. The destination's own draft is restored, otherwise a fresh CV is built from the CRM. Nothing (About Me, AI text, hidden sections, edits) is carried across. Stale save responses and superseded switches are ignored (`features/document-generator/lib/applicationSwitch.ts`).

## Tenant isolation: unresolved requirement
Unchanged and still unresolved: the app checks operator-to-student access only. To get tenant isolation the CRM must (1) put a tenant claim in the verify response / signed session, (2) every student fetch, draft, document and export route must compare the student's `tenant_id` with that claim, and (3) list/filter endpoints must add the tenant to their Mongo filter. None of this exists or is tested, so do not describe the app as tenant-isolated.

## Simple CV template

A plain one-column CV layout (no Europass branding, no photo) that shares all CV data, forms, CRM
auto-fill, drafts, hidden sections and AI assistance with the Europass CV.

- **Selection:** `meta.template` (`"europass" | "simple"`). Absent/unknown means Europass, so every CV
  saved before this existed renders exactly as before. Switch layouts with the Europass/Simple toggle
  in the builder header, or start one from the dashboard's "Simple CV" card
  (`/resume-builder?template=simple`). Switching changes presentation only — content is untouched.
  A CRM load or application switch replaces content but keeps the chosen layout; restoring a saved
  draft adopts that draft's layout.
- **One model, three outputs:** `templates/simple/buildSimpleCvModel.ts` turns `DocumentData` into a
  display model. The on-screen template (`SimpleCvTemplate`), the PDF (a capture of that template via
  `[data-pdf-page]`) and the DOCX (`lib/export/simpleCvDocx.ts`, used by `/api/export/docx` when
  `cvData.meta.template === "simple"`) all render that model, so they cannot disagree.
- **Defaults:** no photo, nationality, date of birth or gender. The passport/ID number prints only when
  the counsellor opted in (`includeIdentityDocumentInExport`). Nothing is derived or invented (no CEFR
  from IELTS, no default exam names or scores). Hidden sections are removed, as in every export.
- **Not shown in the simple layout:** test report form / certificate reference numbers.
- **Editing:** through the form editor with live preview. Click-to-edit directly on the page ("Inline"
  view) is Europass-only; in the simple layout that view shows the read-only page.
- **Dashboard (`/`) editor:** unchanged and still Europass-only.

### Simple CV themes

`meta.theme` selects one of five looks (Classic, Modern, Elegant, Minimal, Compact); absent or unknown
means Classic. The token table in `templates/simple/themes.ts` drives the on-screen page (CSS variables),
the PDF (a capture of that page) and the Word export, so a theme looks the same everywhere and never
changes the words. The theme picker shows only while the Simple layout is selected, and the choice is
kept across CRM loads/refreshes and restored with a saved draft.

Display-level de-duplication in the simple layout: CRM education text that merely recaps printed fields
("Address: … | Final grade: … | Backlogs: …") is folded into short facts without repeating what is
already shown, and entries identical in every printed field are shown once. Stored data is never changed.

### Duplicate education records from the CRM

The CRM can hold one school record twice (a poorer copy with a missing school or a differently written
grade such as "70.00%/100" vs "70.00%/Percentage"). When a CV is built from CRM data,
`features/document-generator/utils/educationDedupe.ts` hides a row only when another row already says
everything it says (same end date and grade number, same or empty school, a bare "Grade 12th" row
covered by the fuller one). Rows that differ in any real fact are all kept. The CRM record is never
modified; CVs already saved keep their rows (CRM refresh matches rows by id, so nothing conflicts).
This applies to both the Europass and Simple layouts.
