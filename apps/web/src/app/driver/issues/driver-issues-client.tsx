"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import type { AvailableVehicleDto, VehicleIssueDto } from "@vkm/validators";
import { PhotoUploadField } from "@/components/attachments/photo-upload-field";
import { DriverShell } from "@/components/shells/driver-shell";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatusTag } from "@/components/ui/status-tag";
import { Textarea } from "@/components/ui/textarea";

function issueTagVariant(status: VehicleIssueDto["status"]) {
  if (status === "RESOLVED") return "verified" as const;
  if (status === "ACKNOWLEDGED") return "unverified" as const;
  return "error" as const;
}

function issueLabel(status: VehicleIssueDto["status"]) {
  if (status === "RESOLVED") return "Resolved";
  if (status === "ACKNOWLEDGED") return "Acknowledged";
  return "Open";
}

export function DriverIssuesClient() {
  const searchParams = useSearchParams();
  const initialVehicleId = searchParams.get("vehicleId") ?? "";

  const [vehicles, setVehicles] = React.useState<AvailableVehicleDto[]>([]);
  const [issues, setIssues] = React.useState<VehicleIssueDto[]>([]);
  const [vehicleId, setVehicleId] = React.useState<string>(initialVehicleId);
  const [title, setTitle] = React.useState<string>("");
  const [description, setDescription] = React.useState<string>("");
  const [photoId, setPhotoId] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [savedNotice, setSavedNotice] = React.useState<string | null>(null);

  const loadData = React.useCallback(async () => {
    try {
      const [vRes, iRes] = await Promise.all([
        fetch("/api/v1/vehicles/available"),
        fetch("/api/v1/issues?pageSize=25"),
      ]);
      if (vRes.ok) {
        const vj = (await vRes.json()) as { data?: AvailableVehicleDto[] };
        const list = vj.data ?? [];
        setVehicles(list);
        if (!vehicleId && list.length > 0) {
          setVehicleId(initialVehicleId || list[0]!.id);
        }
      }
      if (iRes.ok) {
        const ij = (await iRes.json()) as { data?: VehicleIssueDto[] };
        setIssues(ij.data ?? []);
      }
    } catch {
      setError("Could not load issues. Check your connection and try again.");
    }
  }, [initialVehicleId, vehicleId]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleSubmit() {
    if (submitting) return;
    if (!vehicleId || !title.trim() || !description.trim()) {
      setError("Select a vehicle and enter a title and description.");
      return;
    }

    setSubmitting(true);
    setError(null);
    setSavedNotice(null);

    try {
      const res = await fetch("/api/v1/issues", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vehicleId,
          title: title.trim(),
          description: description.trim(),
          ...(photoId ? { photoAttachmentId: photoId } : {}),
        }),
      });
      const json = (await res.json()) as {
        data?: VehicleIssueDto;
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Could not report issue.");
        return;
      }

      setTitle("");
      setDescription("");
      setPhotoId(null);
      setSavedNotice("Problem reported. An admin will review it.");
      await loadData();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <DriverShell
      title="Issues"
      activeNav="issues"
      actionBar={
        <Button
          type="button"
          size="lg"
          className="w-full"
          disabled={submitting || !vehicleId}
          onClick={() => void handleSubmit()}
        >
          {submitting ? "Submitting issue" : "Report a problem"}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        {error && (
          <div role="alert" className="rounded-panel border border-brake bg-sheet p-3 text-14 text-brake">
            {error}
          </div>
        )}
        {savedNotice && (
          <div role="status" className="rounded-panel border border-signboard bg-sheet p-3 text-14 text-ink">
            {savedNotice}
          </div>
        )}

        <section className="flex flex-col gap-4 rounded-panel border border-rule bg-sheet p-4">
          <div className="border-b border-rule pb-2">
            <h2 className="font-condensed text-23 font-semibold text-ink">Report a problem</h2>
            <p className="text-14 text-slate">Flag mechanical, tyre, or safety issues.</p>
          </div>

          <Field id="issue-vehicle" label="Vehicle">
            <Select value={vehicleId} onValueChange={setVehicleId}>
              <SelectTrigger id="issue-vehicle">
                <SelectValue placeholder="Select vehicle" />
              </SelectTrigger>
              <SelectContent>
                {vehicles.map((v) => (
                  <SelectItem key={v.id} value={v.id}>
                    {v.registrationNo} — {v.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field id="issue-title" label="Summary">
            <Input
              id="issue-title"
              placeholder="e.g. Rear left tyre puncture"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={submitting}
            />
          </Field>

          <Field id="issue-description" label="Details">
            <Textarea
              id="issue-description"
              rows={3}
              placeholder="Describe what happened"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={submitting}
            />
          </Field>

          <PhotoUploadField
            id="issue-photo"
            label="Photo (optional)"
            kind="CONDITION"
            value={photoId}
            onChange={setPhotoId}
            disabled={submitting}
          />
        </section>

        <section className="flex flex-col gap-2 rounded-panel border border-rule bg-sheet p-4">
          <h2 className="font-condensed text-19 font-semibold text-ink border-b border-rule pb-2">
            Your reported issues
          </h2>
          {issues.length === 0 ? (
            <p className="text-14 text-slate py-2">You have not reported any issues.</p>
          ) : (
            <ul className="divide-y divide-rule">
              {issues.map((iss) => (
                <li key={iss.id} className="py-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-ink">{iss.title}</span>
                    <StatusTag variant={issueTagVariant(iss.status)}>
                      {issueLabel(iss.status)}
                    </StatusTag>
                  </div>
                  <p className="text-12 text-slate">
                    {iss.vehicle?.registrationNo ?? "Vehicle"} ·{" "}
                    {new Date(iss.createdAt).toLocaleDateString("en-IN", {
                      timeZone: "Asia/Kolkata",
                    })}
                  </p>
                  <p className="text-13 text-slate">{iss.description}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </DriverShell>
  );
}
