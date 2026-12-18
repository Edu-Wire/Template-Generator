"use client";

import { useDocumentState } from "../hooks/useDocumentState";
import { Label } from "@/components/ui/Label";
import { Textarea } from "@/components/ui/Textarea";
import { DEFAULT_DECLARATION } from "@/lib/export/prepareExportData";

export function DeclarationForm() {
  const { data, setDeclaration } = useDocumentState();

  return (
    <div className="space-y-3 pt-2">
      <Label htmlFor="declaration-text">Declaration statement</Label>
      <Textarea
        id="declaration-text"
        rows={6}
        className="min-h-[140px] resize-y"
        value={data.declaration ?? ""}
        onChange={(e) => setDeclaration(e.target.value)}
        placeholder={DEFAULT_DECLARATION}
      />
      <p className="text-[11px] text-slate-400">
        The declaration is always included in the CV. If you leave this empty, the standard
        statement above is printed.
      </p>
    </div>
  );
}
