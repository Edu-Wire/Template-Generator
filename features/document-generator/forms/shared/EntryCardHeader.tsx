"use client";

import { Button } from "@/components/ui/Button";
import { useDocumentState } from "../../hooks/useDocumentState";

interface EntryCardHeaderProps {
  index: number;
  onRemove: () => void;
  /** When both are given, a Duplicate action is shown. */
  listKey?: string;
  entryId?: string;
}

/**
 * "Entry N" label + Remove button row used at the top of each
 * repeatable entry card (education, recommendations, volunteering…).
 */
export function EntryCardHeader({ index, onRemove, listKey, entryId }: EntryCardHeaderProps) {
  const { duplicateEntry } = useDocumentState();
  return (
    <div className="flex items-center justify-between">
      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
        Entry {index + 1}
      </span>
      <div className="flex items-center gap-1.5">
        {listKey && entryId && (
          <Button variant="outline" size="sm" onClick={() => duplicateEntry(listKey, entryId)}>
            Duplicate
          </Button>
        )}
        <Button variant="danger" size="sm" onClick={onRemove}>
          Remove
        </Button>
      </div>
    </div>
  );
}
