import React from "react";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { usePipelineStages } from "@/lib/pipelineHelpers";

const BOARDS = [
  { value: "Sales", label: "Sales Pipeline" },
  { value: "Shop", label: "Shop Pipeline" },
  { value: "Billing", label: "Billing Pipeline" },
];

/**
 * Lets any user choose which pipeline board a new job lands on and its starting
 * stage. Stages come from the org's saved PipelineStageConfig.
 */
export default function PipelineStagePicker({ board, stage, onBoardChange, onStageChange, error }) {
  const { sales, shop, billing } = usePipelineStages();
  const stagesByBoard = {
    Sales: sales?.stages || [],
    Shop: shop?.stages || [],
    Billing: billing?.stages || [],
  };
  const stages = stagesByBoard[board] || [];

  return (
    <div className="grid grid-cols-2 gap-4">
      <div>
        <Label className="text-xs">Pipeline *</Label>
        <Select value={board || "none"} onValueChange={(v) => onBoardChange(v === "none" ? "" : v)}>
          <SelectTrigger>
            <SelectValue placeholder="Choose a pipeline…" />
          </SelectTrigger>
          <SelectContent>
            {BOARDS.map(b => (
              <SelectItem key={b.value} value={b.value}>{b.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div>
        <Label className="text-xs">Stage *</Label>
        <Select
          value={stage || "none"}
          onValueChange={(v) => onStageChange(v === "none" ? "" : v)}
          disabled={!board}
        >
          <SelectTrigger>
            <SelectValue placeholder={board ? "Choose a stage…" : "Pick a pipeline first"} />
          </SelectTrigger>
          <SelectContent>
            {stages.map(s => (
              <SelectItem key={s} value={s}>{s}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {error && <p className="col-span-2 text-xs text-destructive">{error}</p>}
    </div>
  );
}