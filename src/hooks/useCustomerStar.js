import { useQuery, useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { toast } from "sonner";

/**
 * Shop-wide star for a customer. Stored on the Customer record so every org user
 * sees the same stars.
 */
export function useCustomerStar(customerId) {
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ["customer", customerId],
    queryFn: () => base44.entities.Customer.get(customerId),
    enabled: !!customerId,
    staleTime: 30000,
  });

  const starred = !!data?.is_starred;

  async function toggle() {
    if (!customerId) return;
    try {
      await base44.entities.Customer.update(customerId, { is_starred: !starred });
      qc.invalidateQueries({ queryKey: ["customer", customerId] });
      qc.invalidateQueries({ queryKey: ["customers-list"] });
    } catch {
      toast.error("Could not update star");
    }
  }

  return { starred, toggle };
}