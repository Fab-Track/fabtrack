import React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const ENTITY_TYPES = ["Private Company", "Public Company", "Non-Profit", "Government", "Sole Proprietor"];
const VERTICALS = [
  "Construction",
  "Manufacturing",
  "Retail",
  "Technology",
  "Real Estate",
  "Professional Services",
  "Other",
];

export default function BusinessIdentityCard({ form, set }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-semibold">Business identity</CardTitle>
      </CardHeader>
      <CardContent className="grid sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2">
          <Label className="text-xs">DBA / brand name</Label>
          <Input
            value={form.dba_name}
            onChange={(e) => set("dba_name", e.target.value)}
            placeholder="High Country Metal Works"
          />
        </div>
        <div>
          <Label className="text-xs">Legal company name</Label>
          <Input
            value={form.legal_name}
            onChange={(e) => set("legal_name", e.target.value)}
            placeholder="Twin City Designs LLC"
            required
          />
        </div>
        <div>
          <Label className="text-xs">Entity type</Label>
          <Select value={form.entity_type} onValueChange={(v) => set("entity_type", v)}>
            <SelectTrigger>
              <SelectValue placeholder="Select entity type" />
            </SelectTrigger>
            <SelectContent>
              {ENTITY_TYPES.map((t) => (
                <SelectItem key={t} value={t}>{t}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-xs">EIN</Label>
          <Input
            value={form.ein}
            onChange={(e) => set("ein", e.target.value)}
            placeholder="12-3456789"
            required
          />
        </div>
        <div>
          <Label className="text-xs">Vertical</Label>
          <Select value={form.vertical} onValueChange={(v) => set("vertical", v)}>
            <SelectTrigger>
              <SelectValue placeholder="Select vertical" />
            </SelectTrigger>
            <SelectContent>
              {VERTICALS.map((v) => (
                <SelectItem key={v} value={v}>{v}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="sm:col-span-2">
          <Label className="text-xs">Business address</Label>
          <Input
            value={form.address}
            onChange={(e) => set("address", e.target.value)}
            placeholder="144 Draper Ln, Provo, UT 84601"
            required
          />
          <p className="text-[11px] text-muted-foreground mt-1">
            Street, city, STATE ZIP. Must match the address on your EIN filing.
          </p>
        </div>
        <div className="sm:col-span-2">
          <Label className="text-xs">Website</Label>
          <Input
            value={form.website}
            onChange={(e) => set("website", e.target.value)}
            placeholder="https://highcountrymetalworks.com"
          />
        </div>
      </CardContent>
    </Card>
  );
}