"use client";

import type { ComponentProps } from "react";
import { EuropassTemplate } from "@/templates/europass/EuropassTemplate";
import { SimpleCvTemplate } from "@/templates/simple/SimpleCvTemplate";
import { resolveCvTemplate } from "@/templates/cvTemplate";

/** Renders the CV with whichever layout the document selected. */
export function CvTemplateRenderer(props: ComponentProps<typeof EuropassTemplate>) {
  if (resolveCvTemplate(props.data) === "simple") {
    return <SimpleCvTemplate data={props.data} isInteractive={props.isInteractive} />;
  }
  return <EuropassTemplate {...props} />;
}
