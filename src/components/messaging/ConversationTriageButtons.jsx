import React from "react";
import { Archive, ArchiveRestore, ShieldAlert, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { useConversationStatus } from "@/hooks/useConversationStatus";

// One-click triage on a row: Archive / Mark spam, or the reversible undo when it sits in a bucket.
export default function ConversationTriageButtons({ conversationId, status: initialStatus = "open", className = "" }) {
  const { status, setStatus, busy } = useConversationStatus(conversationId, initialStatus);
  if (!conversationId) return null;

  const btn = "p-0.5 rounded text-muted-foreground/50 hover:text-foreground transition-colors disabled:opacity-50";

  return (
    <div
      className={cn("flex items-center gap-0.5", className)}
      onClick={(e) => e.stopPropagation()}
    >
      {status === "open" && (
        <>
          <button className={btn} title="Archive thread" disabled={busy} onClick={() => setStatus("archived")}>
            <Archive className="w-3.5 h-3.5" />
          </button>
          <button
            className={cn(btn, "hover:text-destructive")}
            title="Mark as spam"
            disabled={busy}
            onClick={() => setStatus("spam")}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
          </button>
        </>
      )}
      {status === "archived" && (
        <button className={btn} title="Unarchive" disabled={busy} onClick={() => setStatus("open")}>
          <ArchiveRestore className="w-3.5 h-3.5" />
        </button>
      )}
      {status === "spam" && (
        <button
          className={cn(btn, "text-destructive/70 hover:text-destructive")}
          title="Not spam"
          disabled={busy}
          onClick={() => setStatus("open")}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}