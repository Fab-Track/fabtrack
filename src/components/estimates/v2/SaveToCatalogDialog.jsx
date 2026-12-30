import React, { useState } from "react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { base44 } from "@/api/base44Client";
import { useWriteOrgId } from "@/lib/orgContext";
import { toast } from "sonner";
import { num } from "@/lib/estimateCalc";

// Saves a typed custom line as a catalog item linked by category_id, so it appears
// in the rich picker under its category instead of as a one-off.
export default function SaveToCatalogDialog({ line, categories = [], onClose, onSaved }) {
  const orgId = useWriteOrgId();
  const [name, setName] = useState(line?.service_name || "");
  const [categoryId, setCategoryId] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    const itemName = name.trim();
    if (!itemName) return toast.error("Enter a name for the catalog item.");
    if (!categoryId) return toast.error("Pick a catalog category.");
    setSaving(true);
    try {
      const created = await base44.entities.ServiceCatalog.create({
        organization_id: orgId,
        name: itemName,
        category_id: categoryId,
        unit: line.unit || "ls",
        default_unit_price: num(line.unit_cost),
        default_description: line.description || itemName,
        is_active: true,
        sort_order: 0,
      });
      toast.success(`Saved "${itemName}" to the catalog.`);
      onSaved?.(created);
      onClose();
    } catch (err) {
      toast.error("Failed to save to catalog: " + (err?.message || "Unknown error"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={!!line} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Save to catalog</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label className="text-xs">Item name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Custom handrail — shop made" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Category</Label>
            <Select value={categoryId || undefined} onValueChange={setCategoryId}>
              <SelectTrigger><SelectValue placeholder="Pick a category…" /></SelectTrigger>
              <SelectContent>
                {categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <p className="text-xs text-muted-foreground">
            Saved with {line?.unit || "ls"} · {line?.unit_cost != null && line.unit_cost !== "" ? `$${num(line.unit_cost)}` : "no price"} and this line's description.
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={handleSave} disabled={saving}>{saving ? "Saving…" : "Save to catalog"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}