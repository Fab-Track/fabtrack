import React, { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Loader2, Search, UserPlus } from "lucide-react";
import { formatPhoneDisplay } from "@/lib/phoneFormat";
import { toast } from "sonner";

// Turns an unknown-number thread into a customer thread: either a brand-new customer named
// after the number (or a typed name), or an existing customer the number belongs to.
export default function LinkCustomerDialog({ open, onClose, phone, email, onLinked }) {
  const qc = useQueryClient();
  const threadEmail = String(email || "").trim();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [emailInput, setEmailInput] = useState(threadEmail);
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [linkingId, setLinkingId] = useState(null);

  const label = formatPhoneDisplay(phone) || phone || threadEmail || "this thread";

  const { data: customers = [] } = useQuery({
    queryKey: ["customers-list"],
    queryFn: () => base44.entities.Customer.list("name", 300),
    enabled: open,
    staleTime: 60000,
  });

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return customers
      .filter((c) => (c.name || "").toLowerCase().includes(q)
        || formatPhoneDisplay(c.phone).includes(q))
      .slice(0, 8);
  }, [customers, search]);

  function refresh() {
    qc.invalidateQueries({ queryKey: ["customers-list"] });
    qc.invalidateQueries({ queryKey: ["contact-phone-index"] });
    qc.invalidateQueries({ queryKey: ["commMessages-all"] });
    qc.invalidateQueries({ queryKey: ["callLogs-all"] });
    qc.invalidateQueries({ queryKey: ["conversations"] });
  }

  async function handleCreate() {
    setCreating(true);
    try {
      const res = await base44.functions.invoke("linkUnknownThread", {
        phone: phone || null,
        email: emailInput.trim() || threadEmail || null,
        first_name: firstName.trim() || null,
        last_name: lastName.trim() || null,
      });
      const customer = res.data?.customer;
      if (!customer) throw new Error(res.data?.error || "Could not add customer");
      refresh();
      toast.success(`Added ${customer.name}`);
      setFirstName("");
      setLastName("");
      setEmailInput("");
      onLinked?.(customer);
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.error || err.message || "Could not add customer");
    } finally {
      setCreating(false);
    }
  }

  async function handleLink(customer) {
    setLinkingId(customer.id);
    try {
      const res = await base44.functions.invoke("linkUnknownThread", {
        phone: phone || null,
        email: threadEmail || null,
        customer_id: customer.id,
      });
      if (res.data?.error) throw new Error(res.data.error);
      refresh();
      toast.success(`Linked to ${customer.name}`);
      onLinked?.(res.data?.customer || customer);
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.error || err.message || "Could not link customer");
    } finally {
      setLinkingId(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">Add as customer</DialogTitle>
          <DialogDescription className="text-xs">
            Thread with {label}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            New customer
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Input
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder="First name"
              className="h-9 text-sm"
              autoFocus
            />
            <Input
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              placeholder="Last name"
              className="h-9 text-sm"
            />
          </div>
          <Input
            type="email"
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            placeholder="Email (optional)"
            className="h-9 text-sm"
          />
          <Button
            size="sm"
            onClick={handleCreate}
            disabled={creating || (!firstName.trim() && !lastName.trim())}
            className="h-9 w-full gap-1.5"
          >
            {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
            Create Customer
          </Button>
          <p className="text-[11px] text-muted-foreground">
            Saved with {label} as the {phone ? "phone number" : "email address"}.
          </p>
        </div>

        <div className="flex items-center gap-2 py-1">
          <div className="h-px flex-1 bg-border" />
          <span className="text-[10px] uppercase tracking-wide text-muted-foreground">or link existing</span>
          <div className="h-px flex-1 bg-border" />
        </div>

        <div>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customers by name or phone…"
              className="h-9 pl-8 text-sm"
            />
          </div>
          {search.trim() && (
            <div className="mt-1.5 max-h-56 overflow-y-auto rounded-md border divide-y">
              {matches.length === 0 && (
                <p className="text-xs text-muted-foreground px-3 py-2">No customers match.</p>
              )}
              {matches.map((c) => (
                <button
                  key={c.id}
                  onClick={() => handleLink(c)}
                  disabled={!!linkingId}
                  className="w-full text-left px-3 py-2 hover:bg-muted/60 disabled:opacity-50"
                >
                  <p className="text-xs font-medium truncate">{c.name}</p>
                  {c.phone && (
                    <p className="text-[11px] text-muted-foreground">{formatPhoneDisplay(c.phone)}</p>
                  )}
                  {linkingId === c.id && (
                    <Loader2 className="w-3 h-3 animate-spin text-muted-foreground" />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}