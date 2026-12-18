"use client";

import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { Button } from "@/components/ui/Button";

interface StringListFieldProps {
  id: string;
  label: string;
  values: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  addLabel?: string;
  type?: string;
}

/** Editable list of short strings (emails, phones, nationalities, mother tongues...). */
export function StringListField({ id, label, values, onChange, placeholder, addLabel = "Add", type = "text" }: StringListFieldProps) {
  return (
    <div>
      <Label htmlFor={`${id}-0`}>{label}</Label>
      <div className="space-y-2">
        {values.map((v, i) => (
          <div key={i} className="flex items-center gap-2">
            <Input
              id={`${id}-${i}`}
              type={type}
              value={v}
              placeholder={placeholder}
              onChange={(e) => onChange(values.map((x, j) => (j === i ? e.target.value : x)))}
            />
            <button
              type="button"
              aria-label={`Remove ${label} ${i + 1}`}
              className="text-xs text-rose-600 hover:text-rose-700 px-2 cursor-pointer"
              onClick={() => onChange(values.filter((_, j) => j !== i))}
            >
              ✕
            </button>
          </div>
        ))}
        <Button variant="outline" size="sm" onClick={() => onChange([...values, ""])}>
          + {addLabel}
        </Button>
      </div>
    </div>
  );
}
