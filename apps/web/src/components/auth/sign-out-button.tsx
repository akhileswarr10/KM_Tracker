"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export function SignOutButton() {
  const router = useRouter();
  const [signingOut, setSigningOut] = React.useState(false);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch("/api/v1/auth/logout", { method: "POST" });
    } finally {
      router.replace("/login");
    }
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={signingOut}
      onClick={() => void handleSignOut()}
      className="w-full justify-start px-2 text-13 text-slate hover:text-ink"
    >
      {signingOut ? "Signing out" : "Sign out"}
    </Button>
  );
}
