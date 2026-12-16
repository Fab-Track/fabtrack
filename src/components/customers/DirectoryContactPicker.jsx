import React, { useState } from "react";
import { base44 } from "@/api/base44Client";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { Check, Loader2, Phone, Mail, User, Plus, Briefcase } from "lucide-react";
import { formatPhoneDisplay } from "@/lib/phoneFormat";
import { toE164 } from "@/lib/smsConsent";
import { cn } from "@/lib/utils";

/**
 * Picks a customer-level contact (job contact or billing contact) from the
 * customer's contacts directory, so contacts are never typed twice and every
 * person on file lives in one place. A missing person can be added to the
 * directory from here and is selected immediately.
 *
 * `prefix` is the field family on the Customer record: "job_contact" or
 * "billing_contact".
 */
export default function DirectoryContactPicker({ customer, onUpdated, prefix, onPicked }) {
  const queryClient = useQueryClient();
  const contacts = customer.contacts || [];

  const nameKey = `${prefix}_name`;
  const emailKey = `${prefix}_email`;
  const phoneKey = `${prefix}_phone`;

  const [selectedId, setSelectedId] = useState(
    () => contacts.find(c => c.name && c.name === customer[nameKey])?.id || null
  );
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: "", role: "", phone: "", email: "" });

  async function persist(values, nextContacts) {
    setSaving(true);
    const payload = nextContacts ? { ...values, contacts: nextContacts } : values;
    await base44.entities.Customer.update(customer.id, payload);
    queryClient.invalidateQueries({ queryKey: ["customers"] });
    onUpdated({ ...customer, ...payload });
    onPicked?.(values);
    setSaving(false);
  }

  function contactValues(contact) {
    return {
      [nameKey]: contact.name || "",
      [emailKey]: contact.email || "",
      [phoneKey]: contact.phone || "",
    };
  }

  async function pick(contact) {
    setSelectedId(contact.id);
    await persist(contactValues(contact));
  }

  async function clearSelection() {
    setSelectedId(null);
    await persist({ [nameKey]: "", [emailKey]: "", [phoneKey]: "" });
  }

  async function addToDirectory() {
    if (!form.name.trim()) return;
    const e164 = toE164(form.phone);
    const entry = {
      id: crypto.randomUUID(),
      name: form.name.trim(),
      role: form.role || "",
      phone: form.phone || "",
      phone_e164: e164 || null,
      email: form.email || "",
      created_at: new Date().toISOString(),
    };
    const nextContacts = [...contacts, entry];
    setSelectedId(entry.id);
    await persist(contactValues(entry), nextContacts);
    setForm({ name: "", role: "", phone: "", email: "" });
    setAdding(false);
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        Contacts come from this customer's contacts directory. Add a contact there first, then pick them here.
      </p>

      {contacts.length === 0 ? (
        <p className="text-sm text-muted-foreground italic">No contacts in the directory yet.</p>
      ) : (
        <div className="space-y-2">
          {contacts.map(c => {
            const selected = c.id === selectedId;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => pick(c)}
                disabled={saving}
                className={cn(
                  "w-full text-left border rounded-lg p-3 transition-colors",
                  selected ? "border-primary bg-primary/5" : "hover:bg-muted/40"
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-sm min-w-0">
                    <User className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                    <span className="font-medium truncate">{c.name}</span>
                  </div>
                  {selected && <Check className="w-4 h-4 text-primary shrink-0" />}
                </div>
                {c.role && (
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-1">
                    <Briefcase className="w-3 h-3" /> {c.role}
                  </div>
                )}
                {c.phone && (
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-1">
                    <Phone className="w-3 h-3" /> {formatPhoneDisplay(c.phone)}
                  </div>
                )}
                {c.email && (
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-1">
                    <Mail className="w-3 h-3" /> <span className="truncate">{c.email}</span>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}

      {adding ? (
        <div className="space-y-3 border rounded-lg p-3">
          <div>
            <Label className="text-xs">Name *</Label>
            <Input value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} placeholder="Contact name" />
          </div>
          <div>
            <Label className="text-xs">Role / Title</Label>
            <Input value={form.role} onChange={e => setForm(p => ({ ...p, role: e.target.value }))} placeholder="e.g. Super, PM, Owner" />
          </div>
          <div>
            <Label className="text-xs">Phone</Label>
            <PhoneInput value={form.phone} onChange={e => setForm(p => ({ ...p, phone: e.target.value }))} placeholder="000-000-0000" />
          </div>
          <div>
            <Label className="text-xs">Email</Label>
            <Input type="email" value={form.email} onChange={e => setForm(p => ({ ...p, email: e.target.value }))} placeholder="email@example.com" />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setAdding(false)}>Cancel</Button>
            <Button size="sm" onClick={addToDirectory} disabled={!form.name.trim() || saving}>
              {saving ? "Saving…" : "Add & Select"}
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="outline" size="sm" className="gap-1" onClick={() => setAdding(true)}>
          <Plus className="w-3.5 h-3.5" /> Add contact to directory
        </Button>
      )}

      <div className="flex items-center justify-between pt-2 border-t border-border">
        {customer[nameKey] ? (
          <Button variant="ghost" size="sm" className="text-xs text-muted-foreground" onClick={clearSelection} disabled={saving}>
            Clear selection
          </Button>
        ) : (
          <span />
        )}
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {saving ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving…
            </>
          ) : (
            <>
              <Check className="w-3.5 h-3.5" /> Saved
            </>
          )}
        </span>
      </div>
    </div>
  );
}