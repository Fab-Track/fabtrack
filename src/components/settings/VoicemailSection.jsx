import React, { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Loader2, PhoneIncoming } from "lucide-react";

const DEFAULT_GREETING =
  "You've reached High Country Metal Works. We're sorry we missed you — please leave your name, number, and a short message after the tone.";

const rowsOf = (page) => (Array.isArray(page) ? page : page?.items || []);

// FabTrack voicemail: an unanswered inbound call goes to our greeting and recording instead of
// the cell carrier's voicemail. Owners and admins only (the Integrations tab is owner-only).
export default function VoicemailSection() {
  const [organizationId, setOrganizationId] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [enabled, setEnabled] = useState(true);
  const [greeting, setGreeting] = useState("");
  const [ringSeconds, setRingSeconds] = useState(15);
  const [notifySms, setNotifySms] = useState(true);
  const [notifyEmail, setNotifyEmail] = useState(true);
  const [notifyNumber, setNotifyNumber] = useState("");
  const [notifyEmailAddr, setNotifyEmailAddr] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const user = await base44.auth.me();
        const orgId = user?.organization_id || null;
        if (cancelled) return;
        setOrganizationId(orgId);
        if (!orgId) return;

        const row = rowsOf(
          await base44.entities.CommsProfile.filter({ organization_id: orgId }, { limit: 1 })
        )[0] || null;
        if (cancelled) return;
        setProfile(row);
        setEnabled(row?.voicemail_enabled !== false);
        setGreeting(row?.voicemail_greeting_text || "");
        setRingSeconds(Number(row?.voicemail_ring_seconds) || 15);
        setNotifySms(row?.voicemail_notify_sms !== false);
        setNotifyEmail(row?.voicemail_notify_email !== false);
        setNotifyNumber(row?.voicemail_notify_number || "");
        setNotifyEmailAddr(row?.voicemail_notify_email_addr || "");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  async function handleSave() {
    const secs = Math.round(Number(ringSeconds) || 0);
    if (secs < 5 || secs > 45) {
      toast.error("Ring time must be between 5 and 45 seconds");
      return;
    }

    const payload = {
      voicemail_enabled: enabled,
      voicemail_greeting_text: greeting.trim() || null,
      voicemail_ring_seconds: secs,
      voicemail_notify_sms: notifySms,
      voicemail_notify_email: notifyEmail,
      voicemail_notify_number: notifyNumber.trim() || null,
      voicemail_notify_email_addr: notifyEmailAddr.trim() || null,
    };

    setSaving(true);
    try {
      if (profile) {
        await base44.entities.CommsProfile.update(profile.id, payload);
      } else {
        const created = await base44.entities.CommsProfile.create({
          organization_id: organizationId,
          ...payload,
        });
        setProfile(created);
      }
      toast.success("Voicemail settings saved");
    } catch (err) {
      toast.error(err?.message || "Could not save voicemail settings");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground py-6">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading voicemail settings…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <PhoneIncoming className="w-4 h-4 text-indigo-600" />
            Voicemail
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <Label className="text-sm font-medium">Take voicemail in FabTrack</Label>
              <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                When nobody answers the cell in time, the caller hears your greeting and leaves a
                message here — not in the cell carrier's voicemail.
              </p>
            </div>
            <Switch checked={enabled} onCheckedChange={setEnabled} />
          </div>

          <div className="grid sm:grid-cols-[160px_1fr] gap-3 items-start">
            <div>
              <Label className="text-xs">Ring seconds before voicemail</Label>
              <Input
                type="number"
                min={5}
                max={45}
                value={ringSeconds}
                onChange={(e) => setRingSeconds(e.target.value)}
                disabled={!enabled}
              />
              <p className="text-[11px] text-muted-foreground mt-1">
                Keep this shorter than the cell's own voicemail pickup.
              </p>
            </div>

            <div>
              <Label className="text-xs">Greeting</Label>
              <Textarea
                value={greeting}
                onChange={(e) => setGreeting(e.target.value)}
                placeholder={DEFAULT_GREETING}
                rows={3}
                disabled={!enabled}
              />
              <p className="text-[11px] text-muted-foreground mt-1">
                Leave blank to use the default greeting.
              </p>
            </div>
          </div>

          <div className="border-t pt-4 space-y-3">
            <div>
              <p className="text-sm font-medium">Notify me about new voicemails</p>
              <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                A text and an email the moment a caller leaves a message, each naming the caller and
                linking straight to it. Texts start delivering once your texting registration is approved.
              </p>
            </div>

            <div className="flex items-center justify-between gap-4">
              <Label className="text-sm">Text message</Label>
              <Switch checked={notifySms} onCheckedChange={setNotifySms} disabled={!enabled} />
            </div>
            <div>
              <Label className="text-xs">Send the text to</Label>
              <Input
                value={notifyNumber}
                onChange={(e) => setNotifyNumber(e.target.value)}
                placeholder="Defaults to the cell we forward calls to"
                disabled={!enabled || !notifySms}
              />
            </div>

            <div className="flex items-center justify-between gap-4">
              <Label className="text-sm">Email</Label>
              <Switch checked={notifyEmail} onCheckedChange={setNotifyEmail} disabled={!enabled} />
            </div>
            <div>
              <Label className="text-xs">Send the email to</Label>
              <Input
                type="email"
                value={notifyEmailAddr}
                onChange={(e) => setNotifyEmailAddr(e.target.value)}
                placeholder="Defaults to your company email"
                disabled={!enabled || !notifyEmail}
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Button onClick={handleSave} disabled={saving || !organizationId} className="gap-1.5">
              {saving ? "Saving…" : "Save voicemail settings"}
            </Button>
            {!organizationId && (
              <p className="text-[11px] text-destructive">Your account isn't linked to an organization yet.</p>
            )}
          </div>
        </CardContent>
      </Card>

      <p className="text-[11px] text-muted-foreground leading-relaxed">
        Voicemail is recorded on every message, independent of call recording. A voicemail shows as
        its own status with a Play button in Call Logs and in Conversations, and it never sends the
        missed-call text-back.
      </p>
    </div>
  );
}