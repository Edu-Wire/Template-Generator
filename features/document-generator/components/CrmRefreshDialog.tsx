"use client";

import { useState } from "react";
import type { ConflictResolution, RefreshPlan } from "../lib/crmRefresh";

interface CrmRefreshDialogProps {
  plan: RefreshPlan | null;
  onApply: (resolutions: Record<string, ConflictResolution>) => void;
  onCancel: () => void;
}

/**
 * Shown when "Refresh from CRM" finds fields that changed in both the CRM and the CV.
 * Defaults to keeping the CV value; nothing is overwritten without an explicit choice.
 */
export function CrmRefreshDialog({ plan, onApply, onCancel }: CrmRefreshDialogProps) {
  const [choices, setChoices] = useState<Record<string, ConflictResolution>>({});
  if (!plan) return null;

  const choiceFor = (path: string): ConflictResolution => choices[path] ?? "keep-cv";

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label="CRM changes">
      <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">Latest CRM changes</h2>
          <p className="mt-1 text-xs text-slate-500">
            {plan.autoUpdates.length > 0 && `${plan.autoUpdates.length} untouched field(s) will update automatically. `}
            {plan.newEntries.length > 0 && `${plan.newEntries.length} new CRM entry(ies) will be added. `}
            {plan.conflicts.length > 0 && "These fields were edited in the CV and also changed in the CRM — choose which value to keep."}
          </p>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-3">
          {plan.conflicts.map((c) => (
            <fieldset key={c.path} className="rounded-xl border border-slate-200 p-3">
              <legend className="px-1 text-xs font-semibold text-slate-700">{c.label}</legend>
              <label className="flex items-start gap-2 text-xs py-1 cursor-pointer">
                <input
                  type="radio"
                  name={`conflict-${c.path}`}
                  checked={choiceFor(c.path) === "keep-cv"}
                  onChange={() => setChoices((p) => ({ ...p, [c.path]: "keep-cv" }))}
                />
                <span>
                  <span className="font-medium text-slate-800">Keep CV value</span>
                  <span className="block text-slate-600 break-words">{c.currentValue}</span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-xs py-1 cursor-pointer">
                <input
                  type="radio"
                  name={`conflict-${c.path}`}
                  checked={choiceFor(c.path) === "use-crm"}
                  onChange={() => setChoices((p) => ({ ...p, [c.path]: "use-crm" }))}
                />
                <span>
                  <span className="font-medium text-slate-800">Use CRM value</span>
                  <span className="block text-slate-600 break-words">{c.crmValue}</span>
                </span>
              </label>
            </fieldset>
          ))}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer">
            Cancel
          </button>
          <button type="button" onClick={() => onApply(choices)} className="px-3 py-1.5 text-xs rounded-lg bg-slate-900 text-white hover:bg-slate-800 cursor-pointer">
            Apply changes
          </button>
        </div>
      </div>
    </div>
  );
}
