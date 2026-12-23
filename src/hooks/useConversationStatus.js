import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { toast } from "sonner";

// Triage state for one thread: open | archived | spam. Writes go through the guarded endpoint —
// the Conversation entity itself is service-role write only. Nothing is ever deleted.
export function useConversationStatus(conversationId, initial = "open") {
  const qc = useQueryClient();
  const [status, setLocalStatus] = useState(initial);
  const [busy, setBusy] = useState(false);

  // Following the selection: another thread's state replaces the last one.
  useEffect(() => {
    setLocalStatus(initial);
  }, [initial, conversationId]);

  async function setStatus(next) {
    if (!conversationId || busy || next === status) return;
    setBusy(true);
    try {
      await base44.functions.invoke("setConversationStatus", {
        conversation_id: conversationId,
        status: next,
      });
      setLocalStatus(next);
      qc.invalidateQueries({ queryKey: ["conversations"] });
      qc.invalidateQueries({ queryKey: ["conversation"] });
      toast.success(
        next === "archived" ? "Thread archived"
          : next === "spam" ? "Marked as spam"
            : "Thread reopened",
      );
    } catch (err) {
      toast.error(err.response?.data?.error || err.message || "Could not update thread");
    } finally {
      setBusy(false);
    }
  }

  return { status, setStatus, busy };
}