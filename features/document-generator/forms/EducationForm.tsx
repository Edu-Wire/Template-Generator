"use client";

import { useDocumentState } from "../hooks/useDocumentState";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { Textarea } from "@/components/ui/Textarea";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { EntryCardHeader } from "./shared";
import { AiAssistControl, AI_ACTIONS } from "../components/AiAssistControl";
import type { EducationEntry } from "@/types";

const EDU_EXTRA_FIELDS: Array<[keyof EducationEntry, string, string?]> = [
  ["specialisation", "Specialisation"],
  ["educationLevel", "Education level"],
  ["mainSubjects", "Main subjects"],
  ["thesisTitle", "Thesis title"],
  ["percentage", "Percentage"],
  ["cgpa", "CGPA"],
  ["cgpaScale", "CGPA scale", "e.g. 10"],
  ["eqfLevel", "EQF level (only if documented)"],
  ["credits", "Credits"],
  ["creditType", "Credit type", "e.g. ECTS"],
  ["city", "City"],
  ["country", "Country"],
  ["supportingLink", "Supporting link"],
];

export function EducationForm() {
  const { data, addEducation, updateEducation, removeEducation } =
    useDocumentState();
  const entries = data.education ?? [];

  return (
    <div className="space-y-3 pt-2">
      {entries.length === 0 && (
        <EmptyState message='No education entries yet. Click "Add Entry" below.' />
      )}

      {entries.map((entry, idx) => (
        <div
          key={entry.id}
          className="bg-slate-50 rounded-xl border border-slate-200 p-4 space-y-3"
        >
          <EntryCardHeader
            index={idx}
            onRemove={() => removeEducation(entry.id)}
            listKey="education"
            entryId={entry.id}
          />

          <div>
            <Label htmlFor={`edu-institution-${entry.id}`}>Institution</Label>
            <Input
              id={`edu-institution-${entry.id}`}
              value={entry.institution ?? ""}
              onChange={(e) =>
                updateEducation(entry.id, { institution: e.target.value })
              }
              placeholder="University / School name"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor={`edu-qual-${entry.id}`}>Qualification</Label>
              <Input
                id={`edu-qual-${entry.id}`}
                value={entry.qualification ?? ""}
                onChange={(e) =>
                  updateEducation(entry.id, { qualification: e.target.value })
                }
                placeholder="e.g. BSc, A-Levels"
              />
            </div>
            <div>
              <Label htmlFor={`edu-field-${entry.id}`}>Field of Study</Label>
              <Input
                id={`edu-field-${entry.id}`}
                value={entry.fieldOfStudy ?? ""}
                onChange={(e) =>
                  updateEducation(entry.id, { fieldOfStudy: e.target.value })
                }
                placeholder="e.g. Computer Science"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor={`edu-start-${entry.id}`}>Start Date</Label>
              <Input
                id={`edu-start-${entry.id}`}
                type="date"
                value={entry.startDate ?? ""}
                onChange={(e) =>
                  updateEducation(entry.id, { startDate: e.target.value })
                }
              />
            </div>
            <div>
              <Label htmlFor={`edu-end-${entry.id}`}>End Date</Label>
              <Input
                id={`edu-end-${entry.id}`}
                type="date"
                disabled={!!entry.currentlyStudying}
                value={entry.endDate ?? ""}
                onChange={(e) =>
                  updateEducation(entry.id, { endDate: e.target.value })
                }
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor={`edu-addr-${entry.id}`}>Address / Location</Label>
              <Input
                id={`edu-addr-${entry.id}`}
                value={entry.address ?? ""}
                onChange={(e) =>
                  updateEducation(entry.id, { address: e.target.value })
                }
                placeholder="e.g. Ghaziabad, India"
              />
            </div>
            <div>
              <Label htmlFor={`edu-web-${entry.id}`}>Website URL</Label>
              <Input
                id={`edu-web-${entry.id}`}
                value={entry.website ?? ""}
                onChange={(e) =>
                  updateEducation(entry.id, { website: e.target.value })
                }
                placeholder="e.g. https://www.kdbpublicschool.com"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor={`edu-grade-${entry.id}`}>Final Grade</Label>
              <Input
                id={`edu-grade-${entry.id}`}
                value={entry.finalGrade ?? ""}
                onChange={(e) =>
                  updateEducation(entry.id, { finalGrade: e.target.value })
                }
                placeholder="e.g. 93.80%/100"
              />
            </div>
          </div>


          <details className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <summary className="cursor-pointer text-xs font-semibold text-slate-600">
              Additional education information
            </summary>
            <div className="grid grid-cols-2 gap-3 pt-3">
              {EDU_EXTRA_FIELDS.map(([key, label, placeholder]) => (
                <div key={key}>
                  <Label htmlFor={`edu-${key}-${entry.id}`}>{label}</Label>
                  <Input
                    id={`edu-${key}-${entry.id}`}
                    value={(entry[key] as string | undefined) ?? ""}
                    onChange={(e) =>
                      updateEducation(entry.id, { [key]: e.target.value } as Partial<EducationEntry>)
                    }
                    placeholder={placeholder}
                  />
                </div>
              ))}
              <label className="col-span-2 flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={!!entry.currentlyStudying}
                  onChange={(e) =>
                    updateEducation(entry.id, {
                      currentlyStudying: e.target.checked,
                      ...(e.target.checked ? { endDate: "" } : {}),
                    })
                  }
                />
                Currently studying here
              </label>
            </div>
          </details>

          <div>
            <Label htmlFor={`edu-desc-${entry.id}`}>Description</Label>
            <Textarea
              id={`edu-desc-${entry.id}`}
              rows={6}
              className="min-h-[140px] resize-y"
              value={entry.description ?? ""}
              onChange={(e) =>
                updateEducation(entry.id, { description: e.target.value })
              }
              placeholder="Key achievements, grades, activities…"
            />
            <AiAssistControl
              fieldName={`education_desc_${entry.id}`}
              value={entry.description ?? ""}
              onApply={(text) => updateEducation(entry.id, { description: text })}
              actions={[AI_ACTIONS.improve, AI_ACTIONS.grammar]}
            />
          </div>
        </div>
      ))}

      <Button variant="outline" size="sm" onClick={addEducation} className="w-full">
        + Add Education Entry
      </Button>
    </div>
  );
}
