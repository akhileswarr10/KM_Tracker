"use client";

import * as React from "react";
import Link from "next/link";
import type { AuditLogEntryDto } from "@vkm/validators";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const AUDIT_ACTIONS = [
  "LOGIN_FAILED",
  "USER_CREATED",
  "USER_UPDATED",
  "USER_DEACTIVATED",
  "PASSWORD_RESET",
  "PASSWORD_CHANGED",
  "VEHICLE_CREATED",
  "VEHICLE_UPDATED",
  "VEHICLE_DEACTIVATED",
  "ODOMETER_CORRECTED",
  "TRIP_STARTED",
  "TRIP_CLOSED",
  "TRIP_VOIDED",
  "TRIP_CORRECTED",
  "TRIP_REVIEW_RESOLVED",
  "FUEL_CREATED",
  "FUEL_UPDATED",
  "FUEL_VOIDED",
  "EXPENSE_CREATED",
  "EXPENSE_UPDATED",
  "EXPENSE_VOIDED",
  "MAINTENANCE_CREATED",
  "MAINTENANCE_UPDATED",
  "HANDOVER_CREATED",
  "ISSUE_REPORTED",
  "ISSUE_STATUS_CHANGED",
] as const;

const ENTITY_TYPES = [
  "Trip",
  "Vehicle",
  "User",
  "FuelRecord",
  "Expense",
  "MaintenanceRecord",
  "HandoverRecord",
  "VehicleIssue",
  "Auth",
] as const;

interface UserOption {
  id: string;
  name: string;
  loginId: string;
}

function formatIstDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function formatValue(val: unknown): string {
  if (val === undefined) return "—";
  if (val === null) return "null";
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
}

function getChangedFields(
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
): Array<{ field: string; before: unknown; after: unknown }> {
  const keys = new Set<string>([
    ...(before ? Object.keys(before) : []),
    ...(after ? Object.keys(after) : []),
  ]);
  const diffs: Array<{ field: string; before: unknown; after: unknown }> = [];
  for (const key of keys) {
    const b = before?.[key];
    const a = after?.[key];
    if (before && after) {
      if (JSON.stringify(b) !== JSON.stringify(a)) {
        diffs.push({ field: key, before: b, after: a });
      }
    } else {
      diffs.push({ field: key, before: b, after: a });
    }
  }
  return diffs;
}

function getEntityHref(entityType: string, entityId: string): string | null {
  switch (entityType) {
    case "Trip":
      return `/admin/trips/${entityId}`;
    case "Vehicle":
      return `/admin/vehicles/${entityId}`;
    case "MaintenanceRecord":
    case "HandoverRecord":
    case "VehicleIssue":
      return "/admin/maintenance";
    case "FuelRecord":
      return "/admin/fuel";
    case "Expense":
      return "/admin/expenses";
    case "User":
      return "/admin/drivers";
    default:
      return null;
  }
}

export function AdminAuditClient() {
  const [items, setItems] = React.useState<AuditLogEntryDto[]>([]);
  const [users, setUsers] = React.useState<UserOption[]>([]);
  const [total, setTotal] = React.useState(0);
  const [page, setPage] = React.useState(1);
  const pageSize = 25;

  const [actorId, setActorId] = React.useState("ALL");
  const [entityType, setEntityType] = React.useState("ALL");
  const [entityId, setEntityId] = React.useState("");
  const [action, setAction] = React.useState("ALL");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");

  const [expandedId, setExpandedId] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    async function loadUsers() {
      try {
        const res = await fetch("/api/v1/users?pageSize=100");
        if (!res.ok) return;
        const json = (await res.json()) as { data?: UserOption[] };
        if (active && json.data) setUsers(json.data);
      } catch {
        // Ignore dropdown load errors
      }
    }
    void loadUsers();
    return () => {
      active = false;
    };
  }, []);

  React.useEffect(() => {
    let active = true;
    async function loadAudit() {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        params.set("page", String(page));
        params.set("pageSize", String(pageSize));
        if (actorId !== "ALL") params.set("actorId", actorId);
        if (entityType !== "ALL") params.set("entityType", entityType);
        if (entityId.trim()) params.set("entityId", entityId.trim());
        if (action !== "ALL") params.set("action", action);
        if (from) params.set("from", from);
        if (to) params.set("to", to);

        const res = await fetch(`/api/v1/audit?${params.toString()}`);
        const json = (await res.json()) as {
          data?: AuditLogEntryDto[];
          meta?: { total: number };
          error?: { message?: string };
        };
        if (!active) return;
        if (!res.ok || !json.data) {
          setError(json.error?.message ?? "Could not load audit log.");
          return;
        }
        setItems(json.data);
        setTotal(json.meta?.total ?? json.data.length);
      } catch {
        if (active) setError("Could not reach the server.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadAudit();
    return () => {
      active = false;
    };
  }, [actorId, entityType, entityId, action, from, to, page]);

  function resetFilters() {
    setActorId("ALL");
    setEntityType("ALL");
    setEntityId("");
    setAction("ALL");
    setFrom("");
    setTo("");
    setPage(1);
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-4">
      {/* Single filter toolbar */}
      <div className="flex flex-wrap items-end gap-3 rounded-panel border border-rule bg-sheet p-4">
        <div className="w-44">
          <Field id="audit-actor" label="Actor">
            <Select
              value={actorId}
              onValueChange={(v) => {
                setActorId(v);
                setPage(1);
              }}
            >
              <SelectTrigger id="audit-actor">
                <SelectValue placeholder="All actors" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All actors</SelectItem>
                {users.map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    {u.name} ({u.loginId})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>

        <div className="w-44">
          <Field id="audit-entity-type" label="Entity type">
            <Select
              value={entityType}
              onValueChange={(v) => {
                setEntityType(v);
                setPage(1);
              }}
            >
              <SelectTrigger id="audit-entity-type">
                <SelectValue placeholder="All entities" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All entities</SelectItem>
                {ENTITY_TYPES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>

        <div className="w-44">
          <Field id="audit-entity-id" label="Entity ID">
            <Input
              id="audit-entity-id"
              value={entityId}
              placeholder="UUID or key"
              onChange={(e) => {
                setEntityId(e.target.value);
                setPage(1);
              }}
            />
          </Field>
        </div>

        <div className="w-48">
          <Field id="audit-action" label="Action">
            <Select
              value={action}
              onValueChange={(v) => {
                setAction(v);
                setPage(1);
              }}
            >
              <SelectTrigger id="audit-action">
                <SelectValue placeholder="All actions" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All actions</SelectItem>
                {AUDIT_ACTIONS.map((a) => (
                  <SelectItem key={a} value={a}>
                    {a}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>

        <div className="w-36">
          <Field id="audit-from" label="From (IST)">
            <Input
              id="audit-from"
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
            />
          </Field>
        </div>

        <div className="w-36">
          <Field id="audit-to" label="To (IST)">
            <Input
              id="audit-to"
              type="date"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setPage(1);
              }}
            />
          </Field>
        </div>

        <Button type="button" variant="secondary" size="sm" onClick={resetFilters}>
          Clear
        </Button>
      </div>

      {error && (
        <div role="alert" className="rounded-panel border border-brake bg-sheet p-4 text-14 text-brake">
          {error}
        </div>
      )}

      <div className="rounded-panel border border-rule bg-sheet">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Time (IST)</TableHead>
              <TableHead>Actor</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Entity</TableHead>
              <TableHead>Reason</TableHead>
              <TableHead className="text-right">Changes</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-slate py-6">
                  Loading audit entries...
                </TableCell>
              </TableRow>
            ) : items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-slate py-6">
                  No audit entries match these filters.
                </TableCell>
              </TableRow>
            ) : (
              items.map((entry) => {
                const isExpanded = expandedId === entry.id;
                const entityHref = getEntityHref(entry.entityType, entry.entityId);
                const diffs = isExpanded
                  ? getChangedFields(entry.before, entry.after)
                  : [];

                return (
                  <React.Fragment key={entry.id}>
                    <TableRow>
                      <TableCell className="tabular-nums text-slate whitespace-nowrap">
                        {formatIstDateTime(entry.createdAt)}
                      </TableCell>
                      <TableCell className="text-ink">
                        {entry.actorName
                          ? `${entry.actorName} (${entry.actorLoginId})`
                          : "System"}
                      </TableCell>
                      <TableCell className="font-mono text-13 text-ink">
                        {entry.action}
                      </TableCell>
                      <TableCell className="text-13">
                        {entityHref ? (
                          <Link href={entityHref} className="text-signboard underline">
                            {entry.entityType}: {entry.entityId.slice(0, 8)}
                          </Link>
                        ) : (
                          <span className="text-slate">
                            {entry.entityType}: {entry.entityId.slice(0, 8)}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-slate">
                        {entry.reason ?? "—"}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-expanded={isExpanded}
                          onClick={() =>
                            setExpandedId(isExpanded ? null : entry.id)
                          }
                        >
                          {isExpanded ? "Hide" : "Inspect"}
                        </Button>
                      </TableCell>
                    </TableRow>

                    {isExpanded && (
                      <TableRow>
                        <TableCell colSpan={6} className="bg-chalk p-4">
                          <div className="space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-13 text-slate">
                              <span>
                                Entity ID:{" "}
                                <span className="font-mono text-ink">
                                  {entry.entityId}
                                </span>
                              </span>
                              <span>
                                Request ID:{" "}
                                <span className="font-mono text-ink">
                                  {entry.requestId}
                                </span>
                              </span>
                            </div>

                            {diffs.length === 0 ? (
                              <p className="text-13 text-slate">
                                No changed fields recorded for this entry.
                              </p>
                            ) : (
                              <div className="rounded-panel border border-rule bg-sheet overflow-hidden">
                                <Table>
                                  <TableHeader>
                                    <TableRow>
                                      <TableHead>Field</TableHead>
                                      <TableHead>Before</TableHead>
                                      <TableHead>After</TableHead>
                                    </TableRow>
                                  </TableHeader>
                                  <TableBody>
                                    {diffs.map((d) => (
                                      <TableRow key={d.field}>
                                        <TableCell className="font-mono text-13 text-ink">
                                          {d.field}
                                        </TableCell>
                                        <TableCell className="font-mono text-13 text-slate break-all">
                                          {formatValue(d.before)}
                                        </TableCell>
                                        <TableCell className="font-mono text-13 text-ink break-all">
                                          {formatValue(d.after)}
                                        </TableCell>
                                      </TableRow>
                                    ))}
                                  </TableBody>
                                </Table>
                              </div>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </TableBody>
        </Table>

        <div className="flex items-center justify-between border-t border-rule px-4 py-3 text-13 text-slate">
          <span className="tabular-nums">
            {total.toLocaleString("en-IN")} total entries
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </Button>
            <span className="tabular-nums">
              Page {page} of {totalPages}
            </span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
