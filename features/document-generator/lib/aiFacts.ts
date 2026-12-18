import type { DocumentData } from "@/types";

/**
 * Plain list of facts already present in the CV, used as the only source for
 * "Generate About Me". No CRM payloads, contact details, passport or DOB.
 */
export function buildAboutMeFacts(data: DocumentData, programme?: { course?: string; university?: string }): string {
  const lines: string[] = [];
  for (const e of data.education ?? []) {
    const bits = [e.qualification, e.fieldOfStudy && `in ${e.fieldOfStudy}`, e.institution && `at ${e.institution}`]
      .filter(Boolean)
      .join(" ");
    if (bits) lines.push(`Education: ${bits}${e.finalGrade ? `, grade ${e.finalGrade}` : ""}`);
  }
  for (const w of data.employment ?? []) {
    if (w.role || w.company) lines.push(`Work: ${[w.role, w.company && `at ${w.company}`].filter(Boolean).join(" ")}`);
  }
  for (const i of data.internships ?? []) {
    if (i.role || i.company) lines.push(`Internship: ${[i.role, i.company && `at ${i.company}`].filter(Boolean).join(" ")}`);
  }
  for (const p of data.academicProjects ?? []) {
    if (p.title) lines.push(`Project: ${p.title}`);
  }
  const skills = (data.skills ?? []).map((s) => (typeof s === "string" ? s : (s as { name?: string }).name)).filter(Boolean);
  if (skills.length) lines.push(`Skills: ${skills.join(", ")}`);
  if (programme?.course) {
    lines.push(`Wants to study: ${programme.course}${programme.university ? ` at ${programme.university}` : ""}`);
  }
  return lines.join("\n");
}
