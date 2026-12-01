import { z } from "zod";
import { expenseCategorySchema } from "./expense";

export type DashboardExpenseCategory = z.infer<typeof expenseCategorySchema>;

export interface AdminDashboardOnRoadItem {
  tripId: string;
  vehicleId: string;
  registrationNo: string;
  vehicleName: string;
  driverId: string;
  driverName: string;
  driverLoginId: string;
  startedAt: string;
  startKm: number;
  destination: string | null;
  isStale: boolean;
}

export interface AdminDashboardAttentionCounts {
  pendingReviews: number;
  staleTrips: number;
  openIssues: number;
  servicesDue: number;
  documentsExpiring: number;
}

export interface AdminDashboardDistanceBuckets {
  verifiedKm: number;
  unverifiedKm: number;
  unresolvedCount: number;
  unresolvedUpperBoundKm: number;
}

export interface AdminDashboardMonthlyKmRow extends AdminDashboardDistanceBuckets {
  month: string;
}

export interface AdminDashboardExpenseCategoryRow {
  category: DashboardExpenseCategory;
  count: number;
  totalAmount: string;
}

export interface AdminDashboardDto {
  asOf: string;
  timeZone: string;
  activeVehicleCount: number;
  onRoadNow: AdminDashboardOnRoadItem[];
  attention: AdminDashboardAttentionCounts;
  kmToday: AdminDashboardDistanceBuckets;
  kmThisMonth: AdminDashboardDistanceBuckets;
  expensesThisMonth: {
    totalAmount: string;
    count: number;
    byCategory: AdminDashboardExpenseCategoryRow[];
  };
  fleetMileageMedianKmPerLitre: number | null;
  monthlyKmSeries: AdminDashboardMonthlyKmRow[];
}
