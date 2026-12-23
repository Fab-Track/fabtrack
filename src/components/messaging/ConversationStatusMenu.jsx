import React from "react";
import { Archive, ArchiveRestore, ShieldAlert, ShieldCheck, MoreVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useConversationStatus } from "@/hooks/useConversationStatus";

// Header-level triage for the open thread: Archive / Mark spam, or the reversible undo.
export default function ConversationStatusMenu({ conversationId, status: initialStatus = "open" }) {
  const { status, setStatus, busy } = useConversationStatus(conversationId, initialStatus);
  if (!conversationId) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="h-7 text-xs gap-1.5" disabled={busy}>
          <MoreVertical className="w-3 h-3" /> Triage
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {status === "open" && (
          <>
            <DropdownMenuItem onSelect={() => setStatus("archived")}>
              <Archive className="w-3.5 h-3.5 mr-2" /> Archive
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setStatus("spam")} className="text-destructive focus:text-destructive">
              <ShieldAlert className="w-3.5 h-3.5 mr-2" /> Mark spam
            </DropdownMenuItem>
          </>
        )}
        {status === "archived" && (
          <DropdownMenuItem onSelect={() => setStatus("open")}>
            <ArchiveRestore className="w-3.5 h-3.5 mr-2" /> Unarchive
          </DropdownMenuItem>
        )}
        {status === "spam" && (
          <DropdownMenuItem onSelect={() => setStatus("open")}>
            <ShieldCheck className="w-3.5 h-3.5 mr-2" /> Not spam
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}