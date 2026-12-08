import React, { useCallback, useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertCircle, Loader2, MessageSquare } from "lucide-react";
import TextingStatusCard from "@/components/settings/texting/TextingStatusCard";
import TextingSetupForm from "@/components/settings/texting/TextingSetupForm";

const POLL_MS = 15000;
const rowsOf = (page) => (Array.isArray(page) ? page : page?.items || []);

export default function TextingSetup({ embedded = false }) {
  const [organizationId, setOrganizationId] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadProfile = useCallback(async (orgId) => {
    const rows = rowsOf(
      await base44.entities.CommsProfile.filter({ organization_id: orgId }, { limit: 1 })
    );
    setProfile(rows[0] || null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const user = await base44.auth.me();
        const orgId = user?.organization_id || null;
        if (cancelled) return;
        setOrganizationId(orgId);
        if (orgId) await loadProfile(orgId);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [loadProfile]);

  const status = profile?.comms_status || "not_started";

  // Carrier review happens on Telnyx's side; refresh until it resolves.
  useEffect(() => {
    if (!organizationId || status !== "pending_review") return;
    const timer = setInterval(() => loadProfile(organizationId), POLL_MS);
    return () => clearInterval(timer);
  }, [organizationId, status, loadProfile]);

  const handleSubmitted = (result) => {
    setProfile((prev) => ({ ...(prev || {}), comms_status: result?.comms_status || "pending_review" }));
    loadProfile(organizationId);
  };

  return (
    <div className={embedded ? "space-y-4" : "p-4 md:p-6 max-w-6xl mx-auto space-y-4"}>
      {!embedded && (
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-accent/15 flex items-center justify-center shrink-0">
            <MessageSquare className="w-5 h-5 text-accent" />
          </div>
          <div>
            <h1 className="text-lg font-bold leading-tight">Set up texting</h1>
            <p className="text-xs text-muted-foreground">Register your shop for A2P 10DLC texting.</p>
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground py-8">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading your texting registration…
        </div>
      ) : !organizationId ? (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>Your account isn't linked to an organization yet.</AlertDescription>
        </Alert>
      ) : (
        <div className="grid lg:grid-cols-[1fr_300px] gap-4 items-start">
          <TextingSetupForm
            organizationId={organizationId}
            profile={profile}
            onSubmitted={handleSubmitted}
          />

          <div className="space-y-4 lg:sticky lg:top-4">
            <TextingStatusCard status={status} />
            <Card>
              <CardContent className="p-4 text-[11px] text-muted-foreground leading-relaxed">
                Texting stays off until carriers approve your brand and campaign. Opt-outs are honored
                automatically for every number on your account.
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}