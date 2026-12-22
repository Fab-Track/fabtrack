import React, { useState, useRef, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import { MessageSquare, Mail, X, Plus, Send, Clock, FileText, ChevronDown, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { MERGE_FIELDS, resolveMergeFields, smsSegmentCount } from "@/lib/commTemplates";
import { useAuth } from "@/lib/AuthContext";
import { useAssignedSmsNumber, formatPhone } from "@/lib/useAssignedSmsNumber";
import { smsFailureMessage } from "@/lib/smsSendErrors";
import { AlertCircle, Link as LinkIcon } from "lucide-react";

export default function MessageComposerModal({ open, onClose, job, customer, prefillMessage = null, onSent }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const textareaRef = useRef(null);

  const isOwner = ["admin", "owner"].includes(user?.role?.toLowerCase() || "");

  const { data: appSettings } = useQuery({
    queryKey: ["appSettings"],
    queryFn: () => base44.functions.invoke("getAppSettings", {}).then(r => r.data),
    enabled: open,
    staleTime: 60000,
  });

  const { data: templates = [] } = useQuery({
    queryKey: ["messageTemplates"],
    queryFn: () => base44.entities.MessageTemplate.list("sort_order", 50),
    enabled: open,
  });

  const { myEmployee, mainNumber, allEmployees } = useAssignedSmsNumber(user?.email, open);

  // Connected conversation email accounts (all connected accounts for the org)
  const { data: allEmailAccounts = [] } = useQuery({
    queryKey: ["emailAccounts", user?.organization_id],
    queryFn: () => user?.organization_id
      ? base44.entities.EmailAccount.filter({ organization_id: user.organization_id, status: "connected" }, "-connected_at", 50)
      : [],
    enabled: open,
  });

  // Shared accounts are available to everyone; employee accounts require
  // individual_email_enabled (or admin/owner) per the admin-managed policy.
  const emailAccounts = (allEmailAccounts || []).filter(acct => {
    if (acct.account_type === "shared") return true;
    return isOwner || myEmployee?.individual_email_enabled;
  });

  // Email send-as state
  const [sendAsEmailId, setSendAsEmailId] = useState(null); // null = use my email

  const DEFAULT_EMAIL = "info@highcountrymetalworks.com";
  const EMAIL_ROLES = ["owner", "estimator", "shop_manager", "admin", "accountant"];

  // All employees with an assigned email (for owner "send as" dropdown)
  const emailEmployees = (allEmployees || []).filter(e =>
    e.assigned_comm_email && EMAIL_ROLES.includes(e.role?.toLowerCase() || "")
  );

  const sendAsEmailEmployee = sendAsEmailId
    ? emailEmployees.find(e => e.id === sendAsEmailId)
    : null;

  const myCommEmail = myEmployee?.assigned_comm_email || "";
  const myGmailConnected = myEmployee?.gmail_connected && myEmployee?.gmail_token_status === "connected";

  const effectiveFromEmail = sendAsEmailEmployee?.assigned_comm_email
    || myCommEmail
    || DEFAULT_EMAIL;

  const effectiveFromEmailName = sendAsEmailEmployee
    ? (sendAsEmailEmployee.preferred_name || sendAsEmailEmployee.name)
    : (myEmployee?.preferred_name || myEmployee?.name || user?.full_name || "");

  const usingEmailFallback = !myCommEmail || !myGmailConnected;
  const sendingEmailAsOtherUser = !!sendAsEmailEmployee && sendAsEmailEmployee.id !== myEmployee?.id;

  // Selected conversation email account (when sending via connected Gmail)
  const [selectedEmailAccountId, setSelectedEmailAccountId] = useState(null);

  const [channel, setChannel] = useState("SMS");
  const [toName, setToName] = useState("");
  const [toPhone, setToPhone] = useState("");
  const [toEmail, setToEmail] = useState("");
  const [fromName, setFromName] = useState("");
  const [fromEmail, setFromEmail] = useState("");
  const [fromPhone, setFromPhone] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [sending, setSending] = useState(false);
  const [showMergeFields, setShowMergeFields] = useState(false);

  // Derive customer name/contact
  const cust = customer || { name: job?.customer_name, phone: job?.lead_customer_phone, email: job?.lead_customer_email };

  // sendSms resolves the sending number itself: the thread's number when one exists,
  // else the shop's main active number.
  const mainSmsNumber = mainNumber?.phone_number || "";
  const effectiveFromName = myEmployee?.preferred_name || myEmployee?.name || user?.full_name || "";

  // Reset all fields ONLY when the modal opens or prefillMessage changes.
  // appSettings and myEmployee are intentionally excluded from deps — they load
  // asynchronously and would otherwise reset channel to "SMS" after the user
  // switches to Email, silently dropping the selected email account.
  useEffect(() => {
    if (!open) return;
    setToName(cust?.name || "");
    setToPhone(cust?.phone || "");
    setToEmail(cust?.email || "");
    setFromName(myEmployee?.preferred_name || myEmployee?.name || user?.full_name || "");
    setFromEmail(myEmployee?.comm_email || myEmployee?.email || "info@highcountrymetalworks.com");
    setFromPhone("");
    setSendAsEmailId(null);
    setSelectedEmailAccountId(null);
    emailAccountSelectedRef.current = false;

    if (prefillMessage) {
      setChannel(prefillMessage.channel || "SMS");
      setSubject(prefillMessage.subject || "");
      setBody(prefillMessage.body || "");
      setSelectedTemplateId(prefillMessage.template_id || "");
    } else {
      setChannel("SMS");
      setSubject("");
      setBody("");
      setSelectedTemplateId("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, prefillMessage]);

  // Auto-select the first connected Gmail account when the Email tab is active.
  // Uses a ref so we only auto-select once per modal-open (user can still change it).
  const emailAccountSelectedRef = useRef(false);
  useEffect(() => {
    if (open && channel === "Email" && emailAccounts.length > 0 && !emailAccountSelectedRef.current) {
      setSelectedEmailAccountId(emailAccounts[0].id);
      emailAccountSelectedRef.current = true;
    }
    if (!open) {
      emailAccountSelectedRef.current = false;
    }
  }, [open, channel, emailAccounts]);

  function applyTemplate(templateId) {
    const tpl = templates.find(t => t.id === templateId);
    if (!tpl) return;
    setSelectedTemplateId(templateId);
    const ctx = { job: job || {}, customer: cust || {}, sender: { name: fromName, phone: fromPhone } };
    if (channel === "SMS" && tpl.sms_body) {
      setBody(resolveMergeFields(tpl.sms_body, ctx));
    } else if (channel === "Email") {
      if (tpl.subject) setSubject(resolveMergeFields(tpl.subject, ctx));
      if (tpl.email_body) setBody(resolveMergeFields(tpl.email_body, ctx));
    }
  }

  function insertMergeField(field) {
    const el = textareaRef.current;
    if (!el) { setBody(b => b + field); return; }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const newVal = body.slice(0, start) + field + body.slice(end);
    setBody(newVal);
    setTimeout(() => { el.focus(); el.setSelectionRange(start + field.length, start + field.length); }, 0);
    setShowMergeFields(false);
  }

  async function handleSend(saveAs = "sent") {
    if (!body.trim()) { toast.error("Message body is required"); return; }
    if (channel === "SMS" && !toPhone) { toast.error("Recipient phone is required for SMS"); return; }
    if (channel === "Email" && !toEmail) { toast.error("Recipient email is required for email"); return; }
    if (channel === "Email" && emailAccounts.length === 0 && appSettings?.system_sender_status !== "connected") {
      toast.error("No email account configured. Ask an admin to connect a shared inbox in Settings > Integrations.");
      return;
    }

    setSending(true);
    const templateName = templates.find(t => t.id === selectedTemplateId)?.name || null;
    const isSms = channel === "SMS";

    // For Email, resolve the actual sender from the selected EmailAccount.
    const effectiveEmailAccountId = selectedEmailAccountId
      || (channel === "Email" && emailAccounts.length > 0 ? emailAccounts[0].id : null);
    const selectedEmailAccount = emailAccounts.find(a => a.id === effectiveEmailAccountId);
    const systemSenderEmail = appSettings?.system_sender_status === "connected" ? appSettings?.system_sender_email : null;
    const actualFromEmail = channel === "Email"
      ? (selectedEmailAccount?.email || systemSenderEmail || fromEmail)
      : fromEmail;
    const actualFromName = channel === "Email"
      ? (selectedEmailAccount?.display_name || appSettings?.resend_from_name || effectiveFromEmailName)
      : effectiveFromEmailName;
    const actualSentByName = sendingEmailAsOtherUser ? (myEmployee?.name || user?.full_name) : null;

    let msgRecord = null;
    try {
      // Email needs its own record (drafts and Gmail sends reference it). SMS records are
      // created by sendSms itself — pre-creating one here would duplicate the message.
      if (!isSms || saveAs === "draft") {
        msgRecord = await base44.entities.CommMessage.create({
          organization_id: user?.organization_id,
          job_id: job?.id || null,
          job_number: job?.job_number || null,
          job_name: job?.job_name || null,
          customer_id: customer?.id || null,
          customer_name: cust?.name || null,
          channel,
          // Email records are created here, so the direction must be set explicitly —
          // the summary cards and thread view rely on it.
          direction: "outbound",
          status: saveAs === "draft" ? "draft" : "queued",
          to_name: toName,
          to_phone: toPhone,
          to_email: toEmail,
          from_name: actualFromName,
          from_email: actualFromEmail,
          from_phone: fromPhone,
          subject,
          body,
          template_id: selectedTemplateId || null,
          template_name: templateName,
          sent_by_name: actualSentByName,
          email_account_id: effectiveEmailAccountId || null,
          queued_at: new Date().toISOString(),
        });
      }

      if (saveAs === "draft") {
        toast.success("Saved as draft");
        qc.invalidateQueries({ queryKey: ["commMessages"] });
        onSent?.();
        onClose();
        return;
      }

      let sendOk = false;
      let sendError = null;

      if (isSms) {
        // sendSms sends through Telnyx and creates the conversation and the CommMessage.
        const resp = await base44.functions.invoke("sendSms", {
          to: toPhone,
          body,
          customer_id: customer?.id || null,
          job_id: job?.id || null,
          from_name: effectiveFromName,
          to_name: toName || cust?.name || null,
          sent_by_name: null,
          job_number: job?.job_number || null,
          job_name: job?.job_name || null,
        });
        sendOk = !!resp.data?.sent;
        sendError = resp.data?.sent ? null : smsFailureMessage(resp.data?.reason);
      } else if (effectiveEmailAccountId) {
        // Email through a connected conversation account routes through Gmail.
        const resp = await base44.functions.invoke("sendConversationEmail", {
          message_id: msgRecord.id,
          email_account_id: effectiveEmailAccountId,
          to_email: toEmail,
          to_name: toName,
          subject,
          body: body,
          from_name: actualFromName,
          customer_id: customer?.id || null,
          job_id: job?.id || null,
          job_number: job?.job_number || null,
          job_name: job?.job_name || null,
        });
        sendOk = !!resp.data?.ok;
        sendError = resp.data?.error || "Unknown error";
      } else {
        // Email through the sender's own Gmail (falls back to the company sender).
        const html = body
          .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");
        const resp = await base44.functions.invoke("sendGmail", {
          to: toEmail,
          subject,
          html_body: html,
          text_body: body,
          routing_type: "user_message",
          sender_employee_id: myEmployee?.id || null,
        });
        sendOk = !!resp.data?.ok;
        sendError = resp.data?.error || "Unknown error";
      }

      if (sendOk) {
        toast.success(channel === "SMS" ? "SMS sent!" : "Email sent!");
        qc.invalidateQueries({ queryKey: ["commMessages"] });
        onSent?.();
        onClose();
      } else {
        toast.error("Send failed: " + sendError);
        qc.invalidateQueries({ queryKey: ["commMessages"] });
      }
    } catch (err) {
      // If a CommMessage was created but the function call threw, mark it failed so it
      // doesn't sit in 'queued' forever. SMS records are created by sendSms, so none here.
      if (msgRecord?.id) {
        try {
          await base44.entities.CommMessage.update(msgRecord.id, {
            status: "failed",
            error_message: err.message || "Unknown error",
          });
          qc.invalidateQueries({ queryKey: ["commMessages"] });
        } catch { /* best-effort */ }
      }
      toast.error("Send failed: " + (err.message || "Unknown error"));
    } finally {
      setSending(false);
    }
  }

  const segments = smsSegmentCount(body);

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MessageSquare className="w-4 h-4" />
            Send Message to {toName || "Customer"}
          </DialogTitle>
        </DialogHeader>

        {/* Channel Toggle */}
        <div className="flex rounded-lg border overflow-hidden">
          <button
            onClick={() => setChannel("SMS")}
            className={`flex-1 flex items-center justify-center gap-2 py-2 text-sm font-medium transition-colors ${channel === "SMS" ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}
          >
            <MessageSquare className="w-4 h-4" /> SMS
          </button>
          <button
            onClick={() => setChannel("Email")}
            className={`flex-1 flex items-center justify-center gap-2 py-2 text-sm font-medium transition-colors ${channel === "Email" ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}
          >
            <Mail className="w-4 h-4" /> Email
          </button>
        </div>

        <div className="space-y-3">
          {/* To / From */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs">To</Label>
              <Input className="h-8 text-sm" value={toName} onChange={e => setToName(e.target.value)} placeholder="Customer name" />
            </div>
            <div>
              <Label className="text-xs">{channel === "SMS" ? "Phone" : "Email"}</Label>
              {channel === "SMS"
                ? <Input className="h-8 text-sm" value={toPhone} onChange={e => setToPhone(e.target.value)} placeholder="+1..." />
                : <Input className="h-8 text-sm" value={toEmail} onChange={e => setToEmail(e.target.value)} placeholder="email@example.com" />
              }
            </div>
          </div>

          {/* SMS From — smart display */}
          {channel === "SMS" ? (
            <div className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm ${mainSmsNumber ? "bg-muted/40" : "bg-amber-50 border border-amber-200"}`}>
              {mainSmsNumber
                ? <CheckCircle2 className="w-3.5 h-3.5 text-green-600 shrink-0" />
                : <AlertCircle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              }
              <span className={mainSmsNumber ? "text-foreground" : "text-amber-800"}>
                {mainSmsNumber
                  ? <>Sending from: <strong>{formatPhone(mainSmsNumber)}</strong> — Main Business Number</>
                  : "No sending number is set up for this shop."}
              </span>
              {!mainSmsNumber && (
                <a href="/settings" className="ml-auto text-xs text-amber-600 underline shrink-0">Set up in Settings</a>
              )}
            </div>
          ) : (
            /* Email From — admin-managed accounts are the primary sender */
            <div className="space-y-1.5">
              {emailAccounts.length > 0 ? (
                <div>
                  <Label className="text-xs">Send From</Label>
                  <Select
                    value={selectedEmailAccountId || emailAccounts[0]?.id || "system"}
                    onValueChange={val => setSelectedEmailAccountId(val === "system" ? null : val)}
                  >
                    <SelectTrigger className="h-8 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {appSettings?.system_sender_status === "connected" && appSettings?.system_sender_email && (
                        <SelectItem value="system">
                          {appSettings.system_sender_email} — Company Gmail
                        </SelectItem>
                      )}
                      {emailAccounts.map(acct => (
                        <SelectItem key={acct.id} value={acct.id}>
                          {acct.email}
                          {acct.account_type === "shared" ? " — Shared" : ` — ${acct.employee_name || "Personal"}`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm bg-amber-50 border border-amber-200">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  <span className="text-amber-800">
                    No email account configured.
                  </span>
                  {isOwner && (
                    <a href="/settings" className="ml-auto text-xs text-amber-600 underline shrink-0">Configure in Settings</a>
                  )}
                </div>
              )}
            </div>
          )}

          <Separator />

          {/* Template picker */}
          <div>
            <Label className="text-xs">Start from Template</Label>
            <Select value={selectedTemplateId} onValueChange={applyTemplate}>
              <SelectTrigger className="h-8 text-sm">
                <SelectValue placeholder="Choose a template…" />
              </SelectTrigger>
              <SelectContent>
                {templates
                  .filter(t => t.channel === channel || t.channel === "Both")
                  .map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)
                }
              </SelectContent>
            </Select>
          </div>

          {/* Subject (email only) */}
          {channel === "Email" && (
            <div>
              <Label className="text-xs">Subject</Label>
              <Input className="h-8 text-sm" value={subject} onChange={e => setSubject(e.target.value)} placeholder="Email subject…" />
            </div>
          )}

          {/* Body */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <Label className="text-xs">Message</Label>
              <button
                onClick={() => setShowMergeFields(v => !v)}
                className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              >
                <Plus className="w-3 h-3" /> Merge Fields <ChevronDown className="w-3 h-3" />
              </button>
            </div>
            {showMergeFields && (
              <div className="flex flex-wrap gap-1 mb-2 p-2 bg-muted/40 rounded-lg border">
                {MERGE_FIELDS.map(f => (
                  <button
                    key={f.key}
                    onClick={() => insertMergeField(f.key)}
                    className="text-[10px] px-1.5 py-0.5 rounded border bg-card hover:bg-accent/20 font-mono"
                  >
                    {f.key}
                  </button>
                ))}
              </div>
            )}
            <Textarea
              ref={textareaRef}
              className="w-full p-3 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-ring bg-background"
              value={body}
              onChange={e => setBody(e.target.value)}
              placeholder={channel === "SMS" ? "Type your SMS message…" : "Type your email message…"}
              maxHeight={160}
            />
            {channel === "SMS" && (
              <p className="text-xs text-muted-foreground mt-1">{body.length} chars · {segments} SMS segment{segments !== 1 ? "s" : ""}</p>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex gap-2 pt-2">
          <Button
            onClick={() => handleSend("sent")}
            disabled={sending}
            className="flex-1 gap-2"
          >
            <Send className="w-4 h-4" />
            {sending ? "Sending…" : "Send Now"}
          </Button>
          <Button
            variant="outline"
            onClick={() => handleSend("draft")}
            disabled={sending}
            className="gap-1.5"
          >
            <FileText className="w-4 h-4" /> Draft
          </Button>
          <Button variant="ghost" onClick={onClose}><X className="w-4 h-4" /></Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}