import React from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CalendarDays, ArrowUpDown } from "lucide-react";

const RANGES = [
  { value: "all", label: "All dates" },
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "year", label: "This year" },
];

// Returns the first populated date field for a record
export function dateValue(item, fields) {
  for (const f of fields) {
    if (item[f]) return item[f];
  }
  return null;
}

export function filterByDateRange(items, fields, range) {
  if (!range || range === "all") return items;
  const now = new Date();
  const from = range === "year"
    ? new Date(now.getFullYear(), 0, 1)
    : new Date(now.getTime() - Number(range) * 24 * 60 * 60 * 1000);

  return items.filter((item) => {
    const raw = dateValue(item, fields);
    if (!raw) return false;
    const d = new Date(raw);
    return !isNaN(d.getTime()) && d >= from;
  });
}

export function sortByDate(items, fields, dir) {
  return [...items].sort((a, b) => {
    const av = dateValue(a, fields);
    const bv = dateValue(b, fields);
    const at = av ? new Date(av).getTime() : 0;
    const bt = bv ? new Date(bv).getTime() : 0;
    return dir === "asc" ? at - bt : bt - at;
  });
}

export default function DocumentsDateControls({ sortDir, onSortDirChange, range, onRangeChange }) {
  return (
    <>
      <Select value={range} onValueChange={onRangeChange}>
        <SelectTrigger className="w-36 h-8 text-xs gap-1.5">
          <CalendarDays className="w-3.5 h-3.5 text-muted-foreground" />
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {RANGES.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
        </SelectContent>
      </Select>

      <Select value={sortDir} onValueChange={onSortDirChange}>
        <SelectTrigger className="w-40 h-8 text-xs gap-1.5">
          <ArrowUpDown className="w-3.5 h-3.5 text-muted-foreground" />
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="desc">Date: newest first</SelectItem>
          <SelectItem value="asc">Date: oldest first</SelectItem>
        </SelectContent>
      </Select>
    </>
  );
}