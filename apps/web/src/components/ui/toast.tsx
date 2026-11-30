"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ToastItem {
  id: string;
  title?: string;
  description?: string;
  variant?: "default" | "success" | "destructive" | "unverified";
}

interface ToastContextType {
  toasts: ToastItem[];
  toast: (item: Omit<ToastItem, "id">) => void;
  dismiss: (id: string) => void;
}

const ToastContext = React.createContext<ToastContextType | undefined>(undefined);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);

  const toast = React.useCallback((item: Omit<ToastItem, "id">) => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts((prev) => [...prev, { ...item, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismiss = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ toasts, toast, dismiss }}>
      {children}
      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextType {
  const context = React.useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return context;
}

export function ToastViewport({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}) {
  return (
    <div
      aria-live="polite"
      aria-label="Notifications"
      className="fixed bottom-4 right-4 z-50 flex max-h-screen w-full max-w-sm flex-col gap-2 p-2 pointer-events-none"
    >
      {toasts.map((item) => (
        <div
          key={item.id}
          className={cn(
            "pointer-events-auto flex w-full items-start justify-between gap-3 rounded-panel border bg-sheet p-3.5 text-ink transition-all",
            item.variant === "destructive" && "border-brake bg-sheet text-ink",
            item.variant === "success" && "border-signboard bg-sheet text-ink",
            item.variant === "unverified" && "border-milestone bg-sheet text-ink",
            (!item.variant || item.variant === "default") && "border-rule bg-sheet text-ink",
          )}
        >
          <div className="flex-1 space-y-1">
            {item.title && (
              <div className="text-14 font-semibold leading-tight text-ink">
                {item.title}
              </div>
            )}
            {item.description && (
              <div className="text-13 text-slate leading-snug">
                {item.description}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => onDismiss(item.id)}
            className="inline-flex h-6 w-6 items-center justify-center rounded-button text-slate hover:bg-chalk hover:text-ink focus-visible:outline-2 focus-visible:outline-signboard focus-visible:outline-offset-2 transition-colors cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
