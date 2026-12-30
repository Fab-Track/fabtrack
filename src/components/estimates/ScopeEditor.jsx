import React from "react";
import { Plus, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";

// Internal editor for the customer-facing "Included" list. While the list is auto it mirrors
// the line items; the first edit turns it into a custom list that is saved on the estimate.
export default function ScopeEditor({ value, resolved, onChange, onReset }) {
  const isOverride = Array.isArray(value);

  return (
    <div className="bg-card border rounded-xl">
      <div className="flex items-center justify-between gap-3 p-4 flex-wrap">
        <div className="flex items-center gap-2">
          <h2 className="text-lg font-bold">Included in this estimate</h2>
          <Badge variant="secondary">{isOverride ? "Custom" : "Auto"}</Badge>
        </div>
        <div className="flex items-center gap-2">
          {isOverride && (
            <Button variant="outline" size="sm" onClick={onReset}><RotateCcw className="w-3.5 h-3.5 mr-1.5" />Reset to auto</Button>
          )}
          <Button variant="outline" size="sm" onClick={() => onChange([...resolved, ""])}><Plus className="w-3.5 h-3.5 mr-1.5" />Add item</Button>
        </div>
      </div>
      <div className="px-4 pb-4 space-y-2">
        {resolved.length === 0 && (
          <p className="text-sm text-muted-foreground">Nothing detected from the line items yet — add what this estimate includes.</p>
        )}
        {resolved.map((s, i) => (
          <div key={i} className="flex items-center gap-2">
            <Input value={s} className="h-9" onChange={(e) => onChange(resolved.map((v, k) => (k === i ? e.target.value : v)))} />
            <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={() => onChange(resolved.filter((_, k) => k !== i))} aria-label="Remove item">
              <X className="w-4 h-4" />
            </Button>
          </div>
        ))}
        {!isOverride && resolved.length > 0 && (
          <p className="text-xs text-muted-foreground">Derived from the line items. Editing an item makes this list custom.</p>
        )}
      </div>
    </div>
  );
}