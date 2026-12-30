import React, { useState, useMemo, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ArrowLeft, Save, Lock, MapPin } from "lucide-react";
import { Link } from "react-router-dom";
import CustomerCombobox from "@/components/customers/CustomerCombobox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/lib/AuthContext";
import { useWriteOrgId } from "@/lib/orgContext";
import { useRepCandidates } from "@/hooks/useRepCandidates";
import { useOrgUsers } from "@/hooks/useOrgUsers";
import { LEAD_SOURCES, LEAD_INTENTS, LEAD_CUSTOMER_TYPES, LEAD_BLOCKERS, autoApplyMissingInfoBlocker, deriveSizeBand } from "@/lib/salesPipeline";
import { customerTypeToLeadType, deriveSiteContactFromCustomer } from "@/lib/customerToJob";
import AddressAutocomplete from "@/components/ui/AddressAutocomplete";
import LocationFields from "@/components/customers/LocationFields";
import { saveJobLocation } from "@/lib/customerLocations";
import { stageToStatus } from "@/lib/pipelineHelpers";
import PipelineStagePicker from "@/components/jobs/PipelineStagePicker";

export default function NewJob() {
  const { user } = useAuth();
  const writeOrgId = useWriteOrgId();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // Read pre-filled customer from URL params (coming from Customer Profile page)
  const urlParams = new URLSearchParams(window.location.search);
  const prefilledCustomerId = urlParams.get("customer_id") || "";
  const prefilledCustomerName = urlParams.get("customer_name") || "";

  const { data: customers = [] } = useQuery({
    queryKey: ["customers"],
    queryFn: () => base44.entities.Customer.list("-created_date", 500),
  });

  const { data: allJobs = [] } = useQuery({
    queryKey: ["jobs"],
    queryFn: () => base44.entities.Job.list("-created_date", 500),
  });

  // Rep candidates — pulled from User entity via shared hook for consistency
  const repCandidates = useRepCandidates();
  // The drawing approver is an internal user, not a customer contact
  const { users: orgUsers = [] } = useOrgUsers();

  // Find the pre-filled customer record to get site_address
  const prefilledCustomer = useMemo(() =>
    customers.find(c => c.id === prefilledCustomerId) || null,
    [customers, prefilledCustomerId]
  );

  const [form, setForm] = useState({
    job_number: "",
    job_name: "",
    customer_id: prefilledCustomerId,
    customer_name: prefilledCustomerName,
    status: "Estimate",
    site_address: prefilledCustomer?.address || "",
    site_street: "",
    site_city: "",
    site_state: "",
    site_zip: "",
    site_lat: null,
    site_lng: null,
    location_id: "",
    site_location_name: "",
    site_contact_id: "",
    onsite_contact_name: "",
    onsite_contact_phone: "",
    onsite_contact_email: "",
    approver_contact_id: "",
    bill_to_contact_id: "",
    expected_install_date: "",
    customer_approval_status: "pending",
    last_activity_date: new Date().toISOString(),
    assigned_rep_id: user?.id || "",
    assigned_rep_name: user?.full_name || "",
    notes_text: "",
    lead_source: "Manual",
    lead_customer_type: "",
    lead_intent: "",
    lead_blockers: [],
    next_action: "",
    next_action_date: "",
    bid_due_date: "",
    stage: "",
    pipeline_board: "",
  });

  const [pipelineError, setPipelineError] = useState("");
  const [numberError, setNumberError] = useState("");
  const [suggestedNumber, setSuggestedNumber] = useState("");
  const [checkingNumber, setCheckingNumber] = useState(false);

  // Next free number comes from the shared org + year sequence, never a random draw
  useEffect(() => {
    let cancelled = false;
    base44.functions.invoke("assignJobNumber", {})
      .then((res) => {
        const data = res?.data || {};
        if (cancelled || !data.number) return;
        setSuggestedNumber(data.suggested || data.number);
        setForm(prev => (prev.job_number ? prev : { ...prev, job_number: data.number }));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const selectedCustomer = useMemo(() =>
    customers.find(c => c.id === form.customer_id) || null,
    [customers, form.customer_id]
  );

  const createMutation = useMutation({
    mutationFn: async (data) => {
      const newJob = await base44.entities.Job.create(data);

      // Two creates can race for the same number; the server then moves this job to the next free one
      const verified = await base44.functions.invoke("assignJobNumber", { job_id: newJob.id }).catch(() => null);
      if (verified?.data?.number) newJob.job_number = verified.data.number;

      // A job-only site address is always saved to the customer's locations directory
      if (form.customer_id && form.site_address?.trim() && !form.location_id) {
        await saveJobLocation(form.customer_id, {
          address: form.site_address,
          label: form.site_location_name?.trim() || form.job_name?.trim() || "Job Site",
          street: form.site_street,
          city: form.site_city,
          state: form.site_state,
          zip: form.site_zip,
          lat: form.site_lat,
          lng: form.site_lng,
        });
        queryClient.invalidateQueries({ queryKey: ["customers"] });
      }

      return newJob;
    },
    onSuccess: async () => {
      queryClient.invalidateQueries({ queryKey: ["jobs"] });
      navigate("/jobs");
    },
  });

  const updateField = (field, value) => {
    setForm(prev => ({ ...prev, [field]: value }));
  };

  // Handle address autocomplete for the job site — composes site_address from parts
  const handleSiteAddressChange = (field, value) => {
    setForm(prev => {
      const updated = { ...prev, [field]: value };
      if (field.startsWith("site_")) {
        updated.site_address = [updated.site_street, updated.site_city, updated.site_state, updated.site_zip]
          .filter(Boolean).join(", ");
        // A hand-entered site is this job's own address, not a saved customer location
        if (field !== "site_address") updated.location_id = "";
      }
      return updated;
    });
  };

  const handleCustomerChange = (customer) => {
    setForm(prev => ({
      ...prev,
      customer_id: customer?.id || "",
      customer_name: customer?.name || "",
      lead_customer_type: customer?.type ? customerTypeToLeadType(customer.type) : prev.lead_customer_type,
      location_id: "",
      site_contact_id: "",
      bill_to_contact_id: "",
      // Start from the customer's own contact so the job card is never blank
      ...deriveSiteContactFromCustomer(customer),
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    // Every job must be explicitly placed on a pipeline board and stage
    if (!form.pipeline_board || !form.stage) {
      setPipelineError("Choose a pipeline and a stage for this job.");
      return;
    }
    setPipelineError("");

    // The typed number is a suggestion: re-checked on save and replaced if it is taken
    setNumberError("");
    setCheckingNumber(true);
    let jobNumber = form.job_number.trim();
    try {
      const res = await base44.functions.invoke("assignJobNumber", { desired_number: form.job_number });
      const data = res?.data || {};
      if (data.suggested) setSuggestedNumber(data.suggested);
      if (data.available === false) {
        setNumberError(`${data.conflict} is already used in this organization. Next free number: ${data.suggested}.`);
        return;
      }
      if (data.number) jobNumber = data.number;
    } catch (err) {
      // The check is a guard, not a gate: with a typed number we keep going and the
      // post-create verification repairs any collision.
      if (!jobNumber) {
        setNumberError(err?.response?.data?.error || "Could not get a job number. Try again.");
        return;
      }
    } finally {
      setCheckingNumber(false);
    }

    const { notes_text, site_street, site_city, site_state, site_zip, site_location_name, ...rest } = form;
    rest.job_number = jobNumber;
    rest.status = stageToStatus(rest.pipeline_board, rest.stage);

    // Customer known but no site contact picked yet (e.g. arriving from the customer page)
    if (rest.customer_id && !rest.site_contact_id && !rest.onsite_contact_name && selectedCustomer) {
      Object.assign(rest, deriveSiteContactFromCustomer(selectedCustomer));
    }
    const notes = notes_text?.trim()
      ? [{
          id: crypto.randomUUID(),
          text: notes_text.trim(),
          author_id: user?.id || "",
          author_name: user?.full_name || "Unknown",
          created_at: new Date().toISOString(),
          is_todo: false,
          is_completed: false,
        }]
      : [];

    // Auto-apply Missing Info blocker if gate fields are missing at intake
    const blockers = autoApplyMissingInfoBlocker(rest, rest.stage);
    const payload = { ...rest, notes, organization_id: writeOrgId };
    if (blockers) payload.lead_blockers = blockers;

    // Auto-derive size band from estimate_total if present
    if (payload.estimate_total) {
      const band = deriveSizeBand(payload.estimate_total);
      if (band) payload.size_band = band;
    }

    createMutation.mutate(payload);
  };

  return (
    <div className="p-4 md:p-6 max-w-[800px] mx-auto">
      <Link to="/jobs" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-4">
        <ArrowLeft className="w-4 h-4" /> Back to Job Board
      </Link>

      <h1 className="text-2xl font-bold tracking-tight mb-6">Create New Job</h1>

      <form onSubmit={handleSubmit} className="space-y-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold">Basic Information</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label className="text-xs">Job Number</Label>
              <Input
                value={form.job_number}
                onChange={e => { updateField("job_number", e.target.value); setNumberError(""); }}
                className="font-mono text-sm"
                placeholder={suggestedNumber || "Next number…"}
              />
              <p className="text-[10px] text-muted-foreground mt-1">
                Suggested next number: {suggestedNumber || "…"}
              </p>
              {numberError && (
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-destructive">
                  <span>{numberError}</span>
                  {suggestedNumber && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-6 px-2 text-[11px]"
                      onClick={() => { updateField("job_number", suggestedNumber); setNumberError(""); }}
                    >
                      Use {suggestedNumber}
                    </Button>
                  )}
                </div>
              )}
            </div>

            <div>
              <Label className="text-xs">Job Name *</Label>
              <Input 
                value={form.job_name} 
                onChange={e => updateField("job_name", e.target.value)}
                placeholder="e.g., Smith Residence — Custom Iron Gate"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label className="text-xs">Customer</Label>
                {prefilledCustomerId ? (
                  <div className="flex items-center gap-2 h-9 px-3 rounded-md border border-input bg-muted text-sm">
                    <Lock className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                    <span className="font-medium">{prefilledCustomerName}</span>
                  </div>
                ) : (
                  <CustomerCombobox
                    customers={customers}
                    allJobs={allJobs}
                    value={form.customer_id}
                    onChange={handleCustomerChange}
                  />
                )}
              </div>
              <div>
                <Label className="text-xs">Expected Install Date</Label>
                <Input 
                  type="date" 
                  value={form.expected_install_date} 
                  onChange={e => updateField("expected_install_date", e.target.value)}
                />
              </div>
            </div>

            {/* Pipeline placement */}
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Pipeline Placement</p>
              <p className="text-[10px] text-muted-foreground">Pick the board this job starts on, then its stage.</p>
              <PipelineStagePicker
                board={form.pipeline_board}
                stage={form.stage}
                error={pipelineError}
                onBoardChange={(board) => {
                  setPipelineError("");
                  setForm(prev => ({ ...prev, pipeline_board: board, stage: "" }));
                }}
                onStageChange={(stage) => {
                  setPipelineError("");
                  setForm(prev => ({ ...prev, stage }));
                }}
              />
            </div>

            {/* Job Site */}
            <div>
              <Label className="text-xs">Start from a Saved Customer Location</Label>
              <Select
                value={form.location_id || "none"}
                onValueChange={(val) => {
                  const locId = val === "none" ? "" : val;
                  const loc = selectedCustomer?.locations?.find(l => l.id === locId);
                  setForm(prev => ({
                    ...prev,
                    location_id: locId,
                    site_address: loc ? (loc.address || [loc.street, loc.city, loc.state, loc.zip].filter(Boolean).join(", ")) : prev.site_address,
                  }));
                }}
                disabled={!selectedCustomer?.locations?.length}
              >
                <SelectTrigger>
                  <SelectValue placeholder={selectedCustomer?.locations?.length ? "Select a location…" : "No saved locations for this customer"} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Manual address below</SelectItem>
                  {selectedCustomer?.locations?.map(l => (
                    <SelectItem key={l.id} value={l.id}>
                      {l.label || l.display_name || l.address}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <AddressAutocomplete
                values={{
                  street: form.site_street,
                  city: form.site_city,
                  state: form.site_state,
                  zip: form.site_zip,
                  lat: form.site_lat,
                  lng: form.site_lng,
                }}
                fieldPrefix="site_"
                onChange={handleSiteAddressChange}
                placeholder="Search for the job site address…"
                label="Job Site Address"
              />
              <p className="text-[10px] text-muted-foreground mt-0.5">Where the work will be performed. This is separate from the customer's office/billing address.</p>
              {form.location_id && form.site_address && (
                <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
                  <MapPin className="w-3 h-3 shrink-0" /> {form.site_address}
                </p>
              )}

              {form.customer_id && !form.location_id && form.site_address && (
                <div className="rounded-lg border border-dashed p-3 mt-2 space-y-2">
                  <p className="text-xs text-muted-foreground">
                    This site is saved to the customer's saved locations.
                  </p>
                  <LocationFields
                    values={{ label: form.site_location_name }}
                    showAddress={false}
                    onChange={(field, value) => updateField("site_location_name", value)}
                    nameLabel="Location Name"
                    namePlaceholder="Riverside House, Lot 12"
                  />
                </div>
              )}
            </div>

            {/* Contact Roles */}
            <div className="grid grid-cols-2 gap-4">
              <div className="col-span-2">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Contact Roles</p>
                <p className="text-[10px] text-muted-foreground">Site and bill-to contacts come from the customer's directory; the drawing approver is a user in the app.</p>
              </div>
              <div>
                <Label className="text-xs">Site Contact</Label>
                <Select
                  value={form.site_contact_id || "none"}
                  onValueChange={val => updateField("site_contact_id", val === "none" ? "" : val)}
                  disabled={!selectedCustomer?.contacts?.length}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={selectedCustomer?.contacts?.length ? "Select…" : "No contacts"} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {selectedCustomer?.contacts?.map(c => (
                      <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Drawing Approver</Label>
                <Select
                  value={form.approver_contact_id || "none"}
                  onValueChange={val => updateField("approver_contact_id", val === "none" ? "" : val)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select user…" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {orgUsers.map(u => (
                      <SelectItem key={u.id} value={u.id}>
                        {u.email ? `${u.displayName} — ${u.email}` : u.displayName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Bill-To Contact</Label>
                <Select
                  value={form.bill_to_contact_id || "none"}
                  onValueChange={val => updateField("bill_to_contact_id", val === "none" ? "" : val)}
                  disabled={!selectedCustomer?.contacts?.length}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={selectedCustomer?.contacts?.length ? "Select…" : "No contacts"} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {selectedCustomer?.contacts?.map(c => (
                      <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div>
              <Label className="text-xs">Assigned Rep (Sales Owner)</Label>
              <Select
                value={form.assigned_rep_id || "none"}
                onValueChange={val => {
                  const repId = val === "none" ? "" : val;
                  const emp = repCandidates.find(e => e.id === repId);
                  setForm(prev => ({
                    ...prev,
                    assigned_rep_id: repId,
                    assigned_rep_name: emp?.name || "",
                  }));
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select rep…" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  {repCandidates.map(e => (
                    <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[10px] text-muted-foreground mt-0.5">This rep gets credit for all estimates and revenue on this job.</p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label className="text-xs">Lead Source</Label>
                <Select
                  value={form.lead_source}
                  onValueChange={val => updateField("lead_source", val)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select source…" />
                  </SelectTrigger>
                  <SelectContent>
                    {LEAD_SOURCES.map(s => (
                      <SelectItem key={s} value={s}>{s}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Customer Type</Label>
                <Select
                  value={form.lead_customer_type || "none"}
                  onValueChange={val => updateField("lead_customer_type", val === "none" ? "" : val)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select type…" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {LEAD_CUSTOMER_TYPES.map(t => (
                      <SelectItem key={t} value={t}>{t}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label className="text-xs">Job Type</Label>
                <Select
                  value={form.job_type || "none"}
                  onValueChange={val => updateField("job_type", val === "none" ? "" : val)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select type…" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {["Railing", "Stairs", "Planters", "Gate", "Fence", "Staircase", "Custom Structure", "Other"].map(t => (
                      <SelectItem key={t} value={t}>{t}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Buyer Intent</Label>
                <Select
                  value={form.lead_intent || "none"}
                  onValueChange={val => updateField("lead_intent", val === "none" ? "" : val)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select intent…" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {LEAD_INTENTS.map(i => (
                      <SelectItem key={i} value={i}>{i}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label className="text-xs">Next Action</Label>
                <Input
                  value={form.next_action}
                  onChange={e => updateField("next_action", e.target.value)}
                  placeholder="e.g., Call to follow up"
                />
              </div>
              <div>
                <Label className="text-xs">Next Action Date</Label>
                <Input
                  type="date"
                  value={form.next_action_date}
                  onChange={e => updateField("next_action_date", e.target.value)}
                />
              </div>
            </div>

            <div>
              <Label className="text-xs">Bid Due Date</Label>
              <Input
                type="date"
                value={form.bid_due_date}
                onChange={e => updateField("bid_due_date", e.target.value)}
              />
            </div>

            <div>
              <Label className="text-xs">Notes</Label>
              <Textarea
                value={form.notes_text}
                onChange={e => updateField("notes_text", e.target.value)}
                placeholder="Optional note to log at job creation…"
                rows={3}
              />
            </div>
          </CardContent>
        </Card>

        <div className="flex justify-end gap-3">
          <Link to="/jobs">
            <Button type="button" variant="outline">Cancel</Button>
          </Link>
          <Button type="submit" disabled={createMutation.isPending || checkingNumber}>
            <Save className="w-4 h-4 mr-1.5" />
            {createMutation.isPending ? "Creating..." : checkingNumber ? "Checking number..." : "Create Job"}
          </Button>
        </div>
      </form>
    </div>
  );
}