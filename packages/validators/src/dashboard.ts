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

export interface DriverDashboardActiveTrip {
  id: string;
  vehicleId: string;
  registrationNo: string;
  vehicleName: string;
  startKm: number;
  startedAt: string;
  destination: string | null;
  isStale: boolean;
}

export interface DriverDashboardStalePrompt {
  tripId: string;
  registrationNo: string;
  startedAt: string;
  hoursOpen: number;
}

export interface DriverDashboardRecentTrip {
  id: string;
  vehicleId: string;
  registrationNo: string;
  vehicleName: string;
  startedAt: string;
  endedAt: string | null;
  startKm: number;
  endKm: number | null;
  distanceKm: number | null;
  isVerified: boolean;
  reviewStatus: string;
  closureType: string | null;
}

export interface DriverDashboardRecentFuel {
  id: string;
  vehicleId: string;
  registrationNo: string;
  filledAt: string;
  odometerKm: number;
  litres: string;
  totalAmount: string;
}

export interface DriverDashboardDto {
  asOf: string;
  timeZone: string;
  driverName: string;
  activeTrip: DriverDashboardActiveTrip | null;
  staleTripPrompt: DriverDashboardStalePrompt | null;
  kmToday: AdminDashboardDistanceBuckets;
  kmThisMonth: AdminDashboardDistanceBuckets;
  recentTrips: DriverDashboardRecentTrip[];
  recentFuel: DriverDashboardRecentFuel[];
}
