-- Migration 3: Align schema to ARCHITECTURE.md spec + add all database invariants
-- Applied manually via prisma db execute; recorded with prisma migrate resolve --applied
-- This migration:
--   1. Aligns column types (UUID->TEXT, date fields, Decimal precision) to match schema.prisma
--   2. Renames VehicleCondition enum to HandoverCondition
--   3. Removes updatedAt from User and Vehicle (not in spec)
--   4. Adds missing voidedBy relations (Expense, FuelRecord, Maintenance, Trip)
--   5. Rebuilds indexes to match spec (drop old, add new)
--   6. Adds all hand-written SQL invariants from ARCHITECTURE.md section 4

-- CreateEnum (HandoverCondition replaces VehicleCondition)
CREATE TYPE "HandoverCondition" AS ENUM ('GOOD', 'MINOR_ISSUES', 'NEEDS_ATTENTION');

-- DropForeignKey (drop all FKs referencing tables whose PKs are being changed from UUID to TEXT)
ALTER TABLE "Attachment" DROP CONSTRAINT "Attachment_expenseId_fkey";
ALTER TABLE "Attachment" DROP CONSTRAINT "Attachment_handoverId_fkey";
ALTER TABLE "Attachment" DROP CONSTRAINT "Attachment_issueId_fkey";
ALTER TABLE "Attachment" DROP CONSTRAINT "Attachment_maintenanceId_fkey";
ALTER TABLE "Attachment" DROP CONSTRAINT "Attachment_tripId_fkey";
ALTER TABLE "Attachment" DROP CONSTRAINT "Attachment_uploadedById_fkey";
ALTER TABLE "Expense" DROP CONSTRAINT "Expense_addedById_fkey";
ALTER TABLE "Expense" DROP CONSTRAINT "Expense_vehicleId_fkey";
ALTER TABLE "FuelRecord" DROP CONSTRAINT "FuelRecord_expenseId_fkey";
ALTER TABLE "FuelRecord" DROP CONSTRAINT "FuelRecord_recordedById_fkey";
ALTER TABLE "FuelRecord" DROP CONSTRAINT "FuelRecord_vehicleId_fkey";
ALTER TABLE "HandoverRecord" DROP CONSTRAINT "HandoverRecord_closedTripId_fkey";
ALTER TABLE "HandoverRecord" DROP CONSTRAINT "HandoverRecord_fromDriverId_fkey";
ALTER TABLE "HandoverRecord" DROP CONSTRAINT "HandoverRecord_openedTripId_fkey";
ALTER TABLE "HandoverRecord" DROP CONSTRAINT "HandoverRecord_toDriverId_fkey";
ALTER TABLE "HandoverRecord" DROP CONSTRAINT "HandoverRecord_vehicleId_fkey";
ALTER TABLE "IdempotencyKey" DROP CONSTRAINT "IdempotencyKey_userId_fkey";
ALTER TABLE "MaintenanceRecord" DROP CONSTRAINT "MaintenanceRecord_createdById_fkey";
ALTER TABLE "MaintenanceRecord" DROP CONSTRAINT "MaintenanceRecord_expenseId_fkey";
ALTER TABLE "MaintenanceRecord" DROP CONSTRAINT "MaintenanceRecord_vehicleId_fkey";
ALTER TABLE "Notification" DROP CONSTRAINT "Notification_userId_fkey";
ALTER TABLE "Session" DROP CONSTRAINT "Session_userId_fkey";
ALTER TABLE "Trip" DROP CONSTRAINT "Trip_closedById_fkey";
ALTER TABLE "Trip" DROP CONSTRAINT "Trip_driverId_fkey";
ALTER TABLE "Trip" DROP CONSTRAINT "Trip_reviewedById_fkey";
ALTER TABLE "Trip" DROP CONSTRAINT "Trip_vehicleId_fkey";
ALTER TABLE "VehicleIssue" DROP CONSTRAINT "VehicleIssue_reportedById_fkey";
ALTER TABLE "VehicleIssue" DROP CONSTRAINT "VehicleIssue_resolvedById_fkey";
ALTER TABLE "VehicleIssue" DROP CONSTRAINT "VehicleIssue_vehicleId_fkey";

-- DropIndex (old indexes that are being replaced or removed)
DROP INDEX "AuditLog_action_idx";
DROP INDEX "AuditLog_createdAt_idx";
DROP INDEX "Expense_category_idx";
DROP INDEX "FuelRecord_odometerKm_idx";
DROP INDEX "FuelRecord_vehicleId_filledAt_idx";
DROP INDEX "HandoverRecord_vehicleId_handoverAt_idx";
DROP INDEX "IdempotencyKey_createdAt_idx";
DROP INDEX "MaintenanceRecord_odometerKm_idx";
DROP INDEX "MaintenanceRecord_vehicleId_serviceDate_idx";
DROP INDEX "Notification_userId_readAt_idx";
DROP INDEX "Trip_startedAt_idx";
DROP INDEX "User_role_isActive_idx";
DROP INDEX "Vehicle_status_idx";
DROP INDEX "VehicleIssue_vehicleId_status_idx";

-- AlterTable: Attachment (UUID -> TEXT for all PK/FK columns)
ALTER TABLE "Attachment" DROP CONSTRAINT "Attachment_pkey",
ALTER COLUMN "id" SET DATA TYPE TEXT,
ALTER COLUMN "uploadedById" SET DATA TYPE TEXT,
ALTER COLUMN "tripId" SET DATA TYPE TEXT,
ALTER COLUMN "expenseId" SET DATA TYPE TEXT,
ALTER COLUMN "maintenanceId" SET DATA TYPE TEXT,
ALTER COLUMN "handoverId" SET DATA TYPE TEXT,
ALTER COLUMN "issueId" SET DATA TYPE TEXT,
ADD CONSTRAINT "Attachment_pkey" PRIMARY KEY ("id");

-- AlterTable: AuditLog
ALTER TABLE "AuditLog" DROP CONSTRAINT "AuditLog_pkey",
ALTER COLUMN "id" SET DATA TYPE TEXT,
ALTER COLUMN "actorId" SET DATA TYPE TEXT,
ADD CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id");

-- AlterTable: Expense (UUID->TEXT, expenseDate TIMESTAMPTZ->DATE)
ALTER TABLE "Expense" DROP CONSTRAINT "Expense_pkey",
ALTER COLUMN "id" SET DATA TYPE TEXT,
ALTER COLUMN "vehicleId" SET DATA TYPE TEXT,
ALTER COLUMN "expenseDate" SET DATA TYPE DATE,
ALTER COLUMN "addedById" SET DATA TYPE TEXT,
ALTER COLUMN "voidedById" SET DATA TYPE TEXT,
ADD CONSTRAINT "Expense_pkey" PRIMARY KEY ("id");

-- AlterTable: FuelRecord (UUID->TEXT, Decimal precision fix, atReserve default removed)
ALTER TABLE "FuelRecord" DROP CONSTRAINT "FuelRecord_pkey",
ALTER COLUMN "id" SET DATA TYPE TEXT,
ALTER COLUMN "vehicleId" SET DATA TYPE TEXT,
ALTER COLUMN "expenseId" SET DATA TYPE TEXT,
ALTER COLUMN "recordedById" SET DATA TYPE TEXT,
ALTER COLUMN "litres" SET DATA TYPE DECIMAL(10,3),
ALTER COLUMN "pricePerLitre" SET DATA TYPE DECIMAL(10,2),
ALTER COLUMN "atReserve" DROP DEFAULT,
ALTER COLUMN "voidedById" SET DATA TYPE TEXT,
ADD CONSTRAINT "FuelRecord_pkey" PRIMARY KEY ("id");

-- AlterTable: HandoverRecord (UUID->TEXT, replace VehicleCondition with HandoverCondition)
ALTER TABLE "HandoverRecord" DROP CONSTRAINT "HandoverRecord_pkey",
ALTER COLUMN "id" SET DATA TYPE TEXT,
ALTER COLUMN "vehicleId" SET DATA TYPE TEXT,
ALTER COLUMN "fromDriverId" SET DATA TYPE TEXT,
ALTER COLUMN "toDriverId" SET DATA TYPE TEXT,
ALTER COLUMN "closedTripId" SET DATA TYPE TEXT,
ALTER COLUMN "openedTripId" SET DATA TYPE TEXT,
DROP COLUMN "condition",
ADD COLUMN     "condition" "HandoverCondition" NOT NULL,
ADD CONSTRAINT "HandoverRecord_pkey" PRIMARY KEY ("id");

-- AlterTable: IdempotencyKey
ALTER TABLE "IdempotencyKey" DROP CONSTRAINT "IdempotencyKey_pkey",
ALTER COLUMN "id" SET DATA TYPE TEXT,
ALTER COLUMN "userId" SET DATA TYPE TEXT,
ADD CONSTRAINT "IdempotencyKey_pkey" PRIMARY KEY ("id");

-- AlterTable: MaintenanceRecord (UUID->TEXT, date fields DATE)
ALTER TABLE "MaintenanceRecord" DROP CONSTRAINT "MaintenanceRecord_pkey",
ALTER COLUMN "id" SET DATA TYPE TEXT,
ALTER COLUMN "vehicleId" SET DATA TYPE TEXT,
ALTER COLUMN "serviceDate" SET DATA TYPE DATE,
ALTER COLUMN "expenseId" SET DATA TYPE TEXT,
ALTER COLUMN "nextServiceDate" SET DATA TYPE DATE,
ALTER COLUMN "createdById" SET DATA TYPE TEXT,
ALTER COLUMN "voidedById" SET DATA TYPE TEXT,
ADD CONSTRAINT "MaintenanceRecord_pkey" PRIMARY KEY ("id");

-- AlterTable: Notification
ALTER TABLE "Notification" DROP CONSTRAINT "Notification_pkey",
ALTER COLUMN "id" SET DATA TYPE TEXT,
ALTER COLUMN "userId" SET DATA TYPE TEXT,
ADD CONSTRAINT "Notification_pkey" PRIMARY KEY ("id");

-- AlterTable: Session (UUID->TEXT, lastUsedAt default dropped)
ALTER TABLE "Session" DROP CONSTRAINT "Session_pkey",
ALTER COLUMN "id" SET DATA TYPE TEXT,
ALTER COLUMN "userId" SET DATA TYPE TEXT,
ALTER COLUMN "lastUsedAt" DROP DEFAULT,
ADD CONSTRAINT "Session_pkey" PRIMARY KEY ("id");

-- AlterTable: Trip (UUID->TEXT, startedAt default dropped)
ALTER TABLE "Trip" DROP CONSTRAINT "Trip_pkey",
ALTER COLUMN "id" SET DATA TYPE TEXT,
ALTER COLUMN "vehicleId" SET DATA TYPE TEXT,
ALTER COLUMN "driverId" SET DATA TYPE TEXT,
ALTER COLUMN "startedAt" DROP DEFAULT,
ALTER COLUMN "closedById" SET DATA TYPE TEXT,
ALTER COLUMN "reviewedById" SET DATA TYPE TEXT,
ALTER COLUMN "voidedById" SET DATA TYPE TEXT,
ADD CONSTRAINT "Trip_pkey" PRIMARY KEY ("id");

-- AlterTable: User (UUID->TEXT, drop updatedAt not in spec)
ALTER TABLE "User" DROP CONSTRAINT "User_pkey",
DROP COLUMN "updatedAt",
ALTER COLUMN "id" SET DATA TYPE TEXT,
ADD CONSTRAINT "User_pkey" PRIMARY KEY ("id");

-- AlterTable: Vehicle (UUID->TEXT, date fields DATE, drop updatedAt)
ALTER TABLE "Vehicle" DROP CONSTRAINT "Vehicle_pkey",
DROP COLUMN "updatedAt",
ALTER COLUMN "id" SET DATA TYPE TEXT,
ALTER COLUMN "insuranceExpiry" SET DATA TYPE DATE,
ALTER COLUMN "pucExpiry" SET DATA TYPE DATE,
ADD CONSTRAINT "Vehicle_pkey" PRIMARY KEY ("id");

-- AlterTable: VehicleIssue
ALTER TABLE "VehicleIssue" DROP CONSTRAINT "VehicleIssue_pkey",
ALTER COLUMN "id" SET DATA TYPE TEXT,
ALTER COLUMN "vehicleId" SET DATA TYPE TEXT,
ALTER COLUMN "reportedById" SET DATA TYPE TEXT,
ALTER COLUMN "resolvedById" SET DATA TYPE TEXT,
ADD CONSTRAINT "VehicleIssue_pkey" PRIMARY KEY ("id");

-- DropEnum
DROP TYPE "VehicleCondition";

-- CreateIndex (spec-compliant indexes)
CREATE INDEX "Attachment_uploadedById_idx" ON "Attachment"("uploadedById");
CREATE INDEX "Expense_vehicleId_idx" ON "Expense"("vehicleId");
CREATE INDEX "Expense_voidedById_idx" ON "Expense"("voidedById");
CREATE INDEX "FuelRecord_vehicleId_idx" ON "FuelRecord"("vehicleId");
CREATE INDEX "FuelRecord_recordedById_idx" ON "FuelRecord"("recordedById");
CREATE INDEX "FuelRecord_voidedById_idx" ON "FuelRecord"("voidedById");
CREATE INDEX "HandoverRecord_vehicleId_idx" ON "HandoverRecord"("vehicleId");
CREATE INDEX "HandoverRecord_fromDriverId_idx" ON "HandoverRecord"("fromDriverId");
CREATE INDEX "HandoverRecord_closedTripId_idx" ON "HandoverRecord"("closedTripId");
CREATE INDEX "HandoverRecord_openedTripId_idx" ON "HandoverRecord"("openedTripId");
CREATE INDEX "IdempotencyKey_userId_idx" ON "IdempotencyKey"("userId");
CREATE UNIQUE INDEX "MaintenanceRecord_expenseId_key" ON "MaintenanceRecord"("expenseId");
CREATE INDEX "MaintenanceRecord_vehicleId_idx" ON "MaintenanceRecord"("vehicleId");
CREATE INDEX "MaintenanceRecord_voidedById_idx" ON "MaintenanceRecord"("voidedById");
CREATE INDEX "Notification_userId_idx" ON "Notification"("userId");
CREATE INDEX "Trip_vehicleId_idx" ON "Trip"("vehicleId");
CREATE INDEX "Trip_driverId_idx" ON "Trip"("driverId");
CREATE INDEX "Trip_closedById_idx" ON "Trip"("closedById");
CREATE INDEX "Trip_reviewedById_idx" ON "Trip"("reviewedById");
CREATE INDEX "Trip_voidedById_idx" ON "Trip"("voidedById");
CREATE INDEX "VehicleIssue_vehicleId_idx" ON "VehicleIssue"("vehicleId");
CREATE INDEX "VehicleIssue_resolvedById_idx" ON "VehicleIssue"("resolvedById");

-- AddForeignKey (re-add with TEXT column types)
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_addedById_fkey" FOREIGN KEY ("addedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FuelRecord" ADD CONSTRAINT "FuelRecord_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FuelRecord" ADD CONSTRAINT "FuelRecord_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FuelRecord" ADD CONSTRAINT "FuelRecord_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FuelRecord" ADD CONSTRAINT "FuelRecord_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MaintenanceRecord" ADD CONSTRAINT "MaintenanceRecord_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MaintenanceRecord" ADD CONSTRAINT "MaintenanceRecord_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MaintenanceRecord" ADD CONSTRAINT "MaintenanceRecord_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MaintenanceRecord" ADD CONSTRAINT "MaintenanceRecord_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "HandoverRecord" ADD CONSTRAINT "HandoverRecord_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "HandoverRecord" ADD CONSTRAINT "HandoverRecord_fromDriverId_fkey" FOREIGN KEY ("fromDriverId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "HandoverRecord" ADD CONSTRAINT "HandoverRecord_toDriverId_fkey" FOREIGN KEY ("toDriverId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "HandoverRecord" ADD CONSTRAINT "HandoverRecord_closedTripId_fkey" FOREIGN KEY ("closedTripId") REFERENCES "Trip"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "HandoverRecord" ADD CONSTRAINT "HandoverRecord_openedTripId_fkey" FOREIGN KEY ("openedTripId") REFERENCES "Trip"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "VehicleIssue" ADD CONSTRAINT "VehicleIssue_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VehicleIssue" ADD CONSTRAINT "VehicleIssue_reportedById_fkey" FOREIGN KEY ("reportedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VehicleIssue" ADD CONSTRAINT "VehicleIssue_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_maintenanceId_fkey" FOREIGN KEY ("maintenanceId") REFERENCES "MaintenanceRecord"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_handoverId_fkey" FOREIGN KEY ("handoverId") REFERENCES "HandoverRecord"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "VehicleIssue"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "IdempotencyKey" ADD CONSTRAINT "IdempotencyKey_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- =============================================================================
-- Hand-written SQL invariants from ARCHITECTURE.md section 4
-- TR-2: exactly one ACTIVE trip per vehicle, one ACTIVE trip per driver
-- =============================================================================

-- TR-2: one active trip per vehicle
CREATE UNIQUE INDEX trips_one_active_per_vehicle ON "Trip" ("vehicleId") WHERE status = 'ACTIVE';

-- TR-2: one active trip per driver
CREATE UNIQUE INDEX trips_one_active_per_driver  ON "Trip" ("driverId")  WHERE status = 'ACTIVE';

-- km ordering: endKm must be >= startKm when set
ALTER TABLE "Trip" ADD CONSTRAINT trips_km_order CHECK ("endKm" IS NULL OR "endKm" >= "startKm");

-- active trip must have no endKm
ALTER TABLE "Trip" ADD CONSTRAINT trips_active_no_end CHECK (status <> 'ACTIVE' OR "endKm" IS NULL);

-- vehicle odometer sanity
ALTER TABLE "Vehicle" ADD CONSTRAINT vehicle_odometer_ok CHECK ("currentOdometer" >= "initialOdometer");

-- Attachment must belong to exactly one parent (tripId, expenseId, maintenanceId, handoverId, or issueId)
ALTER TABLE "Attachment" ADD CONSTRAINT attachment_one_parent CHECK (
  (("tripId" IS NOT NULL)::int
   + ("expenseId" IS NOT NULL)::int
   + ("maintenanceId" IS NOT NULL)::int
   + ("handoverId" IS NOT NULL)::int
   + ("issueId" IS NOT NULL)::int) = 1
);

-- AuditLog is append-only: reject UPDATE and DELETE at the database level
CREATE OR REPLACE FUNCTION audit_log_no_mutate()
  RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'AuditLog is append-only';
END;
$$;

CREATE TRIGGER audit_log_no_update
  BEFORE UPDATE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION audit_log_no_mutate();

CREATE TRIGGER audit_log_no_delete
  BEFORE DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION audit_log_no_mutate();
