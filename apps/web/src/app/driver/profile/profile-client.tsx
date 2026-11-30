"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { DriverShell } from "@/components/shells/driver-shell";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

interface MeResponse {
  data?: {
    user: {
      id: string;
      loginId: string;
      name: string;
      phone: string | null;
    };
    role: "ADMIN" | "DRIVER";
    mustChangePassword: boolean;
  };
}

export function DriverProfileClient() {
  const router = useRouter();
  const [profile, setProfile] = React.useState<{
    name: string;
    loginId: string;
    phone: string | null;
  } | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);

  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [formError, setFormError] = React.useState<string | null>(null);
  const [formSuccess, setFormSuccess] = React.useState<string | null>(null);
  const [isSaving, setIsSaving] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    async function loadMe() {
      try {
        const res = await fetch("/api/v1/me");
        if (!res.ok) {
          router.replace("/login");
          return;
        }
        const json = (await res.json()) as MeResponse;
        if (active && json.data) {
          setProfile({
            name: json.data.user.name,
            loginId: json.data.user.loginId,
            phone: json.data.user.phone,
          });
        }
      } finally {
        if (active) setIsLoading(false);
      }
    }
    void loadMe();
    return () => {
      active = false;
    };
  }, [router]);

  async function handlePasswordSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (!currentPassword) {
      setFormError("Enter your current password.");
      return;
    }
    if (newPassword.length < 8) {
      setFormError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setFormError("New password and confirmation do not match.");
      return;
    }

    setIsSaving(true);
    try {
      const res = await fetch("/api/v1/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setFormError(json.error?.message ?? "Could not update password.");
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setFormSuccess("Password updated. Other sessions have been signed out.");
    } catch {
      setFormError("Unable to reach the server. Check your connection and try again.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleSignOut() {
    await fetch("/api/v1/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  return (
    <DriverShell
      title="Profile"
      {...(profile?.name !== undefined ? { driverName: profile.name } : {})}
      activeNav="profile"
      actionBar={
        <Button
          type="button"
          variant="secondary"
          className="w-full"
          size="lg"
          onClick={() => void handleSignOut()}
        >
          Sign out
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <section className="rounded-panel border border-rule bg-sheet p-4 space-y-3">
          <h2 className="font-condensed text-19 font-semibold text-ink">Account details</h2>
          {isLoading || !profile ? (
            <p className="text-14 text-slate">Loading profile</p>
          ) : (
            <dl className="divide-y divide-rule text-14">
              <div className="flex items-center justify-between py-2.5 first:pt-0">
                <dt className="text-slate">Name</dt>
                <dd className="font-medium text-ink">{profile.name}</dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate">Login ID</dt>
                <dd className="font-medium text-ink">{profile.loginId}</dd>
              </div>
              <div className="flex items-center justify-between py-2.5 last:pb-0">
                <dt className="text-slate">Phone</dt>
                <dd className="font-medium text-ink">{profile.phone ?? "Not set"}</dd>
              </div>
            </dl>
          )}
        </section>

        <section className="rounded-panel border border-rule bg-sheet p-4 space-y-4">
          <h2 className="font-condensed text-19 font-semibold text-ink">Change password</h2>

          {formError && (
            <div
              role="alert"
              className="rounded-input border border-brake bg-sheet px-3 py-2 text-14 font-medium text-brake"
            >
              {formError}
            </div>
          )}

          {formSuccess && (
            <div
              role="status"
              className="rounded-input border border-signboard bg-sheet px-3 py-2 text-14 font-medium text-signboard"
            >
              {formSuccess}
            </div>
          )}

          <form onSubmit={handlePasswordSubmit} noValidate className="flex flex-col gap-4">
            <Field id="profile-current-password" label="Current password" required>
              <Input
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                disabled={isSaving}
              />
            </Field>
            <Field
              id="profile-new-password"
              label="New password"
              hint="Use at least 8 characters."
              required
            >
              <Input
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={isSaving}
              />
            </Field>
            <Field id="profile-confirm-password" label="Confirm new password" required>
              <Input
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={isSaving}
              />
            </Field>
            <Button type="submit" disabled={isSaving} className="w-full">
              {isSaving ? "Updating password" : "Update password"}
            </Button>
          </form>
        </section>
      </div>
    </DriverShell>
  );
}
