import type { CvTemplateId, DocumentData } from "@/types";

/** Absent / unknown = Europass, so every CV saved before templates existed renders as before. */
export function resolveCvTemplate(data: Pick<DocumentData, "meta"> | undefined): CvTemplateId {
  return data?.meta?.template === "simple" ? "simple" : "europass";
}

export const CV_TEMPLATE_LABELS: Record<CvTemplateId, string> = {
  europass: "Europass",
  simple: "Simple",
};

