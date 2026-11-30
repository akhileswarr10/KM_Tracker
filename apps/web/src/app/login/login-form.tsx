"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

const COPY = {
  heading: "Sign in to Vehicle KM",
  subtitle: "Enter your login ID and password to open your logbook.",
  loginIdLabel: "Login ID",
  passwordLabel: "Password",
  submitButton: "Sign in",
  submittingButton: "Signing in",
  missingLoginId: "Enter your login ID.",
  missingPassword: "Enter your password.",
  invalidCredentials: "Login ID or password did not match. Check your details and try again.",
  rateLimited: "Too many failed attempts. Wait a few minutes and try again.",
  networkError: "Unable to reach the server. Check your connection and try again.",
} as const;

interface LoginApiResponse {
  data?: {
    user: {
      id: string;
      loginId: string;
      name: string;
      role: "ADMIN" | "DRIVER";
      mustChangePassword: boolean;
    };
  };
  error?: {
    code: string;
    message: string;
  };
}

export function LoginForm() {
  const router = useRouter();
  const [loginId, setLoginId] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [fieldErrors, setFieldErrors] = React.useState<{ loginId?: string; password?: string }>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const nextErrors: { loginId?: string; password?: string } = {};
    if (loginId.trim().length === 0) {
      nextErrors.loginId = COPY.missingLoginId;
    }
    if (password.length === 0) {
      nextErrors.password = COPY.missingPassword;
    }
    setFieldErrors(nextErrors);
    if (nextErrors.loginId || nextErrors.password) {
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          loginId: loginId.trim(),
          password,
          client: "web",
        }),
      });

      const payload = (await response.json()) as LoginApiResponse;

      if (!response.ok || !payload.data) {
        if (payload.error?.code === "RATE_LIMITED") {
          setFormError(COPY.rateLimited);
        } else {
          setFormError(COPY.invalidCredentials);
        }
        return;
      }

      const { user } = payload.data;
      if (user.mustChangePassword) {
        router.replace("/change-password");
        return;
      }
      if (user.role === "ADMIN") {
        router.replace("/admin");
        return;
      }
      router.replace("/driver/trips");
    } catch {
      setFormError(COPY.networkError);
    } finally {
      setIsSubmitting(false);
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
        id="login-id"
        label={COPY.loginIdLabel}
        required
        {...(fieldErrors.loginId !== undefined ? { error: fieldErrors.loginId } : {})}
      >
        <Input
          type="text"
          name="loginId"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          value={loginId}
          onChange={(e) => setLoginId(e.target.value)}
          disabled={isSubmitting}
        />
      </Field>

      <Field
        id="login-password"
        label={COPY.passwordLabel}
        required
        {...(fieldErrors.password !== undefined ? { error: fieldErrors.password } : {})}
      >
        <Input
          type="password"
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={isSubmitting}
        />
      </Field>

      <Button type="submit" disabled={isSubmitting} className="w-full">
        {isSubmitting ? COPY.submittingButton : COPY.submitButton}
      </Button>
    </form>
  );
}
