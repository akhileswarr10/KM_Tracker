"use client";

import * as React from "react";
import type { UploadUrlDto } from "@vkm/validators";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";

const MAX_BYTES = 8 * 1024 * 1024;
const IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic"]);
const ALL_MIMES = new Set([...IMAGE_MIMES, "application/pdf"]);

export interface PhotoUploadFieldProps {
  id: string;
  label: string;
  kind: "ODOMETER_START" | "ODOMETER_END" | "RECEIPT" | "CONDITION" | "OTHER";
  allowPdf?: boolean;
  required?: boolean;
  disabled?: boolean;
  value: string | null;
  onChange: (attachmentId: string | null) => void;
}

export function PhotoUploadField({
  id,
  label,
  kind,
  allowPdf = false,
  required = false,
  disabled = false,
  value,
  onChange,
}: PhotoUploadFieldProps) {
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = React.useState(false);
  const [fileName, setFileName] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setError(null);
    const allowed = allowPdf ? ALL_MIMES : IMAGE_MIMES;
    if (!allowed.has(file.type)) {
      setError(
        allowPdf
          ? "Choose a JPEG, PNG, WebP, HEIC image or PDF file."
          : "Choose a JPEG, PNG, WebP, or HEIC photo.",
      );
      return;
    }

    if (file.size <= 0 || file.size > MAX_BYTES) {
      setError("File is larger than 8 MB. Choose a smaller photo.");
      return;
    }

    setUploading(true);
    try {
      const urlRes = await fetch("/api/v1/attachments/upload-url", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          kind,
          mime: file.type,
          sizeBytes: file.size,
        }),
      });

      const urlJson = (await urlRes.json()) as {
        data?: UploadUrlDto;
        error?: { message?: string };
      };
      if (!urlRes.ok || !urlJson.data) {
        setError(urlJson.error?.message ?? "Could not start upload. Try again.");
        return;
      }

      const putRes = await fetch(urlJson.data.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });

      if (!putRes.ok) {
        setError("Upload failed. Check your connection and try again.");
        return;
      }

      setFileName(file.name);
      onChange(urlJson.data.attachmentId);
    } catch {
      setError("Could not upload the file. Check your connection and try again.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <Field id={id} label={required ? `${label} (required)` : label} {...(error ? { error } : {})}>
      <div className="flex flex-col gap-2 rounded-control border border-rule bg-chalk p-3">
        <input
          ref={inputRef}
          id={id}
          type="file"
          accept={
            allowPdf
              ? "image/jpeg,image/png,image/webp,image/heic,application/pdf"
              : "image/jpeg,image/png,image/webp,image/heic"
          }
          capture={allowPdf ? undefined : "environment"}
          onChange={(e) => void handleFileChange(e)}
          disabled={disabled || uploading}
          className="sr-only"
        />

        <div className="flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={disabled || uploading}
            onClick={() => inputRef.current?.click()}
          >
            {uploading ? "Uploading photo..." : value ? "Replace photo" : "Take or choose photo"}
          </Button>

          {value && !uploading && (
            <span className="text-12 font-medium text-signboard truncate">
              {fileName ? `Attached: ${fileName}` : "Photo attached"}
            </span>
          )}
        </div>
      </div>
    </Field>
  );
}
