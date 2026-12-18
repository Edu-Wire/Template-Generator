"use client";

import { useDocumentState } from "../hooks/useDocumentState";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { Button } from "@/components/ui/Button";
import { EntryCardHeader } from "./shared";
import type { LanguageExam } from "@/types";

const FIELDS: Array<[keyof LanguageExam, string, string?]> = [
  ["examName", "Examination", "e.g. TOEFL iBT, PTE Academic"],
  ["overallScore", "Overall score"],
  ["listening", "Listening"],
  ["reading", "Reading"],
  ["writing", "Writing"],
  ["speaking", "Speaking"],
  ["issuingOrganisation", "Issuing organisation"],
  ["certificateReference", "Certificate / TRF reference"],
];

/** Additional language examinations beyond the primary certificate. CEFR is never derived from scores. */
export function LanguageExamsEditor() {
  const { data, addLanguageExam, updateLanguageExam, removeLanguageExam } = useDocumentState();
  const exams = data.languageExams ?? [];
  return (
    <div className="space-y-3 pt-4">
      <h3 className="text-xs font-semibold text-slate-700">Other language examinations</h3>
      {exams.map((exam, idx) => (
        <div key={exam.id} className="bg-slate-50 rounded-xl border border-slate-200 p-4 space-y-3">
          <EntryCardHeader index={idx} onRemove={() => removeLanguageExam(exam.id)} listKey="languageExams" entryId={exam.id} />
          <div className="grid grid-cols-2 gap-3">
            {FIELDS.map(([key, label, placeholder]) => (
              <div key={key}>
                <Label htmlFor={`exam-${key}-${exam.id}`}>{label}</Label>
                <Input
                  id={`exam-${key}-${exam.id}`}
                  value={(exam[key] as string | undefined) ?? ""}
                  placeholder={placeholder}
                  onChange={(e) => updateLanguageExam(exam.id, { [key]: e.target.value } as Partial<LanguageExam>)}
                />
              </div>
            ))}
            <div>
              <Label htmlFor={`exam-date-${exam.id}`}>Examination date</Label>
              <Input
                id={`exam-date-${exam.id}`}
                type="date"
                value={exam.examDate ?? ""}
                onChange={(e) => updateLanguageExam(exam.id, { examDate: e.target.value })}
              />
            </div>
          </div>
        </div>
      ))}
      <Button variant="outline" size="sm" onClick={addLanguageExam} className="w-full">
        + Add language examination
      </Button>
    </div>
  );
}
