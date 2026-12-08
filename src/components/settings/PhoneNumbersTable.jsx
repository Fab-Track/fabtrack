import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Phone, Trash2, AlertCircle, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";

function formatPhone(e164) {
  if (!e164) return "";
  const digits = e164.replace(/\D/g, "");
  if (digits.length === 11 && digits[0] === "1") {
    return `(${digits.slice(1,4)}) ${digits.slice(4,7)}-${digits.slice(7)}`;
  }
  return e164;
}

export default function PhoneNumbersTable() {
  const qc = useQueryClient();
  const [reassignDialog, setReassignDialog] = useState(null); // { numberId, fromName, toEmployeeId, toName, phoneDisplay }

  const [orgId, setOrgId] = useState(null);
  React.useEffect(() => {
    base44.auth.me().then(u => setOrgId(u?.organization_id || null)).catch(() => {});
  }, []);

  const { data: phoneNumbers = [], isLoading } = useQuery({
    queryKey: ["twilioPhoneNumbers", orgId],
    queryFn: () => orgId ? base44.entities.TwilioPhoneNumber.filter({ organization_id: orgId }, "sort_order", 50) : [],
    enabled: !!orgId,
  });

  const { data: employees = [] } = useQuery({
    queryKey: ["employees", orgId],
    queryFn: () => orgId ? base44.entities.Employee.filter({ organization_id: orgId }, "-created_date", 100) : [],
    enabled: !!orgId,
  });

  const activeEmployees = employees.filter(e => e.is_active !== false && e.employment_status !== "Terminated");

  // Map: employee_id -> phone number record (for "already assigned" checks)
  const assignedMap = {};
  phoneNumbers.forEach(n => {
    if (n.assigned_employee_id) assignedMap[n.assigned_employee_id] = n;
  });

  async function handleRemove(number) {
    if (!confirm(`Remove ${formatPhone(number.phone_number)} from FabTrack?`)) return;
    await base44.functions.invoke("managePhoneNumbers", { action: "removeNumber", number_id: number.id });
    qc.invalidateQueries({ queryKey: ["twilioPhoneNumbers"] });
    qc.invalidateQueries({ queryKey: ["employees"] });
    toast.success("Number removed");
  }

  async function handleAssign(number, newEmployeeId) {
    const newEmp = activeEmployees.find(e => e.id === newEmployeeId);
    const currentlyAssigned = number.assigned_employee_id
      ? activeEmployees.find(e => e.id === number.assigned_employee_id)
      : null;

    // If already assigned to someone else, show confirmation
    if (currentlyAssigned && currentlyAssigned.id !== newEmployeeId) {
      setReassignDialog({
        numberId: number.id,
        fromName: currentlyAssigned.name,
        toEmployeeId: newEmployeeId,
        toName: newEmp?.name || "",
        phoneDisplay: formatPhone(number.phone_number),
      });
      return;
    }

    await doAssign(number.id, newEmployeeId, newEmp?.name);
  }

  async function doAssign(numberId, employeeId, employeeName) {
    await base44.functions.invoke("managePhoneNumbers", {
      action: "assignNumber",
      number_id: numberId,
      employee_id: employeeId || null,
      employee_name: employeeName || null,
    });
    qc.invalidateQueries({ queryKey: ["twilioPhoneNumbers"] });
    qc.invalidateQueries({ queryKey: ["employees"] });
    toast.success(employeeId ? `Assigned to ${employeeName}` : "Number unassigned");
    setReassignDialog(null);
  }

  // Sort: main first, then by creation
  const sorted = [...phoneNumbers].sort((a, b) => {
    if (a.is_main && !b.is_main) return -1;
    if (!a.is_main && b.is_main) return 1;
    return 0;
  });

  return (
    <div className="space-y-3">
      <div>
        <h4 className="text-sm font-semibold">Phone Numbers</h4>
        <p className="text-xs text-muted-foreground">Assign your shop's phone numbers to team members for outgoing SMS</p>
      </div>

      {isLoading ? (
        <p className="text-xs text-muted-foreground py-4 text-center">Loading…</p>
      ) : sorted.length === 0 ? (
        <div className="border border-dashed rounded-xl py-8 text-center text-muted-foreground">
          <Phone className="w-6 h-6 mx-auto mb-2 opacity-30" />
          <p className="text-sm">No phone numbers yet</p>
          <p className="text-xs mt-1">Numbers on your shop's texting account appear here</p>
        </div>
      ) : (
        <div className="border rounded-xl overflow-hidden">
          {/* Header */}
          <div className="grid grid-cols-[1.5fr_1.5fr_1fr_auto] gap-3 px-4 py-2 bg-muted/30 border-b text-xs font-medium text-muted-foreground">
            <span>Phone Number</span>
            <span>Assigned To</span>
            <span>Status</span>
            <span></span>
          </div>
          {sorted.map(num => {
            const isAssigned = !!num.assigned_employee_id;
            return (
              <div key={num.id} className="grid grid-cols-[1.5fr_1.5fr_1fr_auto] gap-3 px-4 py-3 border-b last:border-0 items-center">
                {/* Phone number */}
                <div>
                  <p className="text-sm font-mono font-medium">{formatPhone(num.phone_number)}</p>
                  {num.is_main && (
                    <span className="text-[10px] text-accent font-semibold">Main Business Number</span>
                  )}
                  {num.friendly_name && !num.is_main && (
                    <p className="text-[10px] text-muted-foreground">{num.friendly_name}</p>
                  )}
                </div>

                {/* Assigned To dropdown */}
                <div>
                  <Select
                    value={num.assigned_employee_id || "unassigned"}
                    onValueChange={(val) => handleAssign(num, val === "unassigned" ? null : val)}
                  >
                    <SelectTrigger className="h-8 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="unassigned">Unassigned</SelectItem>
                      {activeEmployees.map(emp => {
                        const otherNum = assignedMap[emp.id];
                        const alreadyAssignedElsewhere = otherNum && otherNum.id !== num.id;
                        return (
                          <SelectItem
                            key={emp.id}
                            value={emp.id}
                            disabled={alreadyAssignedElsewhere}
                            className={alreadyAssignedElsewhere ? "opacity-50" : ""}
                          >
                            {emp.name}
                            {alreadyAssignedElsewhere ? ` (${formatPhone(otherNum.phone_number)})` : ""}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </div>

                {/* Status badge */}
                <div>
                  {isAssigned ? (
                    <Badge className="bg-green-100 text-green-700 border-green-200 gap-1 text-[10px]">
                      <CheckCircle2 className="w-3 h-3" /> Active
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-muted-foreground text-[10px]">
                      Unassigned
                    </Badge>
                  )}
                </div>

                {/* Actions */}
                <div className="flex gap-1">
                  <button
                    onClick={() => handleRemove(num)}
                    className="p-1.5 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive"
                    title="Remove from FabTrack"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Reassign Confirmation Dialog */}
      <Dialog open={!!reassignDialog} onOpenChange={() => setReassignDialog(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Reassign Phone Number</DialogTitle>
          </DialogHeader>
          {reassignDialog && (
            <div className="space-y-4">
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-800">
                <AlertCircle className="w-4 h-4 inline mr-1.5" />
                Reassign <strong>{reassignDialog.phoneDisplay}</strong> from <strong>{reassignDialog.fromName}</strong> to <strong>{reassignDialog.toName}</strong>?
                <p className="mt-1 text-xs">Future customer replies to this number will route to {reassignDialog.toName}.</p>
              </div>
              <div className="flex gap-2">
                <Button
                  onClick={() => doAssign(reassignDialog.numberId, reassignDialog.toEmployeeId, reassignDialog.toName)}
                  className="flex-1"
                >
                  Confirm Reassign
                </Button>
                <Button variant="outline" onClick={() => setReassignDialog(null)}>Cancel</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}