"use client";

import { useDocumentState } from "../hooks/useDocumentState";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { Textarea } from "@/components/ui/Textarea";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { EntryCardHeader } from "./shared";
import type { WorkExperienceEntry } from "@/types";

const EMP_FIELDS: Array<[keyof WorkExperienceEntry, string, string?]> = [
  ["employmentType", "Employment type", "e.g. Full-time, Part-time, Contract"],
  ["department", "Department"],
  ["sector", "Sector / industry"],
  ["website", "Employer website", "https://"],
  ["city", "City"],
  ["country", "Country"],
];
import { AcademicSuggestInput } from "../components/domain";
import { AiAssistControl, AI_ACTIONS } from "../components/AiAssistControl";
import { HinglishRewriteControl } from "@/components/ui/HinglishRewriteControl";

export function InternshipsForm({ kind = "internships" }: { kind?: "internships" | "employment" }) {
  const state = useDocumentState();
  const { data } = state;
  const isEmployment = kind === "employment";
  const entries = (isEmployment ? data.employment : data.internships) ?? [];
  const addInternship = isEmployment ? state.addEmployment : state.addInternship;
  const updateInternship = isEmployment ? state.updateEmployment : state.updateInternship;
  const removeInternship = isEmployment ? state.removeEmployment : state.removeInternship;
  const noun = isEmployment ? "Employment" : "Internship";

  return (
    <div className="space-y-3 pt-2">
      {entries.length === 0 && (
        <EmptyState message={`No ${noun.toLowerCase()} entries yet. Click "Add ${noun}" below.`} />
      )}

      {entries.map((entry, idx) => (
        <div
          key={entry.id}
          className="bg-slate-50 rounded-xl border border-slate-200 p-4 space-y-3"
        >
          <EntryCardHeader
            index={idx}
            onRemove={() => removeInternship(entry.id)}
            listKey={kind}
            entryId={entry.id}
          />

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor={`intern-role-${entry.id}`}>{isEmployment ? "Position held" : "Role / Job Title"}</Label>
              <AcademicSuggestInput
                id={`intern-role-${entry.id}`}
                value={entry.role ?? ""}
                onChange={(val) => updateInternship(entry.id, { role: val })}
                fieldType="roles"
                placeholder="Role / Job Title"
              />
            </div>
            <div>
              <Label htmlFor={`intern-company-${entry.id}`}>{isEmployment ? "Employer" : "Company / Organisation"}</Label>
              <Input
                id={`intern-company-${entry.id}`}
                value={entry.company ?? ""}
                onChange={(e) =>
                  updateInternship(entry.id, { company: e.target.value })
                }
                placeholder="e.g. Deloitte, KPMG"
              />
            </div>
          </div>

          <div>
            <Label htmlFor={`intern-loc-${entry.id}`}>Location (optional)</Label>
            <Input
              id={`intern-loc-${entry.id}`}
              value={entry.location ?? ""}
              onChange={(e) =>
                updateInternship(entry.id, { location: e.target.value })
              }
              placeholder="e.g. Mumbai, India / Remote"
            />
          </div>


          {isEmployment && (
            <>
              <div className="grid grid-cols-2 gap-3">
                {EMP_FIELDS.map(([key, label, placeholder]) => (
                  <div key={key}>
                    <Label htmlFor={`emp-${key}-${entry.id}`}>{label}</Label>
                    <Input
                      id={`emp-${key}-${entry.id}`}
                      value={((entry as WorkExperienceEntry)[key] as string | undefined) ?? ""}
                      onChange={(e) =>
                        updateInternship(entry.id, { [key]: e.target.value } as Partial<WorkExperienceEntry>)
                      }
                      placeholder={placeholder}
                    />
                  </div>
                ))}
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={!!(entry as WorkExperienceEntry).currentlyWorking}
                  onChange={(e) =>
                    updateInternship(entry.id, {
                      currentlyWorking: e.target.checked,
                      ...(e.target.checked ? { endDate: "" } : {}),
                    } as Partial<WorkExperienceEntry>)
                  }
                />
                I currently work here
              </label>
            </>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor={`intern-start-${entry.id}`}>Start Date</Label>
              <Input
                id={`intern-start-${entry.id}`}
                type="date"
                value={entry.startDate ?? ""}
                onChange={(e) =>
                  updateInternship(entry.id, { startDate: e.target.value })
                }
              />
            </div>
            <div>
              <Label htmlFor={`intern-end-${entry.id}`}>End Date</Label>
              <Input
                id={`intern-end-${entry.id}`}
                type="date"
                disabled={isEmployment && !!(entry as WorkExperienceEntry).currentlyWorking}
                value={entry.endDate ?? ""}
                onChange={(e) =>
                  updateInternship(entry.id, { endDate: e.target.value })
                }
              />
            </div>
          </div>

          <div>
            <Label htmlFor={`intern-desc-${entry.id}`}>
              Responsibilities & Key Contributions
            </Label>
            <Textarea
              id={`intern-desc-${entry.id}`}
              rows={8}
              className="min-h-[180px] resize-y"
              value={entry.description ?? ""}
              onChange={(e) =>
                updateInternship(entry.id, { description: e.target.value })
              }
              placeholder="Tasks, projects delivered, tools utilised, measurable outcomes…"
            />
            <HinglishRewriteControl
              value={entry.description ?? ""}
              onApply={(newText) =>
                updateInternship(entry.id, { description: newText })
              }
              fieldName={`internship_desc_${entry.id}`}
            />
            <AiAssistControl
              fieldName={`${kind}_desc_${entry.id}`}
              value={entry.description ?? ""}
              onApply={(text) => updateInternship(entry.id, { description: text })}
              actions={[AI_ACTIONS.responsibilities, AI_ACTIONS.improve, AI_ACTIONS.grammar]}
            />
          </div>
        </div>
      ))}

      <Button
        variant="outline"
        size="sm"
        onClick={addInternship}
        className="w-full"
      >
        + Add {noun} Entry
      </Button>
    </div>
  );
}
