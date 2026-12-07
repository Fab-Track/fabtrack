import React, { useState } from "react";
import { base44 } from "@/api/base44Client";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertCircle, Send } from "lucide-react";
import BusinessIdentityCard from "@/components/settings/texting/BusinessIdentityCard";
import MessagingProgramCard from "@/components/settings/texting/MessagingProgramCard";

function readError(err) {
  const data = err?.response?.data || err?.data;
  return data?.error || err?.message || "Registration failed. Please try again.";
}

export default function TextingSetupForm({ organizationId, profile, onSubmitted }) {
  const [form, setForm] = useState(() => ({
    dba_name: "",
    legal_name: profile?.legal_name || "",
    entity_type: profile?.entity_type || "",
    ein: profile?.ein || "",
    vertical: "",
    address: profile?.address || "",
    website: profile?.website || "",
    contact_name: profile?.contact_name || "",
    contact_email: profile?.contact_email || "",
    contact_phone: "",
    use_case: profile?.use_case_description || "",
    optin_description: profile?.optin_description || "",
  }));
  const [samples, setSamples] = useState(() =>
    profile?.sample_messages?.length ? profile.sample_messages : ["", ""]
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");

    if (!form.entity_type || !form.vertical) {
      setError("Select an entity type and a vertical.");
      return;
    }
    const messages = samples.map((m) => m.trim()).filter(Boolean);
    if (messages.length < 2) {
      setError("Add at least two sample messages.");
      return;
    }

    setSubmitting(true);
    try {
      const { data } = await base44.functions.invoke("registerShopForTexting", {
        organization_id: organizationId,
        ...form,
        sample_messages: messages,
      });
      if (!data?.ok) {
        setError(data?.error || "Registration failed.");
        return;
      }
      toast.success("Submitted for carrier review");
      onSubmitted?.(data);
    } catch (err) {
      setError(readError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <BusinessIdentityCard form={form} set={set} />

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold">Registration contact</CardTitle>
        </CardHeader>
        <CardContent className="grid sm:grid-cols-2 gap-3">
          <div>
            <Label className="text-xs">Contact name</Label>
            <Input
              value={form.contact_name}
              onChange={(e) => set("contact_name", e.target.value)}
              placeholder="Jordan Reyes"
              required
            />
          </div>
          <div>
            <Label className="text-xs">Contact phone</Label>
            <Input
              value={form.contact_phone}
              onChange={(e) => set("contact_phone", e.target.value)}
              placeholder="(801) 555-0142"
              required
            />
          </div>
          <div className="sm:col-span-2">
            <Label className="text-xs">Contact email</Label>
            <Input
              type="email"
              value={form.contact_email}
              onChange={(e) => set("contact_email", e.target.value)}
              placeholder="info@highcountrymetalworks.com"
              required
            />
          </div>
        </CardContent>
      </Card>

      <MessagingProgramCard form={form} set={set} samples={samples} setSamples={setSamples} />

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={submitting} className="gap-1.5">
          <Send className="w-4 h-4" />
          {submitting ? "Submitting…" : "Submit for review"}
        </Button>
        <p className="text-[11px] text-muted-foreground">
          Your brand and campaign go to the carriers for review. You'll be notified when texting is active.
        </p>
      </div>
    </form>
  );
}