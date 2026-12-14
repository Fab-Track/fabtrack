import React, { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Send, Mail, AlertCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";

// In-thread email reply. Sends through the shared inbox the thread lives on and
// keeps the Gmail thread intact (threadId + In-Reply-To/References).
export default function EmailReplyComposer({ customer, thread = null, onSent }) {
  const qc = useQueryClient();
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const fallback = customer?.email
      || (customer?.contacts || []).find(c => c.is_primary)?.email
      || (customer?.contacts || [])[0]?.email
      || "";
    setTo(thread?.customerEmail || fallback);
    setSubject(thread ? `Re: ${thread.subject}` : "");
  }, [customer?.id, thread?.id, thread?.subject, thread?.customerEmail]);

  const canSend = !!thread?.accountId && !!to.trim() && !!subject.trim() && !!body.trim() && !sending;

  async function handleSend() {
    if (!canSend) return;
    setSending(true);
    try {
      const resp = await base44.functions.invoke("sendGmail", {
        from_account_id: thread.accountId,
        to: to.trim(),
        subject: subject.trim(),
        body,
        gmail_thread_id: thread.gmail_thread_id || null,
        in_reply_to_message_id: thread.lastMessageId || null,
        customer_id: customer?.id || null,
        customer_name: customer?.name || null,
        to_name: customer?.name || null,
      });

      if (resp.data?.ok) {
        setBody("");
        toast.success("Email sent");
        qc.invalidateQueries({ queryKey: ["commMessages"] });
        onSent?.();
      } else {
        toast.error(resp.data?.error || "Email failed to send");
      }
    } catch (err) {
      toast.error(err.response?.data?.error || err.message || "Email failed to send");
    } finally {
      setSending(false);
    }
  }

  function handleKeyDown(e) {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      handleSend();
    }
  }

  if (!thread?.accountId) {
    return (
      <div className="px-4 py-3 border-t bg-muted/20 shrink-0">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Mail className="w-3.5 h-3.5" />
          No connected inbox is linked to this thread yet — use Compose to send a new email.
        </div>
      </div>
    );
  }

  return (
    <div className="px-4 py-3 border-t bg-background shrink-0 space-y-2">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">To</Label>
          <Input
            className="h-8 text-sm"
            value={to}
            onChange={e => setTo(e.target.value)}
            placeholder="customer@example.com"
          />
        </div>
        <div>
          <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Subject</Label>
          <Input
            className="h-8 text-sm"
            value={subject}
            onChange={e => setSubject(e.target.value)}
            placeholder="Subject"
          />
        </div>
      </div>

      <div className="flex items-end gap-2">
        <Textarea
          className="flex-1 p-2.5 text-sm border rounded-xl focus:outline-none focus:ring-2 focus:ring-ring bg-background leading-relaxed"
          placeholder="Write your reply… (⌘/Ctrl + Enter to send)"
          value={body}
          onChange={e => setBody(e.target.value)}
          onKeyDown={handleKeyDown}
          maxHeight={180}
        />
        <Button
          size="sm"
          onClick={handleSend}
          disabled={!canSend}
          className="h-[44px] w-[44px] p-0 rounded-xl shrink-0"
          title="Send email"
        >
          {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
        </Button>
      </div>

      <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
        <AlertCircle className="w-3 h-3 shrink-0" />
        <span>
          Sending from: <strong>{thread.accountEmail || "connected inbox"}</strong>
          {thread.gmail_thread_id ? " · stays in the same Gmail thread" : ""}
        </span>
      </div>
    </div>
  );
}