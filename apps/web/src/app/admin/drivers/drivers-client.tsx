"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm, type Resolver } from "react-hook-form";
import { createUserSchema, updateUserSchema } from "@vkm/validators";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface UserDto {
  id: string;
  loginId: string;
  name: string;
  role: "ADMIN" | "DRIVER";
  isActive: boolean;
  mustChangePassword: boolean;
  phone: string | null;
  createdAt: string;
}

interface TempPasswordState {
  loginId: string;
  name: string;
  temporaryPassword: string;
}

type UserFormValues = {
  loginId: string;
  name: string;
  role: "ADMIN" | "DRIVER";
  phone: string;
};

interface ApiErrorPayload {
  error?: {
    code?: string;
    message?: string;
    details?: {
      field?: string;
      issues?: Array<{ path: string; message: string }>;
    };
  };
}

function UserFormDialog({
  open,
  onOpenChange,
  editingUser,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingUser: UserDto | null;
  onSaved: (tempPassword: TempPasswordState | null) => void;
}) {
  const isEdit = editingUser !== null;
  const [formError, setFormError] = React.useState<string | null>(null);

  const schema = isEdit ? updateUserSchema : createUserSchema;
  const resolver = zodResolver(
    schema as Parameters<typeof zodResolver>[0],
  ) as unknown as Resolver<UserFormValues>;

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<UserFormValues>({
    resolver,
    defaultValues: {
      loginId: editingUser?.loginId ?? "",
      name: editingUser?.name ?? "",
      role: editingUser?.role ?? "DRIVER",
      phone: editingUser?.phone ?? "",
    },
  });

  React.useEffect(() => {
    if (open) {
      setFormError(null);
      reset({
        loginId: editingUser?.loginId ?? "",
        name: editingUser?.name ?? "",
        role: editingUser?.role ?? "DRIVER",
        phone: editingUser?.phone ?? "",
      });
    }
  }, [open, editingUser, reset]);

  async function onSubmit(values: UserFormValues) {
    setFormError(null);
    const url = isEdit ? `/api/v1/users/${editingUser.id}` : "/api/v1/users";
    const method = isEdit ? "PATCH" : "POST";
    const payload = isEdit
      ? {
          name: values.name,
          role: values.role,
          phone: values.phone || null,
        }
      : {
          loginId: values.loginId,
          name: values.name,
          role: values.role,
          phone: values.phone || null,
        };

    try {
      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await response.json()) as {
        data?: UserDto | { user: UserDto; temporaryPassword: string };
      } & ApiErrorPayload;

      if (!response.ok || !json.data) {
        const field = json.error?.details?.field;
        if (field && field in values) {
          setError(field as keyof UserFormValues, {
            type: "server",
            message: json.error?.message ?? "Invalid value",
          });
          return;
        }
        setFormError(json.error?.message ?? "Could not save user details.");
        return;
      }

      if (!isEdit && "temporaryPassword" in json.data) {
        onSaved({
          loginId: json.data.user.loginId,
          name: json.data.user.name,
          temporaryPassword: json.data.temporaryPassword,
        });
      } else {
        onSaved(null);
      }
    } catch {
      setFormError("Unable to reach the server. Check your connection and try again.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit user" : "Add user"}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Update account name, role, or phone number."
              : "Creates an account with a one-time temporary password."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
          {formError && (
            <div
              role="alert"
              className="rounded-input border border-brake bg-sheet px-3 py-2.5 text-14 font-medium text-brake"
            >
              {formError}
            </div>
          )}

          {!isEdit && (
            <Field
              id="user-loginId"
              label="Login ID"
              required
              {...(errors.loginId?.message !== undefined
                ? { error: errors.loginId.message }
                : {})}
            >
              <Input
                type="text"
                placeholder="driver5"
                autoCapitalize="none"
                disabled={isSubmitting}
                {...register("loginId")}
              />
            </Field>
          )}

          <Field
            id="user-name"
            label="Full name"
            required
            {...(errors.name?.message !== undefined ? { error: errors.name.message } : {})}
          >
            <Input
              type="text"
              placeholder="Suresh Babu"
              disabled={isSubmitting}
              {...register("name")}
            />
          </Field>

          <Field
            id="user-role"
            label="Role"
            required
            {...(errors.role?.message !== undefined ? { error: errors.role.message } : {})}
          >
            <Controller
              control={control}
              name="role"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange} disabled={isSubmitting}>
                  <SelectTrigger id="user-role">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="DRIVER">Driver</SelectItem>
                    <SelectItem value="ADMIN">Admin</SelectItem>
                  </SelectContent>
                </Select>
              )}
            />
          </Field>

          <Field
            id="user-phone"
            label="Phone number"
            {...(errors.phone?.message !== undefined ? { error: errors.phone.message } : {})}
          >
            <Input
              type="tel"
              placeholder="+91-98470-00000"
              disabled={isSubmitting}
              {...register("phone")}
            />
          </Field>

          <div className="flex items-center justify-end gap-3 border-t border-rule pt-4">
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isEdit
                ? isSubmitting
                  ? "Saving"
                  : "Save changes"
                : isSubmitting
                  ? "Creating"
                  : "Add user"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DriversClient() {
  const [users, setUsers] = React.useState<UserDto[]>([]);
  const [total, setTotal] = React.useState(0);
  const [page, setPage] = React.useState(1);
  const pageSize = 20;
  const [q, setQ] = React.useState("");
  const [roleFilter, setRoleFilter] = React.useState<"ALL" | "DRIVER" | "ADMIN">("ALL");
  const [activeFilter, setActiveFilter] = React.useState<"ALL" | "true" | "false">("ALL");
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editingUser, setEditingUser] = React.useState<UserDto | null>(null);
  const [tempPasswordInfo, setTempPasswordInfo] = React.useState<TempPasswordState | null>(null);
  const [copied, setCopied] = React.useState(false);

  const loadUsers = React.useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (q.trim() !== "") params.set("q", q.trim());
      if (roleFilter !== "ALL") params.set("role", roleFilter);
      if (activeFilter !== "ALL") params.set("isActive", activeFilter);

      const response = await fetch(`/api/v1/users?${params.toString()}`);
      if (!response.ok) {
        setError("Unable to load users. Refresh the page to try again.");
        return;
      }
      const json = (await response.json()) as {
        data: UserDto[];
        meta: { total: number };
      };
      setUsers(json.data);
      setTotal(json.meta.total);
    } catch {
      setError("Unable to reach the server. Check your connection and try again.");
    } finally {
      setIsLoading(false);
    }
  }, [page, q, roleFilter, activeFilter]);

  React.useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  async function handleResetPassword(user: UserDto) {
    setActionError(null);
    try {
      const response = await fetch(`/api/v1/users/${user.id}/reset-password`, {
        method: "POST",
      });
      const json = (await response.json()) as {
        data?: { user: UserDto; temporaryPassword: string };
        error?: { message?: string };
      };
      if (!response.ok || !json.data) {
        setActionError(json.error?.message ?? "Could not reset password.");
        return;
      }
      setCopied(false);
      setTempPasswordInfo({
        loginId: json.data.user.loginId,
        name: json.data.user.name,
        temporaryPassword: json.data.temporaryPassword,
      });
      void loadUsers();
    } catch {
      setActionError("Unable to reach the server. Check your connection and try again.");
    }
  }

  async function handleDeactivate(user: UserDto) {
    setActionError(null);
    try {
      const response = await fetch(`/api/v1/users/${user.id}/deactivate`, {
        method: "POST",
      });
      const json = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setActionError(json.error?.message ?? "Could not deactivate account.");
        return;
      }
      void loadUsers();
    } catch {
      setActionError("Unable to reach the server. Check your connection and try again.");
    }
  }

  async function handleCopyTempPassword() {
    if (!tempPasswordInfo) return;
    await navigator.clipboard.writeText(tempPasswordInfo.temporaryPassword);
    setCopied(true);
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="flex flex-col gap-4">
      {/* Single filter toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-rule bg-sheet p-3">
        <div className="flex flex-wrap items-center gap-3">
          <Input
            type="search"
            aria-label="Search users"
            placeholder="Search name, login ID or phone"
            value={q}
            onChange={(e) => {
              setPage(1);
              setQ(e.target.value);
            }}
            className="w-64"
          />
          <Select
            value={roleFilter}
            onValueChange={(value) => {
              setPage(1);
              setRoleFilter(value as "ALL" | "DRIVER" | "ADMIN");
            }}
          >
            <SelectTrigger aria-label="Filter by role" className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All roles</SelectItem>
              <SelectItem value="DRIVER">Driver</SelectItem>
              <SelectItem value="ADMIN">Admin</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={activeFilter}
            onValueChange={(value) => {
              setPage(1);
              setActiveFilter(value as "ALL" | "true" | "false");
            }}
          >
            <SelectTrigger aria-label="Filter by status" className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All statuses</SelectItem>
              <SelectItem value="true">Active</SelectItem>
              <SelectItem value="false">Inactive</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <Button
          type="button"
          onClick={() => {
            setEditingUser(null);
            setFormOpen(true);
          }}
        >
          Add user
        </Button>
      </div>

      {(error || actionError) && (
        <div
          role="alert"
          className="rounded-panel border border-brake bg-sheet px-4 py-3 text-14 font-medium text-brake"
        >
          {error ?? actionError}
        </div>
      )}

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Login ID</TableHead>
            <TableHead>Role</TableHead>
            <TableHead>Phone</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {isLoading ? (
            <TableRow>
              <TableCell colSpan={6} className="text-center text-slate py-6">
                Loading users
              </TableCell>
            </TableRow>
          ) : users.length === 0 ? (
            <TableRow>
              <TableCell colSpan={6} className="text-center text-slate py-6">
                No users match the current filter.
              </TableCell>
            </TableRow>
          ) : (
            users.map((user) => (
              <TableRow key={user.id}>
                <TableCell className="font-medium text-ink">{user.name}</TableCell>
                <TableCell className="text-14 text-slate">{user.loginId}</TableCell>
                <TableCell className="text-14 text-ink">
                  {user.role === "ADMIN" ? "Admin" : "Driver"}
                </TableCell>
                <TableCell className="text-14 text-slate">{user.phone ?? "Not set"}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap items-center gap-2">
                    {user.isActive ? (
                      <StatusTag variant="verified">Active</StatusTag>
                    ) : (
                      <StatusTag variant="pending">Inactive</StatusTag>
                    )}
                    {user.isActive && user.mustChangePassword && (
                      <StatusTag variant="unverified">Temp password</StatusTag>
                    )}
                  </div>
                </TableCell>
                <TableCell className="text-right">
                  <div className="inline-flex items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setEditingUser(user);
                        setFormOpen(true);
                      }}
                    >
                      Edit
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={!user.isActive}
                      onClick={() => void handleResetPassword(user)}
                    >
                      Reset password
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={!user.isActive}
                      onClick={() => void handleDeactivate(user)}
                    >
                      Deactivate
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-rule bg-sheet px-4 py-2.5 text-14 text-slate">
        <div>
          Page {page} of {totalPages} ({total} {total === 1 ? "user" : "users"})
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={page <= 1 || isLoading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={page >= totalPages || isLoading}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      </div>

      <UserFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        editingUser={editingUser}
        onSaved={(temp) => {
          setFormOpen(false);
          if (temp) {
            setCopied(false);
            setTempPasswordInfo(temp);
          }
          void loadUsers();
        }}
      />

      {/* One-time temporary password dialog — never retrievable again once closed */}
      <Dialog
        open={tempPasswordInfo !== null}
        onOpenChange={(open) => {
          if (!open) {
            setTempPasswordInfo(null);
            setCopied(false);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Temporary password created</DialogTitle>
            <DialogDescription>
              Hand this temporary password over securely in person or by phone. It will not be
              shown again once you close this dialog.
            </DialogDescription>
          </DialogHeader>

          {tempPasswordInfo && (
            <div className="flex flex-col gap-4">
              <div className="rounded-panel border border-rule bg-chalk p-3 space-y-2">
                <div className="text-13 text-slate">
                  Account: <span className="font-medium text-ink">{tempPasswordInfo.name}</span> (
                  {tempPasswordInfo.loginId})
                </div>
                <div className="flex items-center justify-between gap-3 rounded-input border border-rule bg-sheet px-3 py-2">
                  <code className="font-condensed text-19 font-semibold tracking-wide text-ink select-all">
                    {tempPasswordInfo.temporaryPassword}
                  </code>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleCopyTempPassword()}
                  >
                    {copied ? "Copied" : "Copy"}
                  </Button>
                </div>
              </div>

              <div className="flex justify-end">
                <Button
                  type="button"
                  onClick={() => {
                    setTempPasswordInfo(null);
                    setCopied(false);
                  }}
                >
                  Done
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
