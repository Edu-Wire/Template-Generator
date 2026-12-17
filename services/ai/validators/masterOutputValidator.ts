/**
 * services/ai/validators/masterOutputValidator.ts
 *
 * Deterministic checks for documents written from the master prompt:
 *  - no hyphen or dash anywhere (hard rule 10), fixed in code by removeDashes()
 *  - no leftover placeholders or NOT_PROVIDED text (hard rule 2)
 *  - no passport, date of birth, Aadhaar, PAN or parent contact (hard rule 4)
 *  - no ITR or Form 16 (hard rule 5)
 *  - no contact details outside the cover letter signature block (hard rule 4)
 *  - money wording outside VISA_SOP is only a warning (hard rule 5, heuristic)
 */

import { DOCUMENT_TYPES } from "../config/documentTypes";
import type { CanonicalDocumentData } from "../documents/canonicalDocument";

export interface MasterOutputIssue {
  type:
    | "DASH"
    | "PLACEHOLDER"
    | "IDENTIFIER"
    | "ITR_OR_FORM16"
    | "CONTACT_OUTSIDE_COVER_LETTER"
    | "MONEY_OUTSIDE_VISA";
  matchedText: string;
  message: string;
  /** Blocking issues stop the document if a repair pass does not remove them. */
  blocking: boolean;
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** Runs `fn` on text with e-mail addresses protected, so their hyphens and dots survive. */
function withEmailsProtected(text: string, fn: (t: string) => string): string {
  const emails: string[] = [];
  const masked = text.replace(EMAIL_RE, (m) => {
    emails.push(m);
    return `\u0001${emails.length - 1}\u0001`;
  });
  return fn(masked).replace(/\u0001(\d+)\u0001/g, (_m, i: string) => emails[Number(i)] ?? "");
}

/**
 * Removes every hyphen and dash, the way a writer would rephrase it:
 * "long-term" becomes "long term", "2019-2023" becomes "2019 to 2023", an em dash becomes a comma.
 * E-mail addresses are left untouched.
 */
export function removeDashes(text: string): string {
  return withEmailsProtected(text, (t) =>
    t
      // Bullet markers at the start of a line.
      .replace(/^[ \t]*[-–—•][ \t]+/gm, "")
      // Year ranges.
      .replace(/\b((?:19|20)\d{2})\s*[-–—]\s*((?:19|20)\d{2})\b/g, "$1 to $2")
      // Spaced or em and en dashes act as a pause.
      .replace(/\s*[–—]\s*/g, ", ")
      .replace(/\s+-\s+/g, ", ")
      // Joined words and numbers.
      .replace(/([A-Za-z0-9])-(?=[A-Za-z0-9])/g, "$1 ")
      // Anything left over (for example a trailing hyphen).
      .replace(/[-‐‑‒]/g, " ")
      .replace(/,\s*,/g, ",")
      .replace(/[ \t]{2,}/g, " ")
  );
}

function dobVariants(dob: string | undefined): string[] {
  if (!dob) return [];
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return [dob];
  const day = d.getUTCDate();
  const month = d.getUTCMonth();
  const year = d.getUTCFullYear();
  const pad = (n: number) => String(n).padStart(2, "0");
  const long = new Date(Date.UTC(2000, month, 1)).toLocaleString("en-GB", {
    month: "long",
    timeZone: "UTC",
  });
  return [
    dob.slice(0, 10),
    `${pad(day)}/${pad(month + 1)}/${year}`,
    `${pad(day)}-${pad(month + 1)}-${year}`,
    `${day} ${long} ${year}`,
    `${long} ${day}, ${year}`,
  ];
}

function digitsOnly(s: string | undefined): string {
  return (s ?? "").replace(/\D/g, "");
}

export function validateMasterOutput(
  text: string,
  data: CanonicalDocumentData
): MasterOutputIssue[] {
  const issues: MasterOutputIssue[] = [];
  const type = data.documentType;
  const isCover = type === DOCUMENT_TYPES.COVER_LETTER;
  const isVisaSop = type === DOCUMENT_TYPES.VISA_SOP;
  const lower = text.toLowerCase();

  // Hard rule 10: no hyphen or dash (e-mail addresses are exempt).
  const withoutEmails = text.replace(EMAIL_RE, "");
  const dash = withoutEmails.match(/[-‐‑‒–—]/);
  if (dash) {
    issues.push({
      type: "DASH",
      matchedText: dash[0],
      message: "The output contains a hyphen or dash.",
      blocking: false,
    });
  }

  // Hard rule 2: no placeholders or "not provided" text.
  const placeholder = text.match(/\{\{|\}\}|NOT_PROVIDED|\bN\/A\b/);
  if (placeholder) {
    issues.push({
      type: "PLACEHOLDER",
      matchedText: placeholder[0],
      message: `Leftover placeholder text "${placeholder[0]}" in the output.`,
      blocking: true,
    });
  }

  // Hard rule 4: personal identifiers.
  const passport = data.applicant.passportNumber?.trim();
  if (passport && passport.length >= 6 && lower.includes(passport.toLowerCase())) {
    issues.push({
      type: "IDENTIFIER",
      matchedText: passport,
      message: "The passport number appears in the output.",
      blocking: true,
    });
  }
  for (const variant of dobVariants(data.applicant.dateOfBirth)) {
    if (variant && lower.includes(variant.toLowerCase())) {
      issues.push({
        type: "IDENTIFIER",
        matchedText: variant,
        message: "The date of birth appears in the output.",
        blocking: true,
      });
      break;
    }
  }
  const ownPhone = digitsOnly(data.applicant.phone);
  const aadhaar = Array.from(text.matchAll(/\b\d{4}\s\d{4}\s\d{4}\b|\b\d{12}\b/g)).find(
    // A phone number written with its country code also has 12 digits.
    (m) => !(ownPhone && ownPhone.includes(digitsOnly(m[0])))
  );
  if (aadhaar) {
    issues.push({
      type: "IDENTIFIER",
      matchedText: aadhaar[0],
      message: "A 12 digit number that looks like an Aadhaar number appears in the output.",
      blocking: true,
    });
  }
  const pan = text.match(/\b[A-Z]{5}\d{4}[A-Z]\b/);
  if (pan) {
    issues.push({
      type: "IDENTIFIER",
      matchedText: pan[0],
      message: "A value that looks like a PAN appears in the output.",
      blocking: true,
    });
  }
  const parentPhone = digitsOnly(data.family.father?.phone);
  if (parentPhone.length >= 8 && digitsOnly(text).includes(parentPhone)) {
    issues.push({
      type: "IDENTIFIER",
      matchedText: parentPhone,
      message: "A parent phone number appears in the output.",
      blocking: true,
    });
  }

  // Hard rule 5: never name ITR or Form 16.
  const itr = text.match(/\b(?:ITR|Form\s*16)\b/i);
  if (itr) {
    issues.push({
      type: "ITR_OR_FORM16",
      matchedText: itr[0],
      message: `"${itr[0]}" must not be named in the document.`,
      blocking: true,
    });
  }

  // Hard rule 4: contact details belong in the cover letter signature block only.
  if (!isCover) {
    const email = data.applicant.email?.trim();
    const phone = digitsOnly(data.applicant.phone);
    if (email && lower.includes(email.toLowerCase())) {
      issues.push({
        type: "CONTACT_OUTSIDE_COVER_LETTER",
        matchedText: email,
        message: "The applicant email appears outside a cover letter.",
        blocking: true,
      });
    } else if (phone.length >= 8 && digitsOnly(text).includes(phone)) {
      issues.push({
        type: "CONTACT_OUTSIDE_COVER_LETTER",
        matchedText: phone,
        message: "The applicant phone number appears outside a cover letter.",
        blocking: true,
      });
    }
  }

  // Hard rule 5: money wording outside a visa document (heuristic, warning only).
  if (!isVisaSop) {
    const visaCover = isCover && data.masterExtras?.audience === "visa";
    const money = text.match(
      /\b(?:education loan|loan|savings|GIC|annual income|family income|bank balance|bank statements?)\b/i
    );
    if (money && !visaCover) {
      issues.push({
        type: "MONEY_OUTSIDE_VISA",
        matchedText: money[0],
        message: `Money wording ("${money[0]}") appears in a document that should not discuss finance.`,
        blocking: false,
      });
    }
  }

  return issues;
}

/** Issues that must be repaired (everything except dashes, which removeDashes() handles). */
export function repairableIssues(issues: MasterOutputIssue[]): MasterOutputIssue[] {
  return issues.filter((i) => i.type !== "DASH" && i.blocking);
}
