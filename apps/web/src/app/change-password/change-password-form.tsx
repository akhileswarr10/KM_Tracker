"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

const COPY = {
  heading: "Update your password",
  subtitle: "Your account uses a temporary password. Set a new password before continuing.",
  currentLabel: "Current password",
  newLabel: "New password",
  newHint: "Use at least 8 characters.",
  confirmLabel: "Confirm new password",
  submitButton: "Update password",
  submittingButton: "Updating password",
  signOutButton: "Sign out",
  missingCurrent: "Enter your current password.",
  tooShortNew: "New password must be at least 8 characters.",
  mismatchConfirm: "New password and confirmation do not match.",
  wrongCurrent: "The current password did not match. Check it and try again.",
  networkError: "Unable to reach the server. Check your connection and try again.",
} as const;

interface ApiEnvelope {
  data?: unknown;
  error?: {
    code: string;
    message: string;
  };
}

interface MeEnvelope {
  data?: {
    role: "ADMIN" | "DRIVER";
  };
}

export function ChangePasswordForm() {
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [fieldErrors, setFieldErrors] = React.useState<{
    current?: string;
    newPass?: string;
    confirm?: string;
  }>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const nextErrors: { current?: string; newPass?: string; confirm?: string } = {};
    if (currentPassword.length === 0) {
      nextErrors.current = COPY.missingCurrent;
    }
    if (newPassword.length < 8) {
      nextErrors.newPass = COPY.tooShortNew;
    }
    if (confirmPassword !== newPassword) {
      nextErrors.confirm = COPY.mismatchConfirm;
    }
    setFieldErrors(nextErrors);
    if (nextErrors.current || nextErrors.newPass || nextErrors.confirm) {
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/v1/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });

      const payload = (await response.json()) as ApiEnvelope;
      if (!response.ok) {
        if (response.status === 401 && payload.error?.code === "UNAUTHENTICATED") {
          setFormError(COPY.wrongCurrent);
          return;
        }
        setFormError(payload.error?.message ?? COPY.networkError);
        return;
      }

      const meRes = await fetch("/api/v1/me");
      if (meRes.ok) {
        const meData = (await meRes.json()) as MeEnvelope;
        if (meData.data?.role === "ADMIN") {
          router.replace("/admin");
          return;
        }
      }
      router.replace("/driver/trips");
    } catch {
      setFormError(COPY.networkError);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSignOut() {
    setIsSubmitting(true);
    try {
      await fetch("/api/v1/auth/logout", { method: "POST" });
    } finally {
      router.replace("/login");
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5 border-b border-rule pb-4">
        <h1 className="font-condensed text-28 font-semibold tracking-tight text-ink">
          {COPY.heading}
        </h1>
        <p className="text-15 text-slate leading-normal">{COPY.subtitle}</p>
      </div>

      {formError && (
        <div
          role="alert"
          className="rounded-input border border-brake bg-sheet px-3 py-2.5 text-14 font-medium text-brake"
        >
          {formError}
        </div>
      )}

      <Field
        id="current-password"
        label={COPY.currentLabel}
        required
        {...(fieldErrors.current !== undefined ? { error: fieldErrors.current } : {})}
      >
        <Input
          type="password"
          name="currentPassword"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          disabled={isSubmitting}
        />
      </Field>

      <Field
        id="new-password"
        label={COPY.newLabel}
        hint={COPY.newHint}
        required
        {...(fieldErrors.newPass !== undefined ? { error: fieldErrors.newPass } : {})}
      >
        <Input
          type="password"
          name="newPassword"
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          disabled={isSubmitting}
        />
      </Field>

      <Field
        id="confirm-password"
        label={COPY.confirmLabel}
        required
        {...(fieldErrors.confirm !== undefined ? { error: fieldErrors.confirm } : {})}
      >
        <Input
          type="password"
          name="confirmPassword"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          disabled={isSubmitting}
        />
      </Field>

      <div className="flex flex-col gap-3 pt-1">
        <Button type="submit" disabled={isSubmitting} className="w-full">
          {isSubmitting ? COPY.submittingButton : COPY.submitButton}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={isSubmitting}
          onClick={handleSignOut}
          className="w-full"
        >
          {COPY.signOutButton}
        </Button>
      </div>
    </form>
  );
}
