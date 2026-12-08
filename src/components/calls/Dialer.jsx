import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Phone, PhoneCall, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useCurrentEmployee } from "@/hooks/useCurrentEmployee";
import { useOrgId } from "@/lib/orgContext";
import { toE164 } from "@/lib/smsConsent";

const rowsOf = (page) => (Array.isArray(page) ? page : page?.items || []);

/**
 * Dialer — call any number, customer or not. Same guards as the customer Call button;
 * the call is linked to a customer only when the number belongs to exactly one of them.
 */
export default function Dialer({ inputRef = null, className = "" }) {
  const orgId = useOrgId();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: employee, isLoading: employeeLoading } = useCurrentEmployee();
  const [number, setNumber] = useState("");
  const [calling, setCalling] = useState(false);

  const { data: profile, isLoading: profileLoading } = useQuery({
    queryKey: ["commsProfile", orgId],
    queryFn: async () =>
      rowsOf(await base44.entities.CommsProfile.filter({ organization_id: orgId }, { limit: 1 }))[0] || null,
    enabled: !!orgId,
  });

  const voiceReady = !!profile?.voice_connection_id;
  const disabled = calling || profileLoading || employeeLoading || !voiceReady;

  async function handleCall() {
    if (!employee) {
      toast.error("Your account isn't linked to an employee profile");
      return;
    }
    if (!employee.phone) {
      toast.error("Add your phone number in your profile to place calls", {
        action: { label: "Open profile", onClick: () => navigate(`/employees/${employee.id}`) },
      });
      return;
    }

    const digits = number.replace(/\D/g, "");
    if (digits.length < 10) {
      toast.error("Enter a full 10-digit phone number");
      return;
    }
    const e164 = toE164(number);
    if (!e164) {
      toast.error("Enter a valid phone number");
      return;
    }

    setCalling(true);
    try {
      // Optional customer match: attach only when exactly one customer owns the number.
      let customerId = null;
      const rows = rowsOf(await base44.entities.ContactPhoneIndex.filter(
        orgId ? { organization_id: orgId, phone_e164: e164 } : { phone_e164: e164 },
        { limit: 5 },
      ));
      const customerIds = [...new Set(rows.map((r) => r.customer_id).filter(Boolean))];
      if (customerIds.length === 1) customerId = customerIds[0];

      const payload = { employee_id: employee.id, to_customer_e164: e164 };
      if (customerId) payload.customer_id = customerId;

      const resp = await base44.functions.invoke("startCall", payload);
      const data = resp?.data;
      if (data?.ok) {
        toast.success("Ringing your phone — pick up and press 1 to connect");
        setNumber("");
        qc.invalidateQueries({ queryKey: ["callLogs"] });
      } else {
        toast.error(data?.error || "Call failed");
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || err?.message || "Call failed");
    } finally {
      setCalling(false);
    }
  }

  return (
    <div className={`bg-card border rounded-xl p-4 ${className}`}>
      <div className="flex items-center gap-1.5 mb-2.5">
        <PhoneCall className="w-4 h-4 text-muted-foreground" />
        <p className="text-sm font-semibold">New Call</p>
      </div>

      <div className="flex items-center gap-2">
        <PhoneInput
          ref={inputRef}
          value={number}
          onChange={(e) => setNumber(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (!disabled) handleCall();
            }
          }}
          placeholder="000-000-0000"
          disabled={calling}
          className="max-w-[240px]"
        />

        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex">
                <Button
                  size="sm"
                  className="gap-1.5"
                  disabled={disabled || !number.trim()}
                  onClick={handleCall}
                >
                  {calling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Phone className="w-3.5 h-3.5" />}
                  {calling ? "Calling…" : "Call"}
                </Button>
              </span>
            </TooltipTrigger>
            {!profileLoading && !voiceReady && (
              <TooltipContent>Calling isn't set up for this shop yet.</TooltipContent>
            )}
          </Tooltip>
        </TooltipProvider>
      </div>

      <p className="text-xs text-muted-foreground mt-2">
        Dial any number. If it belongs to a customer on file, the call is linked to them.
      </p>
    </div>
  );
}