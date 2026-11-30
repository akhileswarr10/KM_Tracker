export interface VehicleDto {
  id: string;
  registrationNo: string;
  name: string;
  brand: string;
  model: string;
  type: string;
  fuelType: string;
  initialOdometer: number;
  currentOdometer: number;
  insuranceExpiry: string | null;
  pucExpiry: string | null;
  status: "ACTIVE" | "INACTIVE";
  mileageMethod: "FULL_TO_FULL" | "RESERVE_TO_RESERVE" | "AUTO";
  requireOdometerPhoto: boolean;
  createdAt: string;
  inUse: boolean;
}

export interface VehicleAuditDto {
  id: string;
  action: string;
  actorId: string | null;
  reason: string | null;
  createdAt: string;
}

export interface VehicleDetailDto extends VehicleDto {
  history: VehicleAuditDto[];
}

export function formatDateInput(iso: string | null): string {
  if (!iso) return "";
  return iso.slice(0, 10);
}

export function formatDisplayDate(iso: string | null): string {
  if (!iso) return "Not set";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Not set";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

export function getDaysRemainingInfo(iso: string | null): {
  label: string;
  tone: "normal" | "soon" | "expired" | "none";
} {
  if (!iso) {
    return { label: "Not set", tone: "none" };
  }
  const target = new Date(iso);
  if (Number.isNaN(target.getTime())) {
    return { label: "Not set", tone: "none" };
  }
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const targetUtc = Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate());
  const diffDays = Math.round((targetUtc - todayUtc) / (24 * 60 * 60 * 1000));

  if (diffDays < 0) {
    const abs = Math.abs(diffDays);
    return {
      label: `Expired ${abs} ${abs === 1 ? "day" : "days"} ago`,
      tone: "expired",
    };
  }
  if (diffDays === 0) {
    return { label: "Expires today", tone: "expired" };
  }
  if (diffDays <= 30) {
    return {
      label: `${diffDays} ${diffDays === 1 ? "day" : "days"} left`,
      tone: "soon",
    };
  }
  return {
    label: `${diffDays} days left`,
    tone: "normal",
  };
}
