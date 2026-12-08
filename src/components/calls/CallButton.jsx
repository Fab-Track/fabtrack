import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Phone, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useCurrentEmployee } from "@/hooks/useCurrentEmployee";
import { useOrgId } from "@/lib/orgContext";
import CallNumberPicker from "./CallNumberPicker";

const rowsOf = (page) => (Array.isArray(page) ? page : page?.items || []);

function toE164(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return digits ? `+${digits}` : null;
}

/**
 * Click-to-call button. Rings the signed-in user's Employee phone via startCall,
 * then bridges to the customer once they press 1.
 *
 * - Conversation view: pass conversationPhone (the thread's number) — no picker.
 * - Customer / Job view: pass customer (or customerId) — numbers come from ContactPhoneIndex.
 */
export default function CallButton({
  customer = null,
  customerId = null,
  customerName = null,
  jobId = null,
  conversationPhone = null,
  conversationId = null,
  size = "sm",
  variant = "outline",
  className = "",
}) {
  const cid = customer?.id || customerId || null;
  const name = customer?.name || customerName || null;
  const navigate = useNavigate();
  const orgId = useOrgId();
  const { data: employee, isLoading: employeeLoading } = useCurrentEmployee();
  const [calling, setCalling] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [numbers, setNumbers] = useState([]);

  const { data: profile, isLoading: profileLoading } = useQuery({
    queryKey: ["commsProfile", orgId],
    queryFn: async () =>
      rowsOf(await base44.entities.CommsProfile.filter({ organization_id: orgId }, { limit: 1 }))[0] || null,
    enabled: !!orgId,
  });

  const voiceReady = !!profile?.voice_connection_id;
  const disabled = calling || profileLoading || employeeLoading || !voiceReady;

  async function placeCall(toCustomerE164) {
    setPickerOpen(false);
    setCalling(true);
    try {
      let convId = conversationId;
      if (!convId && conversationPhone && cid) {
        const rows = rowsOf(await base44.entities.Conversation.filter(
          { customer_id: cid, contact_phone_e164: toE164(conversationPhone) }, { limit: 1 },
        ));
        convId = rows[0]?.id || null;
      }
      const resp = await base44.functions.invoke("startCall", {
        employee_id: employee.id,
        to_customer_e164: toCustomerE164,
        customer_id: cid,
        job_id: jobId,
        conversation_id: convId || null,
      });
      const data = resp?.data;
      if (data?.ok) {
        toast.success(`Ringing your phone — pick up and press 1, then we'll connect you to ${name || "your customer"}.`);
      } else {
        toast.error(data?.error || "Call failed");
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || err?.message || "Call failed");
    } finally {
      setCalling(false);
    }
  }

  async function handleClick() {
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

    // Conversation view: dial the thread's own number, no picker.
    if (conversationPhone) {
      await placeCall(toE164(conversationPhone));
      return;
    }

    let list = [];
    if (cid) {
      const rows = rowsOf(await base44.entities.ContactPhoneIndex.filter(
        orgId ? { organization_id: orgId, customer_id: cid } : { customer_id: cid },
        { limit: 50 },
      ));
      list = rows
        .map((r) => ({ e164: r.phone_e164, label: r.contact_name || "" }))
        .filter((n) => !!n.e164);
    }
    const seen = new Set();
    list = list.filter((n) => (seen.has(n.e164) ? false : (seen.add(n.e164), true)));

    if (!list.length) {
      const fallback = customer?.phone
        || (cid ? (await base44.entities.Customer.get(cid).catch(() => null))?.phone : null);
      const e164 = toE164(fallback);
      if (e164) list = [{ e164, label: "" }];
    }
    if (!list.length) {
      toast.error("No phone number on file for this customer");
      return;
    }
    if (list.length === 1) {
      await placeCall(list[0].e164);
      return;
    }
    setNumbers(list);
    setPickerOpen(true);
  }

  return (
    <>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex">
              <Button
                size={size}
                variant={variant}
                className={`gap-1.5 ${className}`}
                disabled={disabled}
                onClick={handleClick}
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

      <CallNumberPicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        numbers={numbers}
        customerName={name}
        onPick={placeCall}
      />
    </>
  );
}