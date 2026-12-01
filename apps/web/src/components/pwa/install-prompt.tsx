"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";

const DISMISSED_KEY = "vkm_pwa_install_dismissed";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/**
 * Shown only after a driver completes a trip. Dismissible and never shown again once dismissed.
 */
export function InstallPrompt({ showAfterTrip }: { showAfterTrip: boolean }) {
  const [deferredPrompt, setDeferredPrompt] =
    React.useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = React.useState<boolean>(true);
  const [installed, setInstalled] = React.useState<boolean>(false);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const wasDismissed = window.localStorage.getItem(DISMISSED_KEY) === "1";
    setDismissed(wasDismissed);

    function handleBeforeInstall(e: Event) {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    }

    function handleInstalled() {
      setInstalled(true);
      setDeferredPrompt(null);
    }

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  if (!showAfterTrip || dismissed || installed || !deferredPrompt) {
    return null;
  }

  async function handleInstall() {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === "dismissed") {
      window.localStorage.setItem(DISMISSED_KEY, "1");
      setDismissed(true);
    } else {
      setInstalled(true);
    }
    setDeferredPrompt(null);
  }

  function handleDismiss() {
    window.localStorage.setItem(DISMISSED_KEY, "1");
    setDismissed(true);
  }

  return (
    <section
      aria-label="Install app"
      className="rounded-panel border border-rule bg-sheet p-4 space-y-3"
    >
      <p className="text-14 text-ink">
        Add VKM to your home screen for quick access at the vehicle.
      </p>
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          className="min-h-[44px]"
          onClick={() => void handleInstall()}
        >
          Install
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="min-h-[44px]"
          onClick={handleDismiss}
        >
          Not now
        </Button>
      </div>
    </section>
  );
}
