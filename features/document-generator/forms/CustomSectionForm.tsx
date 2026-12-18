"use client";

import { useDocumentState } from "../hooks/useDocumentState";
import { findCustomSection } from "../lib/customSections";
import { registerCustomSectionTitle } from "@/features/dashboard/utils/documentStudioSync";
import { Label } from "@/components/ui/Label";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";

/** Editor for a user-defined section: the user picks both the title and the text. */
export function CustomSectionForm({ sectionId }: { sectionId: string }) {
  const { data, updateCustomSection } = useDocumentState();
  const section = findCustomSection(data, sectionId);

  if (!section) {
    return <p className="text-xs text-slate-500">This section no longer exists.</p>;
  }

  return (
    <div className="space-y-4 pt-2">
      <div className="space-y-1.5">
        <Label htmlFor={`custom-title-${section.id}`}>Section title</Label>
        <Input
          id={`custom-title-${section.id}`}
          maxLength={60}
          value={section.title}
          onChange={(e) => {
            // Keep standard-keyword titles (e.g. "Volunteer Work") as custom when re-parsed.
            registerCustomSectionTitle(e.target.value);
            updateCustomSection(section.id, { title: e.target.value });
          }}
          placeholder="e.g. Publications, Projects, References"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`custom-content-${section.id}`}>Content</Label>
        <Textarea
          id={`custom-content-${section.id}`}
          rows={8}
          className="min-h-[180px] resize-y"
          value={section.content}
          onChange={(e) => updateCustomSection(section.id, { content: e.target.value })}
          placeholder="Write anything you want shown under this title. Use a new line for each point."
        />
        <p className="text-[11px] text-slate-400">
          Each line appears as its own line in the CV. The section is shown once it has content.
        </p>
      </div>
    </div>
  );
}
