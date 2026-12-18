"use client";

import { useDocumentState } from "../hooks/useDocumentState";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { EntryCardHeader, StringListField } from "./shared";
import type { LanguageEntry } from "@/types";

const CEFR_OPTIONS = ["", "A1", "A2", "B1", "B2", "C1", "C2"];

const SKILLS: Array<[keyof LanguageEntry, string]> = [
  ["listening", "Listening"],
  ["reading", "Reading"],
  ["spokenInteraction", "Spoken interaction"],
  ["spokenProduction", "Spoken production"],
  ["writing", "Writing"],
];

/** Splits the legacy comma-separated mother tongue string into a list. */
function legacyMotherTongues(raw?: string): string[] {
  return (raw ?? "").split(/[,;/]/).map((v) => v.trim()).filter(Boolean);
}

export function LanguagesForm() {
  const { data, setMotherTongues, addLanguage, updateLanguage, removeLanguage } = useDocumentState();
  const motherTongues = data.motherTongues ?? legacyMotherTongues(data.motherTongue);
  const languages = data.languages ?? [];

  return (
    <div className="space-y-5 pt-2">
      <div className="bg-slate-50/80 rounded-xl border border-slate-200/80 p-4 space-y-3">
        <StringListField
          id="mother-tongue"
          label="Mother tongue(s)"
          values={motherTongues}
          onChange={setMotherTongues}
          placeholder="e.g. Hindi"
          addLabel="Add mother tongue"
        />
        <p className="text-xs text-slate-500 leading-relaxed">
          Only enter languages the candidate has confirmed. Nothing is assumed from nationality or location.
        </p>
      </div>

      <div className="space-y-3">
        <h3 className="text-xs font-semibold text-slate-700">Other languages (CEFR self-assessment)</h3>
        {languages.length === 0 && <EmptyState message='No other languages yet. Click "Add language" below.' />}
        {languages.map((entry, idx) => (
          <div key={entry.id} className="bg-slate-50 rounded-xl border border-slate-200 p-4 space-y-3">
            <EntryCardHeader index={idx} onRemove={() => removeLanguage(entry.id)} />
            <div>
              <Label htmlFor={`lang-name-${entry.id}`}>Language</Label>
              <Input
                id={`lang-name-${entry.id}`}
                value={entry.language ?? ""}
                onChange={(e) => updateLanguage(entry.id, { language: e.target.value })}
                placeholder="e.g. English"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              {SKILLS.map(([key, label]) => (
                <div key={key}>
                  <Label htmlFor={`lang-${key}-${entry.id}`}>{label}</Label>
                  <select
                    id={`lang-${key}-${entry.id}`}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800"
                    value={(entry[key] as string | undefined) ?? ""}
                    onChange={(e) => updateLanguage(entry.id, { [key]: e.target.value } as Partial<LanguageEntry>)}
                  >
                    {CEFR_OPTIONS.map((o) => (
                      <option key={o} value={o}>
                        {o || "Unspecified"}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>
        ))}
        <Button variant="outline" size="sm" onClick={addLanguage} className="w-full">
          + Add language
        </Button>
      </div>
    </div>
  );
}
