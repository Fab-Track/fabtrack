import React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MessageSquare, Send } from "lucide-react";
import TextingStatusCard from "@/components/settings/texting/TextingStatusCard";
import SampleMessagesField from "@/components/settings/texting/SampleMessagesField";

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

export default function TextingSetup() {
  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-4">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-accent/15 flex items-center justify-center shrink-0">
          <MessageSquare className="w-5 h-5 text-accent" />
        </div>
        <div>
          <h1 className="text-lg font-bold leading-tight">Set up texting</h1>
          <p className="text-xs text-muted-foreground">
            Register your shop for A2P 10DLC texting. Preview only, nothing is saved.
          </p>
        </div>
      </div>

      <div className="grid lg:grid-cols-[1fr_300px] gap-4 items-start">
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold">Business identity</CardTitle>
            </CardHeader>
            <CardContent className="grid sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <Label className="text-xs">DBA / brand name</Label>
                <Input placeholder="High Country Metal Works" />
              </div>
              <div>
                <Label className="text-xs">Legal company name</Label>
                <Input placeholder="Twin City Designs LLC" />
              </div>
              <div>
                <Label className="text-xs">Entity type</Label>
                <Select>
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
                <Input placeholder="12-3456789" />
              </div>
              <div>
                <Label className="text-xs">Vertical</Label>
                <Select>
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
                <Input placeholder="144 Draper Ln, Provo, UT 84601" />
                <p className="text-[11px] text-muted-foreground mt-1">
                  Street, city, STATE ZIP. Must match the address on your EIN filing.
                </p>
              </div>
              <div className="sm:col-span-2">
                <Label className="text-xs">Website</Label>
                <Input placeholder="https://highcountrymetalworks.com" />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold">Registration contact</CardTitle>
            </CardHeader>
            <CardContent className="grid sm:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Contact name</Label>
                <Input placeholder="Jordan Reyes" />
              </div>
              <div>
                <Label className="text-xs">Contact phone</Label>
                <Input placeholder="(801) 555-0142" />
              </div>
              <div className="sm:col-span-2">
                <Label className="text-xs">Contact email</Label>
                <Input type="email" placeholder="info@highcountrymetalworks.com" />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold">Messaging program</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label className="text-xs">Use-case description</Label>
                <Textarea
                  rows={3}
                  placeholder="Estimate-ready notifications, job status updates, ready-for-install notices, invoice and payment links, and two-way replies from customers."
                  className="text-sm"
                />
                <p className="text-[11px] text-muted-foreground mt-1">
                  What your shop texts customers about. Shown to carriers during review.
                </p>
              </div>

              <SampleMessagesField />

              <div>
                <Label className="text-xs">Customer opt-in description</Label>
                <Textarea
                  rows={3}
                  placeholder="Customers check the texting consent box on our website quote form and confirm verbally when booking. Every message includes Reply STOP to opt out."
                  className="text-sm"
                />
                <p className="text-[11px] text-muted-foreground mt-1">
                  It must describe how THEIR customers consent to receive texts from your shop.
                </p>
              </div>
            </CardContent>
          </Card>

          <div className="flex flex-wrap items-center gap-3">
            <Button className="gap-1.5">
              <Send className="w-4 h-4" /> Submit for review
            </Button>
            <p className="text-[11px] text-muted-foreground">
              Your brand and campaign go to the carriers for review. You'll be notified when texting is active.
            </p>
          </div>
        </div>

        <div className="space-y-4 lg:sticky lg:top-4">
          <TextingStatusCard status="not_started" />
          <Card>
            <CardContent className="p-4 text-[11px] text-muted-foreground leading-relaxed">
              Texting stays off until carriers approve your brand and campaign. Opt-outs are honored automatically
              for every number on your account.
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}