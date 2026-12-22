import React, { useState, useRef, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Send, MessageSquare, RefreshCw, AlertCircle, Paperclip, Camera, Loader2 } from "lucide-react";
import MessageMedia from "./MessageMedia";
import ChannelChip from "./ChannelChip";
import { format, parseISO, isValid } from "date-fns";
import { toast } from "sonner";
import { useAssignedSmsNumber, formatPhone } from "@/lib/useAssignedSmsNumber";
import { smsFailureMessage } from "@/lib/smsSendErrors";

function JobTagPill({ jobNumber, jobName, align = "end" }) {
  if (!jobNumber) return null;
  return (
    <div className={`flex mb-1 ${align === "start" ? "justify-start" : "justify-end"}`}>
      <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 font-medium">
        {jobNumber}{jobName ? ` — ${jobName}` : ""}
      </span>
    </div>
  );
}

function DeliveryStatus({ status }) {
  if (status === "delivered") return <span className="text-[10px] text-muted-foreground">Delivered</span>;
  if (status === "sent") return <span className="text-[10px] text-muted-foreground">Sent</span>;
  if (status === "failed") return <span className="text-[10px] text-red-500">Failed</span>;
  return null;
}

function MessageBubble({ msg, customerName }) {
  const isInbound = msg.direction === "inbound";
  const time = msg.sent_at || msg.created_date;

  return (
    <div className={`flex flex-col ${isInbound ? "items-start" : "items-end"} mb-3`}>
      {/* Job tag above any message that carries a job */}
      {msg.job_number && (
        <JobTagPill jobNumber={msg.job_number} jobName={msg.job_name} align={isInbound ? "start" : "end"} />
      )}

      <div className={`max-w-[75%] ${isInbound ? "" : ""}`}>
        {/* Sender name */}
        <p className={`text-[10px] text-muted-foreground mb-1 ${isInbound ? "pl-1" : "pr-1 text-right"}`}>
          {isInbound ? (customerName || msg.from_name || "Customer") : (msg.from_name || "Your Team")}
        </p>

        {/* Photos, videos and files */}
        {msg.attachments?.length > 0 && (
          <div className={isInbound ? "" : "flex justify-end"}>
            <MessageMedia attachments={msg.attachments} />
          </div>
        )}

        {/* Bubble */}
        {msg.body?.trim() && (
          <div className={`px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed ${
            isInbound
              ? "bg-muted text-foreground rounded-tl-sm"
              : "bg-primary text-primary-foreground rounded-tr-sm"
          }`}>
            {msg.body}
          </div>
        )}

        {/* Channel marker + time + delivery status */}
        <div className={`flex items-center gap-1.5 mt-1 ${isInbound ? "pl-1" : "pr-1 justify-end"}`}>
          <ChannelChip channel="SMS" />
          {time && isValid(parseISO(time)) && (
            <span className="text-[10px] text-muted-foreground">
              {format(parseISO(time), "MMM d, h:mm a")}
            </span>
          )}
          {!isInbound && <DeliveryStatus status={msg.status} />}
        </div>
      </div>
    </div>
  );
}

// `threadPhone` powers a number that has no customer record yet: the thread is read and
// replied to by phone number instead of customer_id.
export default function CustomerSMSThread({ customer, jobFilter = null, threadPhone = null }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const bottomRef = useRef(null);
  const [replyText, setReplyText] = useState("");
  const [sending, setSending] = useState(false);
  const [attachments, setAttachments] = useState([]);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef(null);

  const threadNumber = customer?.phone || threadPhone || null;
  const threadLabel = customer?.name || formatPhone(threadNumber);

  const { myEmployee, mainNumber } = useAssignedSmsNumber(user?.email, true);

  // sendSms resolves the sending number server-side: the thread's number when one exists,
  // else the shop's main active number.
  const effectiveFromPhone = mainNumber?.phone_number || "";
  const effectiveFromName = myEmployee?.preferred_name || myEmployee?.name || user?.full_name || "High Country Metal Works";
  const usingMainFallback = !mainNumber?.phone_number;

  const { data: messages = [], isLoading, refetch } = useQuery({
    queryKey: ["commMessages", "sms", customer?.id || threadPhone],
    queryFn: () => customer?.id
      ? base44.entities.CommMessage.filter({ customer_id: customer.id, channel: { $in: ["SMS", "MMS"] } })
      : base44.entities.CommMessage.filter({
          $or: [{ from_phone: threadPhone }, { to_phone: threadPhone }],
        }, "-created_date", 200),
    enabled: !!customer?.id || !!threadPhone,
    refetchInterval: 15000,
  });

  const sorted = [...messages].sort((a, b) =>
    ((a.sent_at || a.created_date) || "").localeCompare((b.sent_at || b.created_date) || "")
  );

  // Scroll to bottom on new messages
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [sorted.length]);

  async function handleFiles(e) {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setUploading(true);
    try {
      const uploaded = [];
      for (const file of files) {
        // Stored privately; the file is signed when sent and again when displayed.
        const { file_uri } = await base44.integrations.Core.UploadPrivateFile({ file });
        if (file_uri) uploaded.push({ url: file_uri, name: file.name, type: file.type });
      }
      setAttachments(prev => [...prev, ...uploaded]);
    } catch (err) {
      toast.error(err?.message || "Could not upload that file.");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  async function handleSend() {
    if (!replyText.trim() && !attachments.length) return;
    if (!threadNumber) { toast.error("No phone number on this thread"); return; }

    setSending(true);

    try {
      // sendSms creates both the CommMessage and its conversation.
      const resp = await base44.functions.invoke("sendSms", {
        to: threadNumber,
        body: replyText,
        ...(attachments.length ? { attachments } : {}),
        ...(customer?.id ? { customer_id: customer.id } : {}),
        from_name: effectiveFromName,
        to_name: customer?.name || threadLabel,
      });

      if (resp.data?.sent) {
        setReplyText("");
        setAttachments([]);
        toast.success(attachments.length ? "Message sent!" : "SMS sent!");
        qc.invalidateQueries({ queryKey: ["commMessages", "sms", customer?.id || threadPhone] });
        qc.invalidateQueries({ queryKey: ["commMessages-all"] });
      } else {
        toast.error(smsFailureMessage(resp.data?.reason));
      }
    } catch (err) {
      toast.error(smsFailureMessage(err.response?.data?.reason || err.message));
    } finally {
      setSending(false);
    }
  }

  function handleKeyDown(e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  if (!threadNumber) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
        <MessageSquare className="w-8 h-8 mb-2 opacity-30" />
        <p className="text-sm">No phone number on file for this customer.</p>
        <p className="text-xs mt-1">Add a phone number to the customer profile to enable SMS.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-[400px]">
      {/* Thread header */}
      <div className="flex items-center justify-between px-4 py-2.5 border-b bg-muted/20 shrink-0">
        <div>
          <div className="flex items-center gap-1.5">
            <ChannelChip channel="SMS" />
            <p className="text-sm font-semibold">{threadLabel}</p>
          </div>
          <p className="text-xs text-muted-foreground">{formatPhone(threadNumber) || threadNumber}</p>
        </div>
        <button onClick={() => refetch()} className="text-muted-foreground hover:text-foreground p-1.5 rounded-md hover:bg-muted">
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-1">
        {isLoading && (
          <p className="text-sm text-muted-foreground text-center py-8">Loading messages…</p>
        )}
        {!isLoading && sorted.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
            <MessageSquare className="w-8 h-8 mb-2 opacity-30" />
            <p className="text-sm">No SMS history yet.</p>
            <p className="text-xs mt-1">Send a message below to start the conversation.</p>
          </div>
        )}
        {sorted.map(msg => (
          <MessageBubble key={msg.id} msg={msg} customerName={threadLabel} />
        ))}
        <div ref={bottomRef} />
      </div>

      {/* Reply composer */}
      <div className="px-4 py-3 border-t bg-background shrink-0">
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-2">
            {attachments.map((att, i) => (
              <div key={att.url || i} className="relative">
                <MessageMedia attachments={[att]} compact />
                <button
                  onClick={() => setAttachments(prev => prev.filter((_, j) => j !== i))}
                  aria-label={`Remove ${att.name}`}
                  className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-destructive text-destructive-foreground rounded-full flex items-center justify-center text-[10px]"
                >×</button>
              </div>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2">
          <input
            ref={fileRef}
            type="file"
            multiple
            accept="image/*,video/*"
            className="hidden"
            onChange={handleFiles}
          />
          <input
            id="sms-media-input"
            type="file"
            multiple
            accept="image/*,video/*"
            capture="environment"
            className="hidden"
            onChange={handleFiles}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            aria-label="Attach photo or video"
            title="Attach photo or video"
            className="h-[44px] w-8 flex items-center justify-center text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted transition-colors shrink-0 disabled:opacity-50"
          >
            {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Paperclip className="w-4 h-4" />}
          </button>
          <label
            htmlFor="sms-media-input"
            title="Take a photo"
            className="md:hidden h-[44px] w-8 flex items-center justify-center text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted transition-colors shrink-0 cursor-pointer"
          >
            <Camera className="w-4 h-4" />
          </label>
          <Textarea
            className="flex-1 p-2.5 text-sm border rounded-xl focus:outline-none focus:ring-2 focus:ring-ring bg-background leading-relaxed"
            placeholder="Type a message… (Enter to send)"
            value={replyText}
            onChange={e => setReplyText(e.target.value)}
            onKeyDown={handleKeyDown}
            maxHeight={160}
          />
          <Button
            size="sm"
            onClick={handleSend}
            disabled={sending || uploading || (!replyText.trim() && !attachments.length)}
            className="h-[44px] w-[44px] p-0 rounded-xl shrink-0"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </Button>
        </div>
        <div className={`flex items-center gap-1.5 mt-1.5 text-[10px] ${usingMainFallback ? "text-amber-600" : "text-muted-foreground"}`}>
          {usingMainFallback && <AlertCircle className="w-3 h-3" />}
          <span>
            Sending from: {formatPhone(effectiveFromPhone) || "—"}
            {!usingMainFallback && " — Main Business Number"}
          </span>
          {usingMainFallback && (
            <a href="/settings" className="underline ml-1">Set up a number</a>
          )}
        </div>
      </div>
    </div>
  );
}