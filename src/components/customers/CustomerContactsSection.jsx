import React, { useState } from "react";
import { base44 } from "@/api/base44Client";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Pencil, Phone, Mail, User, Loader2, Check, ExternalLink } from "lucide-react";
import { useAutosave } from "@/hooks/useAutosave";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { formatPhoneDisplay } from "@/lib/phoneFormat";

function ContactCard({ title, name, email, phone, onEdit, emptyLabel }) {
  const hasData = name || email || phone;
  return (
    <div className="flex-1 min-w-[220px]">
      <div className="flex items-center justify-between mb-2">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{title}</p>
        <Button
          size="sm"
          variant="ghost"
          className="h-6 px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
          onClick={onEdit}
        >
          <Pencil className="w-3 h-3" /> Edit
        </Button>
      </div>
      {hasData ? (
        <div className="space-y-1">
          {name && (
            <div className="flex items-center gap-1.5 text-sm">
              <User className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              <span className="font-medium">{name}</span>
            </div>
          )}
          {email && (
            <div className="flex items-center gap-1.5 text-sm">
              <Mail className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              <span>{email}</span>
            </div>
          )}
          {phone && (
            <div className="flex items-center gap-1.5 text-sm">
              <Phone className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              <span>{formatPhoneDisplay(phone)}</span>
            </div>
          )}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground italic">{emptyLabel}</p>
      )}
    </div>
  );
}

export default function CustomerContactsSection({ customer, onUpdated }) {
  const queryClient = useQueryClient();
  const [jobSheetOpen, setJobSheetOpen] = useState(false);
  const [billingSheetOpen, setBillingSheetOpen] = useState(false);
  const [jobDirty, setJobDirty] = useState(false);
  const [billingDirty, setBillingDirty] = useState(false);

  const [jobForm, setJobForm] = useState({
    job_contact_name: customer.job_contact_name || "",
    job_contact_email: customer.job_contact_email || "",
    job_contact_phone: customer.job_contact_phone || "",
  });

  const [billingForm, setBillingForm] = useState({
    billing_contact_name: customer.billing_contact_name || "",
    billing_contact_email: customer.billing_contact_email || "",
    billing_contact_phone: customer.billing_contact_phone || "",
    billing_same_as_job: customer.billing_same_as_job !== false, // default true
    billing_instructions: customer.billing_instructions || "",
    billing_portal_url: customer.billing_portal_url || "",
  });

  const updateJobForm = (updater) => { setJobDirty(true); setJobForm(updater); };
  const updateBillingForm = (updater) => { setBillingDirty(true); setBillingForm(updater); };

  async function onSaveJob(data) {
    await base44.entities.Customer.update(customer.id, data);
    queryClient.invalidateQueries({ queryKey: ["customers"] });
    onUpdated({ ...customer, ...data });
  }

  const { isSaving: isSavingJob } = useAutosave({
    data: jobForm,
    dirty: jobDirty,
    onSave: onSaveJob,
    onSaved: () => setJobDirty(false),
    enabled: !!customer?.id,
  });

  async function onSaveBilling(data) {
    await base44.entities.Customer.update(customer.id, data);
    queryClient.invalidateQueries({ queryKey: ["customers"] });
    onUpdated({ ...customer, ...data });
  }

  const { isSaving: isSavingBilling } = useAutosave({
    data: billingForm,
    dirty: billingDirty,
    onSave: onSaveBilling,
    onSaved: () => setBillingDirty(false),
    enabled: !!customer?.id,
  });

  const billingSameAsJob = billingForm.billing_same_as_job;

  // Effective billing contact for display
  const effectiveBillingName = billingSameAsJob ? customer.job_contact_name : customer.billing_contact_name;
  const effectiveBillingEmail = billingSameAsJob ? customer.job_contact_email : customer.billing_contact_email;
  const effectiveBillingPhone = billingSameAsJob ? customer.job_contact_phone : customer.billing_contact_phone;

  return (
    <>
      <div className="mt-4 pt-4 border-t border-border">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-4">Contacts</p>
        <div className="flex flex-col sm:flex-row gap-5">
          {/* Job Contact */}
          <ContactCard
            title="Job Contact"
            name={customer.job_contact_name}
            email={customer.job_contact_email}
            phone={customer.job_contact_phone}
            emptyLabel="No job contact on file"
            onEdit={() => {
              setJobForm({
                job_contact_name: customer.job_contact_name || "",
                job_contact_email: customer.job_contact_email || "",
                job_contact_phone: customer.job_contact_phone || "",
              });
              setJobSheetOpen(true);
            }}
          />

          {/* Divider */}
          <div className="sm:border-l border-t sm:border-t-0 border-border" />

          {/* Billing Contact */}
          <div className="flex-1 min-w-[220px]">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Billing Contact</p>
              <Button
                size="sm"
                variant="ghost"
                className="h-6 px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
                onClick={() => {
                  setBillingForm({
                    billing_contact_name: customer.billing_contact_name || "",
                    billing_contact_email: customer.billing_contact_email || "",
                    billing_contact_phone: customer.billing_contact_phone || "",
                    billing_same_as_job: customer.billing_same_as_job !== false,
                    billing_instructions: customer.billing_instructions || "",
                    billing_portal_url: customer.billing_portal_url || "",
                  });
                  setBillingSheetOpen(true);
                }}
              >
                <Pencil className="w-3 h-3" /> Edit
              </Button>
            </div>

            {customer.billing_same_as_job !== false ? (
              <p className="text-xs text-muted-foreground italic flex items-center gap-1.5">
                <span className="inline-block w-2 h-2 rounded-full bg-emerald-400" />
                Same as Job Contact
              </p>
            ) : (
              effectiveBillingName || effectiveBillingEmail || effectiveBillingPhone ? (
                <div className="space-y-1">
                  {effectiveBillingName && (
                    <div className="flex items-center gap-1.5 text-sm">
                      <User className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      <span className="font-medium">{effectiveBillingName}</span>
                    </div>
                  )}
                  {effectiveBillingEmail && (
                    <div className="flex items-center gap-1.5 text-sm">
                      <Mail className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      <span>{effectiveBillingEmail}</span>
                    </div>
                  )}
                  {effectiveBillingPhone && (
                    <div className="flex items-center gap-1.5 text-sm">
                      <Phone className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      <span>{formatPhoneDisplay(effectiveBillingPhone)}</span>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground italic">No billing contact on file</p>
              )
            )}

            {(customer.billing_instructions || customer.billing_portal_url) && (
              <div className="mt-2.5 pt-2.5 border-t border-border/60 space-y-1">
                {customer.billing_instructions && (
                  <p className="text-xs text-muted-foreground whitespace-pre-wrap">{customer.billing_instructions}</p>
                )}
                {customer.billing_portal_url && (
                  <a
                    href={/^https?:\/\//i.test(customer.billing_portal_url) ? customer.billing_portal_url : `https://${customer.billing_portal_url}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                  >
                    <ExternalLink className="w-3 h-3" /> Billing Portal
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Job Contact Edit Sheet */}
      <Sheet open={jobSheetOpen} onOpenChange={setJobSheetOpen}>
        <SheetContent side="right" className="w-full sm:max-w-sm">
          <SheetHeader className="mb-4">
            <SheetTitle className="flex items-center gap-2">
              <Pencil className="w-4 h-4" /> Edit Job Contact
            </SheetTitle>
          </SheetHeader>
          <div className="space-y-4">
            <div>
              <Label className="text-xs">Name</Label>
              <Input value={jobForm.job_contact_name} onChange={e => updateJobForm(p => ({ ...p, job_contact_name: e.target.value }))} placeholder="Contact name" />
            </div>
            <div>
              <Label className="text-xs">Email</Label>
              <Input type="email" value={jobForm.job_contact_email} onChange={e => updateJobForm(p => ({ ...p, job_contact_email: e.target.value }))} placeholder="email@example.com" />
            </div>
            <div>
              <Label className="text-xs">Phone</Label>
              <PhoneInput value={jobForm.job_contact_phone} onChange={e => updateJobForm(p => ({ ...p, job_contact_phone: e.target.value }))} placeholder="000-000-0000" />
            </div>
            <div className="flex items-center justify-between pt-2">
              <Button variant="outline" onClick={() => setJobSheetOpen(false)}>Close</Button>
              {isSavingJob || jobDirty ? (
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving…
                </span>
              ) : (
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Check className="w-3.5 h-3.5" /> Saved
                </span>
              )}
            </div>
          </div>
        </SheetContent>
      </Sheet>

      {/* Billing Contact Edit Sheet */}
      <Sheet open={billingSheetOpen} onOpenChange={setBillingSheetOpen}>
        <SheetContent side="right" className="w-full sm:max-w-sm">
          <SheetHeader className="mb-4">
            <SheetTitle className="flex items-center gap-2">
              <Pencil className="w-4 h-4" /> Edit Billing Contact
            </SheetTitle>
          </SheetHeader>
          <div className="space-y-4">
            <div className="flex items-center gap-2 p-3 bg-muted/50 rounded-lg">
              <Checkbox
                id="billing-same"
                checked={billingForm.billing_same_as_job}
                onCheckedChange={v => updateBillingForm(p => ({ ...p, billing_same_as_job: !!v }))}
              />
              <label htmlFor="billing-same" className="text-sm cursor-pointer select-none">
                Billing contact is the same as job contact
              </label>
            </div>

            {!billingForm.billing_same_as_job && (
              <>
                <div>
                  <Label className="text-xs">Name</Label>
                  <Input value={billingForm.billing_contact_name} onChange={e => updateBillingForm(p => ({ ...p, billing_contact_name: e.target.value }))} placeholder="Billing contact name" />
                </div>
                <div>
                  <Label className="text-xs">Email</Label>
                  <Input type="email" value={billingForm.billing_contact_email} onChange={e => updateBillingForm(p => ({ ...p, billing_contact_email: e.target.value }))} placeholder="billing@example.com" />
                </div>
                <div>
                  <Label className="text-xs">Phone</Label>
                  <PhoneInput value={billingForm.billing_contact_phone} onChange={e => updateBillingForm(p => ({ ...p, billing_contact_phone: e.target.value }))} placeholder="000-000-0000" />
                </div>
              </>
            )}

            <div className="pt-2 border-t border-border">
              <Label className="text-xs">Billing Instructions</Label>
              <Textarea
                value={billingForm.billing_instructions}
                onChange={e => updateBillingForm(p => ({ ...p, billing_instructions: e.target.value }))}
                placeholder="How to bill this customer — e.g. submit invoices to their AP portal, required PO number, email address for invoices…"
                className="mt-1 min-h-[90px] text-sm"
              />
            </div>
            <div>
              <Label className="text-xs">Billing Portal Link</Label>
              <Input
                value={billingForm.billing_portal_url}
                onChange={e => updateBillingForm(p => ({ ...p, billing_portal_url: e.target.value }))}
                placeholder="https://portal.example.com/pay (if billed through a portal)"
              />
            </div>

            <div className="flex items-center justify-between pt-2">
              <Button variant="outline" onClick={() => setBillingSheetOpen(false)}>Close</Button>
              {isSavingBilling || billingDirty ? (
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving…
                </span>
              ) : (
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Check className="w-3.5 h-3.5" /> Saved
                </span>
              )}
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}