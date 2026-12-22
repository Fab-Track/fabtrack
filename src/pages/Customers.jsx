import React, { useState, useMemo, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSearchParams, useNavigate } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Plus, Search, Phone, Mail, MapPin, Building2,
  DollarSign, Briefcase, TrendingUp, ArrowLeft,
  ChevronRight, ArrowUpDown, Send, Pencil, Trash2, Edit2, Hammer, Archive, ArchiveRestore
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import NewCustomerDialog from "@/components/customers/NewCustomerDialog";
import CustomerCommTab from "@/components/comms/CustomerCommTab";
import CallButton from "@/components/calls/CallButton";
import CallLogList from "@/components/calls/CallLogList";
import MessageComposerModal from "@/components/comms/MessageComposerModal";
import CustomerTransactionsTab from "@/components/customers/CustomerTransactionsTab";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { format, parseISO, isValid } from "date-fns";
import { PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";
import { STATUS_COLORS } from "@/lib/jobHelpers";
import { fetchAllPaged } from "@/lib/paginate";
import OutstandingAgingCard from "@/components/customers/OutstandingAgingCard";
import CustomerFollowUpsCard from "@/components/customers/CustomerFollowUpsCard";
import PaymentBehaviorCard from "@/components/customers/PaymentBehaviorCard";
import QuickActionsBar from "@/components/customers/QuickActionsBar";
import CustomerARSummaryBar from "@/components/customers/CustomerARSummaryBar";
import CustomerContactsSection from "@/components/customers/CustomerContactsSection";
import CustomerContactsDirectory from "@/components/customers/CustomerContactsDirectory";
import CustomerLocationsDirectory from "@/components/customers/CustomerLocationsDirectory";
import CustomerAccountBilling from "@/components/customers/CustomerAccountBilling";
import CustomerNotesCard from "@/components/customers/CustomerNotesCard";
import DeleteCustomerDialog from "@/components/customers/DeleteCustomerDialog";
import CoiBadge, { isCoiExpiringSoon } from "@/components/customers/CoiBadge";
import { useOrgFilter, useWriteOrgId } from "@/lib/orgContext";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { formatPhoneDisplay } from "@/lib/phoneFormat";

const JOB_TYPE_COLORS = ["#3b82f6", "#f97316", "#a855f7", "#10b981", "#84cc16", "#ef4444"];

const CUSTOMER_TYPES = [
  "Homeowner",
  "General Contractor",
  "Builder / Developer",
  "Commercial Business",
  "Subcontractor",
  "Other",
];

function StatCard({ icon: Icon, label, value, sub, color = "text-foreground" }) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs text-muted-foreground mb-1">{label}</p>
            <p className={`text-xl font-bold ${color}`}>{value}</p>
            {sub && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
          </div>
          <Icon className="w-5 h-5 text-muted-foreground/40 mt-0.5" />
        </div>
      </CardContent>
    </Card>
  );
}

// ── Customer Type Badge ────────────────────────────────────────────────────────
function TypeBadge({ type }) {
  if (!type) return null;
  const colorMap = {
    "Homeowner": "bg-blue-100 text-blue-700 border-blue-200",
    "General Contractor": "bg-purple-100 text-purple-700 border-purple-200",
    "Builder / Developer": "bg-green-100 text-green-700 border-green-200",
    "Commercial Business": "bg-orange-100 text-orange-700 border-orange-200",
    "Subcontractor": "bg-yellow-100 text-yellow-700 border-yellow-200",
    "Other": "bg-gray-100 text-gray-600 border-gray-200",
  };
  return (
    <Badge className={`text-[10px] border ${colorMap[type] || "bg-gray-100 text-gray-600 border-gray-200"}`}>
      {type}
    </Badge>
  );
}

// ── Customer Detail Panel ──────────────────────────────────────────────────────
function CustomerDetail({ customer, allJobs, allInvoices, onBack, onUpdated }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [editingType, setEditingType] = useState(false);
  const [activeTab, setActiveTab] = useState("overview");
  const [composerOpen, setComposerOpen] = useState(false);
  const [editSheetOpen, setEditSheetOpen] = useState(false);
  const [editForm, setEditForm] = useState({
    name: customer.name || "",
    phone: customer.phone || "",
    email: customer.email || "",
    address_street: customer.address_street || "",
    address_city: customer.address_city || "",
    address_state: customer.address_state || "",
    address_zip: customer.address_zip || "",
  });
  const [editSaving, setEditSaving] = useState(false);

  const customerJobs = useMemo(() =>
    allJobs.filter(j => j.customer_id === customer.id || j.customer_name === customer.name)
      .sort((a, b) => (b.created_date || "").localeCompare(a.created_date || "")),
    [allJobs, customer]
  );

  const customerInvoices = useMemo(() =>
    allInvoices.filter(inv => inv.customer_id === customer.id || inv.customer_name === customer.name),
    [allInvoices, customer]
  );

  const paidInvoices = customerInvoices.filter(inv => inv.status === "Paid");
  const unpaidInvoices = customerInvoices.filter(inv => inv.status !== "Paid");
  const totalRevenue = paidInvoices.reduce((s, inv) => s + (inv.total || 0), 0);
  const totalJobs = customerJobs.length;
  const avgJobSize = totalJobs > 0 ? totalRevenue / totalJobs : 0;

  // Job type breakdown
  const typeMap = {};
  customerJobs.forEach(j => {
    const t = j.job_type || "Other";
    typeMap[t] = (typeMap[t] || 0) + 1;
  });
  const typeData = Object.entries(typeMap).map(([name, value]) => ({ name, value }));

  // Revenue by year
  const revenueByYear = {};
  customerInvoices.forEach(inv => {
    if (inv.status !== "Paid" || !inv.paid_date) return;
    const yr = inv.paid_date.slice(0, 4);
    revenueByYear[yr] = (revenueByYear[yr] || 0) + (inv.total || 0);
  });
  const revenueData = Object.entries(revenueByYear).sort().map(([year, amt]) => ({ year, amt }));

  const updateTypeMutation = useMutation({
    mutationFn: (type) => base44.entities.Customer.update(customer.id, { type }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      onUpdated({ ...customer, type: updated.type });
      setEditingType(false);
    },
  });

  async function handleEditSave() {
    setEditSaving(true);
    const composedAddress = [editForm.address_street, editForm.address_city, editForm.address_state, editForm.address_zip].filter(Boolean).join(", ");
    const updated = await base44.entities.Customer.update(customer.id, {
      name: editForm.name,
      phone: editForm.phone,
      email: editForm.email,
      address: composedAddress || null,
      address_street: editForm.address_street || null,
      address_city: editForm.address_city || null,
      address_state: editForm.address_state || null,
      address_zip: editForm.address_zip || null,
    });
    queryClient.invalidateQueries({ queryKey: ["customers"] });
    onUpdated({ ...customer, ...editForm });
    setEditSaving(false);
    setEditSheetOpen(false);
  }

  // invoicesToShow kept for backward compat — Outstanding tab uses unpaidInvoices directly

  return (
    <div>
      <button onClick={onBack} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-5">
        <ArrowLeft className="w-4 h-4" /> All Customers
      </button>

      {/* Header */}
      <div className="bg-card border rounded-xl p-5 mb-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            {/* Name row */}
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <h2 className="text-xl font-bold">{customer.name}</h2>
              {isCoiExpiringSoon(customer) && <CoiBadge customer={customer} />}
              {editingType ? (
                <Select
                  value={customer.type || ""}
                  onValueChange={(v) => updateTypeMutation.mutate(v)}
                  onOpenChange={(open) => { if (!open) setEditingType(false); }}
                  defaultOpen
                >
                  <SelectTrigger className="h-7 w-44 text-xs">
                    <SelectValue placeholder="Select type" />
                  </SelectTrigger>
                  <SelectContent>
                    {CUSTOMER_TYPES.map(t => (
                      <SelectItem key={t} value={t}>{t}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <button onClick={() => setEditingType(true)} className="hover:opacity-70 transition-opacity">
                  {customer.type ? <TypeBadge type={customer.type} /> : (
                    <Badge variant="outline" className="text-[10px] text-muted-foreground border-dashed">+ Add Type</Badge>
                  )}
                </button>
              )}
            </div>
            {customer.company &&
              customer.company.trim().toLowerCase() !== (customer.name || "").trim().toLowerCase() && (
              <p className="text-sm text-muted-foreground">{customer.company}</p>
            )}
            {(customer.job_code || customer.lead_source) && (
              <div className="flex items-center gap-2 mt-1">
                {customer.job_code && (
                  <Badge variant="outline" className="text-[10px] text-muted-foreground">
                    {customer.job_code}
                  </Badge>
                )}
                {customer.lead_source && (
                  <Badge variant="outline" className="text-[10px] text-muted-foreground">
                    via {customer.lead_source}
                  </Badge>
                )}
              </div>
            )}
          </div>

          {/* Action cluster — mirrors job header */}
          <div className="flex items-center gap-2 shrink-0">
            <CallButton customer={customer} />
            <Button size="sm" onClick={() => setComposerOpen(true)} className="gap-1.5">
              <Send className="w-3.5 h-3.5" /> Send Message
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() => navigate(`/jobs/new?customer_id=${customer.id}&customer_name=${encodeURIComponent(customer.name)}`)}
            >
              <Hammer className="w-3.5 h-3.5" /> New Job
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() => { setEditForm({
                name: customer.name || "",
                phone: customer.phone || "",
                email: customer.email || "",
                address_street: customer.address_street || "",
                address_city: customer.address_city || "",
                address_state: customer.address_state || "",
                address_zip: customer.address_zip || "",
              }); setEditSheetOpen(true); }}
            >
              <Pencil className="w-3.5 h-3.5" /> Edit
            </Button>
          </div>
        </div>

        {/* Info cells row — mirrors job header style */}
        {(customer.phone || customer.email || customer.address || customer.address_street || customer.address_city) && (
          <div className="flex items-center gap-5 flex-wrap mt-2 pt-2 border-t border-border">
            {customer.phone && (
              <div className="min-w-0">
                <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide mb-0.5 flex items-center gap-1">
                  <Phone className="w-3 h-3" />Phone
                </p>
                <p className="text-sm font-medium">{formatPhoneDisplay(customer.phone)}</p>
              </div>
            )}
            {customer.email && (
              <div className="min-w-0">
                <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide mb-0.5 flex items-center gap-1">
                  <Mail className="w-3 h-3" />Email
                </p>
                <p className="text-sm font-medium">{customer.email}</p>
              </div>
            )}
            {(customer.address || customer.address_street || customer.address_city) && (
              <div className="min-w-0">
                <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide mb-0.5 flex items-center gap-1">
                  <MapPin className="w-3 h-3" />Primary Address
                </p>
                <p className="text-sm font-medium">
                  {customer.address || [customer.address_street, [customer.address_city, customer.address_state].filter(Boolean).join(", "), customer.address_zip].filter(Boolean).join(", ")}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Contacts */}
        <CustomerContactsSection customer={customer} onUpdated={onUpdated} />
        <CustomerContactsDirectory customer={customer} onUpdated={onUpdated} />
        <CustomerLocationsDirectory customer={customer} onUpdated={onUpdated} />
      </div>

      {/* Account & Billing */}
      <div className="mb-5">
        <CustomerAccountBilling customer={customer} onUpdated={onUpdated} />
      </div>

      {/* Notes */}
      <div className="mb-5">
        <CustomerNotesCard key={customer.id} customer={customer} onUpdated={onUpdated} />
      </div>

      {/* Edit slide-out panel */}
      <Sheet open={editSheetOpen} onOpenChange={setEditSheetOpen}>
        <SheetContent side="right" className="w-full sm:max-w-sm">
          <SheetHeader className="mb-4">
            <SheetTitle className="flex items-center gap-2">
              <Pencil className="w-4 h-4" /> Edit Customer
            </SheetTitle>
          </SheetHeader>
          <div className="space-y-4">
            <div>
              <Label className="text-xs">Name</Label>
              <Input value={editForm.name} onChange={e => setEditForm(p => ({ ...p, name: e.target.value }))} placeholder="Customer name" />
            </div>
            <div>
              <Label className="text-xs">Phone</Label>
              <PhoneInput value={editForm.phone} onChange={e => setEditForm(p => ({ ...p, phone: e.target.value }))} placeholder="000-000-0000" />
            </div>
            <div>
              <Label className="text-xs">Email</Label>
              <Input type="email" value={editForm.email} onChange={e => setEditForm(p => ({ ...p, email: e.target.value }))} placeholder="email@example.com" />
            </div>
            <div className="pt-1">
              <Label className="text-xs">Primary Address</Label>
              <p className="text-[10px] text-muted-foreground mb-2">
                Changing this does not change any job site. Job sites are edited on the job.
              </p>
            </div>
            <div>
              <Label className="text-xs">Street</Label>
              <Input value={editForm.address_street || ""} onChange={e => setEditForm(p => ({ ...p, address_street: e.target.value }))} placeholder="123 Main St, Unit 605" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs">City</Label>
                <Input value={editForm.address_city || ""} onChange={e => setEditForm(p => ({ ...p, address_city: e.target.value }))} placeholder="Provo" />
              </div>
              <div>
                <Label className="text-xs">State</Label>
                <Input value={editForm.address_state || ""} onChange={e => setEditForm(p => ({ ...p, address_state: e.target.value }))} placeholder="UT" />
              </div>
            </div>
            <div>
              <Label className="text-xs">ZIP</Label>
              <Input value={editForm.address_zip || ""} onChange={e => setEditForm(p => ({ ...p, address_zip: e.target.value }))} placeholder="84604" />
            </div>
            <div className="flex gap-2 pt-2">
              <Button variant="outline" className="flex-1" onClick={() => setEditSheetOpen(false)}>Cancel</Button>
              <Button className="flex-1" onClick={handleEditSave} disabled={editSaving || !editForm.name.trim()}>
                {editSaving ? "Saving…" : "Save"}
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      {/* Stats row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
        <StatCard icon={DollarSign} label="Total Revenue" value={`$${totalRevenue.toLocaleString()}`} />
        <StatCard icon={Briefcase} label="Total Jobs" value={totalJobs} />
        <StatCard icon={TrendingUp} label="Avg Job Size" value={`$${avgJobSize.toLocaleString("en-US", { maximumFractionDigits: 0 })}`} />
        <PaymentBehaviorCard paidInvoices={paidInvoices} />
      </div>

      {/* Outstanding Aging */}
      {unpaidInvoices.length > 0 && (
        <div className="mb-5">
          <OutstandingAgingCard unpaidInvoices={unpaidInvoices} lifetimeRevenue={totalRevenue} />
        </div>
      )}

      {/* Follow-Ups */}
      <CustomerFollowUpsCard jobs={customerJobs} />

      {/* Quick Actions */}
      <QuickActionsBar
        customer={customer}
        unpaidInvoices={unpaidInvoices}
        onViewOutstanding={() => setActiveTab("invoices")}
      />

      {/* Charts */}
      {(typeData.length > 0 || revenueData.length > 0) && (
        <div className="grid md:grid-cols-2 gap-4 mb-5">
          {typeData.length > 0 && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Job Type Breakdown</CardTitle>
              </CardHeader>
              <CardContent className="flex items-center gap-4">
                <ResponsiveContainer width={120} height={120}>
                  <PieChart>
                    <Pie data={typeData} cx="50%" cy="50%" outerRadius={55} dataKey="value">
                      {typeData.map((_, i) => <Cell key={i} fill={JOB_TYPE_COLORS[i % JOB_TYPE_COLORS.length]} />)}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
                <div className="space-y-1.5">
                  {typeData.map((item, i) => (
                    <div key={item.name} className="flex items-center gap-2 text-xs">
                      <div className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: JOB_TYPE_COLORS[i % JOB_TYPE_COLORS.length] }} />
                      <span className="text-muted-foreground">{item.name}</span>
                      <span className="font-medium ml-auto">{item.value}</span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
          {revenueData.length > 0 && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Revenue by Year</CardTitle>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={120}>
                  <BarChart data={revenueData} margin={{ top: 0, right: 0, left: 0, bottom: 0 }}>
                    <XAxis dataKey="year" tick={{ fontSize: 10 }} />
                    <YAxis hide />
                    <Tooltip formatter={v => `$${v.toLocaleString()}`} />
                    <Bar dataKey="amt" fill="#3b82f6" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* Jobs / Invoices / Communications tabs */}
      <div className="flex gap-2 mb-3 flex-wrap">
        <button
          onClick={() => setActiveTab("overview")}
          className={`text-sm font-medium px-3 py-1.5 rounded-md transition-colors ${activeTab === "overview" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
        >
          Job History ({totalJobs})
        </button>
        <button
          onClick={() => setActiveTab("invoices")}
          className={`text-sm font-medium px-3 py-1.5 rounded-md transition-colors ${activeTab === "invoices" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
        >
          Outstanding Invoices
          {unpaidInvoices.length > 0 && (
            <Badge className="ml-1.5 bg-orange-100 text-orange-700 border-orange-200 text-[10px] px-1">{unpaidInvoices.length}</Badge>
          )}
        </button>
        <button
          onClick={() => setActiveTab("transactions")}
          className={`text-sm font-medium px-3 py-1.5 rounded-md transition-colors ${activeTab === "transactions" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
        >
          Transactions
        </button>
        <button
          onClick={() => setActiveTab("communications")}
          className={`text-sm font-medium px-3 py-1.5 rounded-md transition-colors ${activeTab === "communications" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
        >
          Communications
        </button>
        <button
          onClick={() => setActiveTab("calls")}
          className={`text-sm font-medium px-3 py-1.5 rounded-md transition-colors ${activeTab === "calls" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
        >
          Call Logs
        </button>
      </div>

      {activeTab === "overview" && (
        <Card>
          <CardContent className="p-0">
            {customerJobs.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">No jobs yet.</p>
            ) : (
              <div className="divide-y">
                {customerJobs.map(job => (
                  <div key={job.id} className="flex items-center gap-3 px-5 py-3 hover:bg-muted/30">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="text-xs font-mono text-muted-foreground">{job.job_number}</span>
                        <Badge className={`text-[10px] ${STATUS_COLORS[job.status] || ""}`}>{job.status}</Badge>
                      </div>
                      <p className="text-sm font-medium truncate">{job.job_name}</p>
                      {job.follow_up_date && isValid(parseISO(job.follow_up_date)) ? (
                        <p className="text-xs text-amber-600 font-medium">Follow-up: {format(parseISO(job.follow_up_date), "MMM d, yyyy")}</p>
                      ) : job.expected_install_date && isValid(parseISO(job.expected_install_date)) ? (
                        <p className="text-xs text-muted-foreground">{format(parseISO(job.expected_install_date), "MMM d, yyyy")}</p>
                      ) : null}
                    </div>
                    {job.estimate_total > 0 && (
                      <div className="text-right shrink-0">
                        <p className="text-sm font-semibold">${job.estimate_total.toLocaleString()}</p>
                        <p className="text-xs text-muted-foreground">estimate</p>
                      </div>
                    )}
                    <Link to={`/jobs/${job.id}`} className="text-muted-foreground hover:text-foreground shrink-0">
                      <ChevronRight className="w-4 h-4" />
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {activeTab === "invoices" && (
        <Card>
          <CardContent className="p-0">
            {unpaidInvoices.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">No outstanding invoices.</p>
            ) : (
              <div className="divide-y">
                {unpaidInvoices.map(inv => (
                  <div key={inv.id} className="flex items-center gap-3 px-5 py-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="text-xs font-mono text-muted-foreground">{inv.invoice_number}</span>
                        <Badge className={`text-[10px] ${inv.status === "Overdue" ? "bg-red-100 text-red-700" : "bg-yellow-100 text-yellow-700"}`}>{inv.status}</Badge>
                      </div>
                      <p className="text-sm font-medium">{inv.job_name}</p>
                      {inv.due_date && isValid(parseISO(inv.due_date)) && (
                        <p className="text-xs text-muted-foreground">Due {format(parseISO(inv.due_date), "MMM d, yyyy")}</p>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-semibold text-orange-600">${(inv.balance_due || 0).toLocaleString()}</p>
                      <p className="text-xs text-muted-foreground">balance due</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {activeTab === "transactions" && (
        <CustomerTransactionsTab
          customer={customer}
          allInvoices={customerInvoices}
          allJobs={customerJobs}
        />
      )}

      {activeTab === "communications" && (
        <Card>
          <CardContent className="p-0">
            <CustomerCommTab customer={customer} />
          </CardContent>
        </Card>
      )}

      {activeTab === "calls" && (
        <Card>
          <CardContent className="p-0">
            <CallLogList customerId={customer.id} />
          </CardContent>
        </Card>
      )}

      <MessageComposerModal
        open={composerOpen}
        onClose={() => setComposerOpen(false)}
        customer={customer}
      />
    </div>
  );
}

// ── Main Page ──────────────────────────────────────────────────────────────────
export default function Customers() {
  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [filterType, setFilterType] = useState("all");
  const [filterOutstanding, setFilterOutstanding] = useState(false);
  const [sortBy, setSortBy] = useState("name"); // name | outstanding | lastJob
  const [editModeOpen, setEditModeOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [showArchived, setShowArchived] = useState(false);
  const queryClient = useQueryClient();
  const orgFilter = useOrgFilter();
  const writeOrgId = useWriteOrgId();

  const [searchParams, setSearchParams] = useSearchParams();
  const { data: customers = [], isLoading } = useQuery({
    queryKey: ["customers", orgFilter],
    queryFn: () => base44.entities.Customer.filter(orgFilter, "-created_date", 200),
  });

  // Auto-open a customer's profile when navigated with ?id=<id>. The id is cleared from the URL
  // once opened, so the profile's Back button returns to the list instead of reopening it.
  useEffect(() => {
    const id = searchParams.get("id");
    if (!id || selectedCustomer?.id === id) return;

    const open = (c) => {
      setSelectedCustomer(c);
      setSearchParams({}, { replace: true });
    };

    const match = customers.find(c => c.id === id);
    if (match) { open(match); return; }

    // Not in the loaded page of customers — load that one directly.
    if (isLoading) return;
    let cancelled = false;
    base44.entities.Customer.get(id)
      .then(c => { if (!cancelled && c) open(c); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [searchParams, customers, isLoading, selectedCustomer, setSearchParams]);

  const { data: allJobs = [] } = useQuery({
    queryKey: ["jobs", orgFilter],
    queryFn: () => fetchAllPaged(base44.entities.Job, orgFilter, { sort: "-created_date" }),
  });

  const { data: allInvoices = [] } = useQuery({
    queryKey: ["invoices-global", orgFilter],
    queryFn: () => fetchAllPaged(base44.entities.Invoice, orgFilter, { sort: "-created_date" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (ids) => {
      for (const id of ids) {
        // Server-side so phone-index rows are purged and history is unlinked; it also refuses
        // a customer that still has jobs.
        const res = await base44.functions.invoke("deleteCustomer", { customer_id: id });
        if (res?.data?.error) throw new Error(res.data.error);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      queryClient.invalidateQueries({ queryKey: ["customers-list"] });
      setSelectedIds(new Set());
      setDeleteConfirm(false);
      setEditModeOpen(false);
    },
    onError: (err) => {
      toast.error(err?.response?.data?.error || err.message || "Could not delete those customers.");
    },
  });

  const restoreMutation = useMutation({
    mutationFn: (id) => base44.entities.Customer.update(id, { is_archived: false, archived_at: null }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      queryClient.invalidateQueries({ queryKey: ["customers-list"] });
      toast.success("Customer restored");
    },
    onError: (err) => toast.error(err?.message || "Could not restore this customer."),
  });

  function toggleSelect(id) {
    setSelectedIds(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    if (selectedIds.size === filtered.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map(c => c.id)));
    }
  }

  // Per-customer computed metrics for list
  const customerMetrics = useMemo(() => {
    const map = {};
    customers.forEach(c => {
      const invoices = allInvoices.filter(inv => inv.customer_id === c.id || inv.customer_name === c.name);
      const jobs = allJobs.filter(j => j.customer_id === c.id || j.customer_name === c.name);
      const outstanding = invoices.filter(i => i.status !== "Paid").reduce((s, i) => s + (i.balance_due || 0), 0);
      const lastJob = jobs.sort((a, b) => (b.created_date || "").localeCompare(a.created_date || ""))[0];
      map[c.id] = { outstanding, lastJobDate: lastJob?.created_date || null };
    });
    return map;
  }, [customers, allInvoices, allJobs]);

  const filtered = useMemo(() => {
    let list = customers.filter(c => {
      if (showArchived ? !c.is_archived : !!c.is_archived) return false;
      return c.name?.toLowerCase().includes(search.toLowerCase()) ||
        c.company?.toLowerCase().includes(search.toLowerCase()) ||
        c.email?.toLowerCase().includes(search.toLowerCase());
    });
    if (filterType !== "all") list = list.filter(c => c.type === filterType);
    if (filterOutstanding) list = list.filter(c => (customerMetrics[c.id]?.outstanding || 0) > 0);
    list = [...list].sort((a, b) => {
      if (sortBy === "outstanding") return (customerMetrics[b.id]?.outstanding || 0) - (customerMetrics[a.id]?.outstanding || 0);
      if (sortBy === "lastJob") return ((customerMetrics[b.id]?.lastJobDate || "") > (customerMetrics[a.id]?.lastJobDate || "")) ? 1 : -1;
      return (a.name || "").localeCompare(b.name || "");
    });
    return list;
  }, [customers, search, filterType, filterOutstanding, sortBy, customerMetrics, showArchived]);

  if (selectedCustomer) {
    return (
      <div className="p-4 md:p-6 max-w-[1100px] mx-auto">
        <CustomerDetail
          customer={selectedCustomer}
          allJobs={allJobs}
          allInvoices={allInvoices}
          onBack={() => setSelectedCustomer(null)}
          onUpdated={(updated) => setSelectedCustomer(updated)}
        />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 max-w-[1200px] mx-auto">
      <div className="flex items-center justify-between mb-5 gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Customers</h1>
          <p className="text-sm text-muted-foreground">{customers.filter(c => !c.is_archived).length} contacts</p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={() => setDialogOpen(true)}>
            <Plus className="w-4 h-4 mr-1.5" /><span className="hidden sm:inline">New Customer</span><span className="sm:hidden">New</span>
          </Button>
          <Button size="sm" variant="outline" onClick={() => { setEditModeOpen(true); setSelectedIds(new Set()); }}>
            <Edit2 className="w-4 h-4 mr-1.5" /><span className="hidden sm:inline">Edit Customers</span><span className="sm:hidden">Edit</span>
          </Button>
          <NewCustomerDialog
            open={dialogOpen}
            onClose={() => setDialogOpen(false)}
            onCreated={(c) => {
              setDialogOpen(false);
              // Auto-open the newly created customer profile
              setTimeout(() => setSelectedCustomer(c), 100);
            }}
            customers={customers}
            allJobs={allJobs}
          />
        </div>
      </div>

      {/* AR Summary Bar */}
      <CustomerARSummaryBar customers={customers.filter(c => !c.is_archived)} allInvoices={allInvoices} />

      {/* Filters */}
      <div className="flex flex-wrap gap-2 mb-4">
        <div className="relative flex-1 min-w-[160px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input placeholder="Search customers..." value={search} onChange={e => setSearch(e.target.value)} className="pl-9" />
        </div>
        <Select value={filterType} onValueChange={setFilterType}>
          <SelectTrigger className="w-44">
            <SelectValue placeholder="All Types" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            {CUSTOMER_TYPES.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
          </SelectContent>
        </Select>
        <button
          onClick={() => setFilterOutstanding(v => !v)}
          className={`flex items-center gap-1.5 px-3 h-9 rounded-md border text-sm transition-colors ${filterOutstanding ? "bg-orange-50 border-orange-300 text-orange-700 font-medium" : "border-input text-muted-foreground hover:text-foreground"}`}
        >
          Has Outstanding Balance
        </button>
        <button
          onClick={() => setShowArchived(v => !v)}
          className={`flex items-center gap-1.5 px-3 h-9 rounded-md border text-sm transition-colors ${showArchived ? "bg-primary text-primary-foreground" : "border-input text-muted-foreground hover:text-foreground"}`}
        >
          <Archive className="w-3.5 h-3.5" />
          Archived{customers.some(c => c.is_archived) ? ` (${customers.filter(c => c.is_archived).length})` : ""}
        </button>
        <button
          onClick={() => setSortBy(s => s === "outstanding" ? "name" : "outstanding")}
          className={`flex items-center gap-1.5 px-3 h-9 rounded-md border text-sm transition-colors ${sortBy === "outstanding" ? "bg-primary text-primary-foreground" : "border-input text-muted-foreground hover:text-foreground"}`}
        >
          <ArrowUpDown className="w-3.5 h-3.5" />
          Sort by Balance
        </button>
      </div>

      {/* Customer table */}
      <div className="bg-card border rounded-xl overflow-hidden">
        <div className="hidden md:grid grid-cols-[2fr_1fr_1fr_1fr_1fr_2.5rem] gap-4 px-4 py-2.5 border-b bg-muted/30 text-xs font-medium text-muted-foreground">
          <span>Customer</span>
          <span>Type</span>
          <span
            className="cursor-pointer hover:text-foreground flex items-center gap-1"
            onClick={() => setSortBy(s => s === "outstanding" ? "name" : "outstanding")}
          >
            Outstanding <ArrowUpDown className="w-3 h-3" />
          </span>
          <span
            className="cursor-pointer hover:text-foreground flex items-center gap-1"
            onClick={() => setSortBy(s => s === "lastJob" ? "name" : "lastJob")}
          >
            Last Job <ArrowUpDown className="w-3 h-3" />
          </span>
          <span>Contact</span>
          <span />
        </div>
        {filtered.length === 0 && !isLoading ? (
          <p className="text-center text-muted-foreground py-12">No customers found.</p>
        ) : (
          <div className="divide-y">
            {filtered.map(customer => {
              const metrics = customerMetrics[customer.id] || {};
              return (
                <div
                  key={customer.id}
                  className="relative grid md:grid-cols-[2fr_1fr_1fr_1fr_1fr_2.5rem] gap-4 px-4 py-3.5 hover:bg-muted/30 cursor-pointer items-center"
                  onClick={() => setSelectedCustomer(customer)}
                >
                  <div className="pr-8 md:pr-0">
                    <p className="font-semibold text-sm flex items-center gap-1.5">
                      {customer.name}
                      {isCoiExpiringSoon(customer) && <CoiBadge customer={customer} />}
                    </p>
                    {customer.company && (
                      <div className="flex items-center gap-1 text-xs text-muted-foreground mt-0.5">
                        <Building2 className="w-3 h-3" /> {customer.company}
                      </div>
                    )}
                  </div>
                  <div><TypeBadge type={customer.type} /></div>
                  <div>
                    {metrics.outstanding > 0 ? (
                      <span className="text-sm font-semibold text-orange-500">${metrics.outstanding.toLocaleString()}</span>
                    ) : (
                      <span className="text-sm text-muted-foreground">—</span>
                    )}
                  </div>
                  <div>
                    {metrics.lastJobDate ? (
                      <span className="text-xs text-muted-foreground">{format(parseISO(metrics.lastJobDate), "MMM d, yyyy")}</span>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </div>
                  <div className="space-y-0.5">
                    {customer.phone && <div className="flex items-center gap-1 text-xs text-muted-foreground"><Phone className="w-3 h-3" />{formatPhoneDisplay(customer.phone)}</div>}
                    {customer.email && <div className="flex items-center gap-1 text-xs text-muted-foreground truncate"><Mail className="w-3 h-3" />{customer.email}</div>}
                  </div>
                  {showArchived ? (
                    <button
                      type="button"
                      aria-label={`Restore ${customer.name}`}
                      title="Restore customer"
                      className="absolute right-2 top-2 md:static md:justify-self-end p-1.5 rounded-md text-muted-foreground/60 hover:text-foreground hover:bg-muted transition-colors"
                      onClick={(e) => { e.stopPropagation(); restoreMutation.mutate(customer.id); }}
                    >
                      <ArchiveRestore className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label={`Delete ${customer.name}`}
                      title="Delete customer"
                      className="absolute right-2 top-2 md:static md:justify-self-end p-1.5 rounded-md text-muted-foreground/60 hover:text-destructive hover:bg-destructive/10 transition-colors"
                      onClick={(e) => { e.stopPropagation(); setDeleteTarget(customer); }}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Edit / Delete Customers Sheet */}
      <Sheet open={editModeOpen} onOpenChange={open => { setEditModeOpen(open); if (!open) { setSelectedIds(new Set()); setDeleteConfirm(false); } }}>
        <SheetContent side="right" className="w-full sm:max-w-md flex flex-col p-0">
          <SheetHeader className="px-5 pt-5 pb-3 border-b">
            <SheetTitle className="flex items-center gap-2">
              <Trash2 className="w-4 h-4 text-destructive" /> Delete Customers
            </SheetTitle>
            <p className="text-xs text-muted-foreground">Select customers to delete, then confirm.</p>
          </SheetHeader>

          {/* Select All */}
          <div className="flex items-center gap-3 px-5 py-3 border-b bg-muted/30">
            <Checkbox
              checked={filtered.length > 0 && selectedIds.size === filtered.length}
              onCheckedChange={toggleSelectAll}
              id="select-all"
            />
            <label htmlFor="select-all" className="text-sm font-medium cursor-pointer select-none">
              Select All ({filtered.length})
            </label>
            {selectedIds.size > 0 && (
              <span className="ml-auto text-xs text-muted-foreground">{selectedIds.size} selected</span>
            )}
          </div>

          {/* Customer list */}
          <div className="flex-1 overflow-y-auto divide-y">
            {filtered.map(customer => (
              <div
                key={customer.id}
                className={`flex items-center gap-3 px-5 py-3 cursor-pointer hover:bg-muted/30 transition-colors ${selectedIds.has(customer.id) ? "bg-destructive/5" : ""}`}
                onClick={() => toggleSelect(customer.id)}
              >
                <Checkbox
                  checked={selectedIds.has(customer.id)}
                  onCheckedChange={() => toggleSelect(customer.id)}
                  onClick={e => e.stopPropagation()}
                />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{customer.name}</p>
                  {customer.company && <p className="text-xs text-muted-foreground truncate">{customer.company}</p>}
                  {customer.email && <p className="text-xs text-muted-foreground truncate">{customer.email}</p>}
                </div>
                {customer.type && <TypeBadge type={customer.type} />}
              </div>
            ))}
          </div>

          {/* Footer actions */}
          <div className="px-5 py-4 border-t bg-background">
            {!deleteConfirm ? (
              <Button
                variant="destructive"
                className="w-full gap-2"
                disabled={selectedIds.size === 0}
                onClick={() => setDeleteConfirm(true)}
              >
                <Trash2 className="w-4 h-4" />
                Delete {selectedIds.size > 0 ? `${selectedIds.size} Customer${selectedIds.size > 1 ? "s" : ""}` : "Selected"}
              </Button>
            ) : (
              <div className="space-y-2">
                <p className="text-sm text-destructive font-medium text-center">
                  Are you sure? This will permanently delete {selectedIds.size} customer{selectedIds.size > 1 ? "s" : ""}.
                </p>
                <div className="flex gap-2">
                  <Button variant="outline" className="flex-1" onClick={() => setDeleteConfirm(false)}>Cancel</Button>
                  <Button
                    variant="destructive"
                    className="flex-1"
                    disabled={deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate([...selectedIds])}
                  >
                    {deleteMutation.isPending ? "Deleting…" : "Confirm Delete"}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>

      <DeleteCustomerDialog
        customer={deleteTarget}
        open={!!deleteTarget}
        onOpenChange={(o) => { if (!o) setDeleteTarget(null); }}
      />
    </div>
  );
}