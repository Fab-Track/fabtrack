import React from "react";
import { AlertCircle } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SERVICE_CATEGORIES } from "@/lib/serviceCategories";

// The estimate's Primary Service Category — the field the category reports group by.
export default function PrimaryCategorySelect({ value, derived, onChange, className = "" }) {
  const current = value || derived || "";
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground whitespace-nowrap">Primary category</span>
      <Select value={current} onValueChange={onChange}>
        <SelectTrigger
          className={`h-11 w-44 touch-target ${current ? "" : "border-amber-400 bg-amber-50"}`}
          title="Feeds the category reports. Required before an estimate can be marked Sent."
        >
          <SelectValue placeholder="Category…" />
        </SelectTrigger>
        <SelectContent>
          {SERVICE_CATEGORIES.map((c) => (
            <SelectItem key={c} value={c}>{c}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      {!current && <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" title="Required before marking Sent" />}
    </div>
  );
}