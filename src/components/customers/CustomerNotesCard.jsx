import React, { useState } from "react";
import { base44 } from "@/api/base44Client";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Pencil, StickyNote } from "lucide-react";

export default function CustomerNotesCard({ customer, onUpdated }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(customer.notes || "");
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    setSaving(true);
    const notes = value.trim() || null;
    await base44.entities.Customer.update(customer.id, { notes });
    qc.invalidateQueries({ queryKey: ["customers"] });
    onUpdated?.({ ...customer, notes });
    setSaving(false);
    setEditing(false);
  }

  function handleCancel() {
    setValue(customer.notes || "");
    setEditing(false);
  }

  return (
    <Card>
      <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
        <CardTitle className="text-sm flex items-center gap-1.5">
          <StickyNote className="w-4 h-4 text-muted-foreground" /> Notes
        </CardTitle>
        {!editing && (
          <Button size="sm" variant="ghost" className="h-7 gap-1.5 text-xs" onClick={() => setEditing(true)}>
            <Pencil className="w-3.5 h-3.5" /> {customer.notes ? "Edit" : "Add Note"}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {editing ? (
          <div className="space-y-2">
            <Textarea
              value={value}
              onChange={e => setValue(e.target.value)}
              placeholder="Notes about this customer…"
              className="min-h-[100px]"
              autoFocus
            />
            <div className="flex gap-2 justify-end">
              <Button size="sm" variant="outline" onClick={handleCancel} disabled={saving}>Cancel</Button>
              <Button size="sm" onClick={handleSave} disabled={saving}>
                {saving ? "Saving…" : "Save Notes"}
              </Button>
            </div>
          </div>
        ) : customer.notes ? (
          <p className="text-sm text-muted-foreground whitespace-pre-wrap">{customer.notes}</p>
        ) : (
          <p className="text-sm text-muted-foreground italic">No notes yet.</p>
        )}
      </CardContent>
    </Card>
  );
}