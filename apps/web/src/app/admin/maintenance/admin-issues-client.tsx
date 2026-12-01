"use client";

import * as React from "react";
import type { VehicleIssueDto } from "@vkm/validators";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatusTag } from "@/components/ui/status-tag";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

function statusVariant(s: VehicleIssueDto["status"]) {
  if (s === "RESOLVED") return "verified" as const;
  if (s === "ACKNOWLEDGED") return "unverified" as const;
  return "error" as const;
}

export function AdminIssuesClient() {
  const [items, setItems] = React.useState<VehicleIssueDto[]>([]);
  const [statusFilter, setStatusFilter] = React.useState<string>("ALL");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const loadIssues = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ pageSize: "50" });
      if (statusFilter !== "ALL") qs.set("status", statusFilter);
      const res = await fetch(`/api/v1/issues?${qs.toString()}`);
      const json = (await res.json()) as {
        data?: VehicleIssueDto[];
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Could not load vehicle issues.");
        return;
      }
      setItems(json.data);
    } catch {
      setError("Could not reach the server.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  React.useEffect(() => {
    void loadIssues();
  }, [loadIssues]);

  async function updateStatus(issueId: string, status: "OPEN" | "ACKNOWLEDGED" | "RESOLVED") {
    setError(null);
    try {
      const res = await fetch(`/api/v1/issues/${issueId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        setError("Could not update issue status.");
        return;
      }
      await loadIssues();
    } catch {
      setError("Could not reach the server.");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between gap-3 rounded-panel border border-rule bg-sheet p-4">
        <div className="w-48">
          <Field id="issue-status-filter" label="Status">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger id="issue-status-filter">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All statuses</SelectItem>
                <SelectItem value="OPEN">Open</SelectItem>
                <SelectItem value="ACKNOWLEDGED">Acknowledged</SelectItem>
                <SelectItem value="RESOLVED">Resolved</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-panel border border-brake bg-sheet p-3 text-14 text-brake">
          {error}
        </div>
      )}

      <div className="rounded-panel border border-rule bg-sheet overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Vehicle</TableHead>
              <TableHead>Issue</TableHead>
              <TableHead>Reported by</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-slate py-6">
                  Loading issues...
                </TableCell>
              </TableRow>
            ) : items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-slate py-6">
                  No vehicle issues match this filter.
                </TableCell>
              </TableRow>
            ) : (
              items.map((iss) => (
                <TableRow key={iss.id}>
                  <TableCell className="font-medium whitespace-nowrap">
                    {iss.vehicle?.registrationNo ?? iss.vehicleId}
                  </TableCell>
                  <TableCell>
                    <div className="font-medium text-ink">{iss.title}</div>
                    <div className="text-12 text-slate max-w-[360px] truncate">{iss.description}</div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-slate">
                    {iss.reportedBy?.name ?? "—"}
                  </TableCell>
                  <TableCell>
                    <StatusTag variant={statusVariant(iss.status)}>{iss.status}</StatusTag>
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      {iss.attachments && iss.attachments.length > 0 && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={async () => {
                            const res = await fetch(
                              `/api/v1/attachments/${iss.attachments![0]!.id}/url`,
                            );
                            if (!res.ok) return;
                            const json = (await res.json()) as { data?: { url: string } };
                            if (json.data?.url) {
                              window.open(json.data.url, "_blank", "noopener,noreferrer");
                            }
                          }}
                        >
                          Photo
                        </Button>
                      )}
                      {iss.status === "OPEN" && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => void updateStatus(iss.id, "ACKNOWLEDGED")}
                        >
                          Acknowledge
                        </Button>
                      )}
                      {iss.status !== "RESOLVED" && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => void updateStatus(iss.id, "RESOLVED")}
                        >
                          Resolve
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
