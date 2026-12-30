import React from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Trash2, Pencil, RotateCcw } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { money } from "@/lib/costGroups";
import { hasMargin, num } from "@/lib/estimateCalc";

// The cost-group line itself: what it is, where, how much, how it is priced as a whole.
export default function LineHeader({ line, frozen, colors, locations, blended, onChange, onRemove }) {
  // A typed custom price replaces the margin-derived total for this whole line.
  const custom = hasMargin(line.custom_price);
  const qty = num(line.quantity);
  const unit = line.unit || "unit";

  return (
    <div className="flex flex-wrap items-start gap-x-3 gap-y-2 px-4 pt-3 pb-1">
      <div className="min-w-[200px] flex-1 space-y-1">
        <Input className="h-8 text-sm font-semibold" placeholder="Cost group name" disabled={frozen} value={line.service_name || ""} onChange={(e) => onChange({ service_name: e.target.value })} />
        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <span>{line._is_railing ? "Railing" : "Cost group"}</span>
          {line._is_railing && (
            <select disabled={frozen} className="rounded border bg-transparent px-1 py-0.5" value={line.building_type || "Residential"} onChange={(e) => onChange({ building_type: e.target.value })}>
              <option>Residential</option>
              <option>Commercial</option>
            </select>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1">
        <Select value={line.install_location || "N/A"} onValueChange={(v) => onChange({ install_location: v })}>
          <SelectTrigger
            aria-required
            className={`h-8 w-[150px] text-xs ${!frozen && (!line.install_location || line.install_location === "N/A") ? "border-destructive/60" : ""}`}
            disabled={frozen}
          >
            <SelectValue placeholder="Install location" />
          </SelectTrigger>
          <SelectContent>{locations.map((l) => <SelectItem key={l} value={l} className="text-xs">{l}</SelectItem>)}</SelectContent>
        </Select>
        <span className="text-xs font-bold text-destructive" title="Install location is required">*</span>
      </div>

      <Select value={line.color || "none"} onValueChange={(v) => onChange({ color: v === "none" ? "" : v })}>
        <SelectTrigger className="h-8 w-[110px] text-xs" disabled={frozen}><SelectValue placeholder="Color" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="none" className="text-xs">—</SelectItem>
          {colors.map((c) => <SelectItem key={c} value={c} className="text-xs">{c}</SelectItem>)}
        </SelectContent>
      </Select>

      <div className="flex items-center gap-1">
        <Input type="number" min="0" step="any" disabled={frozen} className="h-8 w-20 text-right font-mono text-sm" value={line.quantity ?? ""} onChange={(e) => onChange({ quantity: e.target.value })} />
        <span className="w-8 text-xs text-muted-foreground">{line.unit}</span>
      </div>

      <div className="ml-auto flex items-center gap-2">
        <Badge
          variant="secondary"
          className={`whitespace-nowrap font-mono text-xs ${blended == null ? "text-muted-foreground" : ""}`}
          title={blended == null
            ? "No cost on this line yet, so its margin isn't tracked"
            : custom ? "Margin this custom price actually achieves" : "Blended margin across the four costs"}
        >
          {blended == null ? "margin not tracked" : `${blended}% ${custom ? "actual" : "blended"}`}
        </Badge>

        {custom ? (
          <div className="flex items-center gap-1">
            <div className="flex items-center gap-1 rounded-md border-2 border-amber-400 bg-amber-50 pl-1.5">
              <span className="text-xs font-semibold text-amber-700">$</span>
              <Input
                type="number"
                min="0"
                step="any"
                disabled={frozen}
                className="h-8 w-24 border-0 bg-transparent text-right font-mono text-base font-bold shadow-none focus-visible:ring-0"
                value={line.custom_price ?? ""}
                onChange={(e) => onChange({ custom_price: e.target.value === "" ? null : parseFloat(e.target.value) })}
              />
            </div>
            <TooltipProvider delayDuration={150}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" disabled={frozen} className="h-7 w-7 text-amber-600 hover:text-amber-700" onClick={() => onChange({ custom_price: null })}>
                    <RotateCcw className="h-3.5 w-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">Clear the custom price and price this line from its costs and margin again.</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
        ) : (
          <div className="flex items-center gap-1">
            <span className="whitespace-nowrap font-mono text-base font-bold">{money(line.total || 0)}</span>
            <TooltipProvider delayDuration={150}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={frozen}
                    className="h-7 gap-1 px-2 text-[11px] font-medium"
                    onClick={() => onChange({ custom_price: Math.round(num(line.total) * 100) / 100 })}
                  >
                    <Pencil className="h-3 w-3" />Custom price
                  </Button>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">Type a custom price for this line instead of the margin price.</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
        )}

        <label className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap text-[11px] text-muted-foreground">
          <Checkbox disabled={frozen} checked={line.show_on_customer_estimate !== false} onCheckedChange={(v) => onChange({ show_on_customer_estimate: v === true })} />
          Show on customer estimate
        </label>
        <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={onRemove}><Trash2 className="h-3.5 w-3.5" /></Button>
      </div>

      {custom && (
        <p className="w-full text-[11px] text-amber-700">
          Custom price for {qty} {unit}
          {qty > 0 ? ` · ${money(num(line.custom_price) / qty)}/${unit}` : ""}
          {" · "}it replaces the margin math below; the costs still count toward profit.
        </p>
      )}
    </div>
  );
}