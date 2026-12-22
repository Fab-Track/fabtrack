import { useQuery, useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { toast } from "sonner";

/**
 * Shop-wide star for a conversation thread. Stored on the canonical Conversation row so every
 * org user sees the same stars. (Customer.is_starred is deprecated and no longer read here.)
 */
export function useConversationStar(conversationId) {
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ["conversation", conversationId],
    queryFn: () => base44.entities.Conversation.get(conversationId),
    enabled: !!conversationId,
    staleTime: 30000,
  });

  const starred = !!data?.is_starred;

  async function toggle() {
    if (!conversationId) return;
    try {
      // Guarded endpoint: the entity itself is service-role write only.
      await base44.functions.invoke("toggleConversationStar", { conversation_id: conversationId });
      qc.invalidateQueries({ queryKey: ["conversation", conversationId] });
      qc.invalidateQueries({ queryKey: ["conversations"] });
    } catch {
      toast.error("Could not update star");
    }
  }

  return { starred, toggle };
}