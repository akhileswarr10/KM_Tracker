import { randomUUID } from "node:crypto";
import type {
  ClosureType,
  EndKmSource,
  MileageMethod,
  PrismaClient,
  ReviewReason,
  ReviewStatus,
  Role,
  Trip,
  TripStatus,
  User,
  Vehicle,
  VehicleStatus,
} from "../src/index";

export interface CreateUserOverrides {
  loginId?: string;
  name?: string;
  role?: Role;
  passwordHash?: string;
  isActive?: boolean;
  mustChangePassword?: boolean;
  phone?: string | null;
}

export interface CreateVehicleOverrides {
  registrationNo?: string;
  name?: string;
  brand?: string;
  model?: string;
  type?: string;
  fuelType?: string;
  initialOdometer?: number;
  currentOdometer?: number;
  insuranceExpiry?: Date | null;
  pucExpiry?: Date | null;
  status?: VehicleStatus;
  mileageMethod?: MileageMethod;
  requireOdometerPhoto?: boolean;
}

export interface CreateTripOverrides {
  vehicleId?: string;
  driverId?: string;
  startKm?: number;
  endKm?: number | null;
  distanceKm?: number | null;
  startedAt?: Date;
  endedAt?: Date | null;
  status?: TripStatus;
  closureType?: ClosureType | null;
  closedById?: string | null;
  closureReason?: string | null;
  endKmSource?: EndKmSource | null;
  isVerified?: boolean;
  endKmUpperBound?: number | null;
  reviewStatus?: ReviewStatus;
  reviewReason?: ReviewReason | null;
  reviewNote?: string | null;
  reviewedById?: string | null;
  reviewedAt?: Date | null;
  destination?: string | null;
}

export async function createUser(
  prisma: PrismaClient,
  overrides: CreateUserOverrides = {},
): Promise<User> {
  const uid = randomUUID().slice(0, 8);
  return prisma.user.create({
    data: {
      loginId: overrides.loginId ?? `user-${uid}`,
      name: overrides.name ?? `Test User ${uid}`,
      role: overrides.role ?? "DRIVER",
      passwordHash: overrides.passwordHash ?? "argon2id-test-hash",
      isActive: overrides.isActive ?? true,
      mustChangePassword: overrides.mustChangePassword ?? false,
      phone: overrides.phone === undefined ? null : overrides.phone,
    },
  });
}

export async function createVehicle(
  prisma: PrismaClient,
  overrides: CreateVehicleOverrides = {},
): Promise<Vehicle> {
  const uid = randomUUID().slice(0, 6).toUpperCase();
  const initialOdometer = overrides.initialOdometer ?? 10000;
  const currentOdometer = overrides.currentOdometer ?? initialOdometer;
  return prisma.vehicle.create({
    data: {
      registrationNo: overrides.registrationNo ?? `KL-01-TS-${uid}`,
      name: overrides.name ?? `Test Vehicle ${uid}`,
      brand: overrides.brand ?? "Tata",
      model: overrides.model ?? "Ace",
      type: overrides.type ?? "LCV",
      fuelType: overrides.fuelType ?? "DIESEL",
      initialOdometer,
      currentOdometer,
      insuranceExpiry: overrides.insuranceExpiry === undefined ? null : overrides.insuranceExpiry,
      pucExpiry: overrides.pucExpiry === undefined ? null : overrides.pucExpiry,
      status: overrides.status ?? "ACTIVE",
      mileageMethod: overrides.mileageMethod ?? "AUTO",
      requireOdometerPhoto: overrides.requireOdometerPhoto ?? false,
    },
  });
}

export async function createTrip(
  prisma: PrismaClient,
  overrides: CreateTripOverrides = {},
): Promise<Trip> {
  const uid = randomUUID().slice(0, 6).toUpperCase();

  return prisma.trip.create({
    data: {
      ...(overrides.vehicleId !== undefined
        ? { vehicle: { connect: { id: overrides.vehicleId } } }
        : {
            vehicle: {
              create: {
                registrationNo: `KL-01-TS-${uid}`,
                name: `Test Vehicle ${uid}`,
                brand: "Tata",
                model: "Ace",
                type: "LCV",
                fuelType: "DIESEL",
                initialOdometer: 10000,
                currentOdometer: 10000,
                status: "ACTIVE" as const,
                mileageMethod: "AUTO" as const,
                requireOdometerPhoto: false,
              },
            },
          }),
      ...(overrides.driverId !== undefined
        ? { driver: { connect: { id: overrides.driverId } } }
        : {
            driver: {
              create: {
                loginId: `user-${uid.toLowerCase()}`,
                name: `Test User ${uid}`,
                role: "DRIVER" as const,
                passwordHash: "argon2id-test-hash",
                isActive: true,
                mustChangePassword: false,
              },
            },
          }),
      startKm: overrides.startKm ?? 10000,
      endKm: overrides.endKm === undefined ? null : overrides.endKm,
      distanceKm: overrides.distanceKm === undefined ? null : overrides.distanceKm,
      startedAt: overrides.startedAt ?? new Date(),
      endedAt: overrides.endedAt === undefined ? null : overrides.endedAt,
      status: overrides.status ?? "ACTIVE",
      closureType: overrides.closureType === undefined ? null : overrides.closureType,
      ...(overrides.closedById ? { closedBy: { connect: { id: overrides.closedById } } } : {}),
      closureReason: overrides.closureReason === undefined ? null : overrides.closureReason,
      endKmSource: overrides.endKmSource === undefined ? null : overrides.endKmSource,
      isVerified: overrides.isVerified ?? false,
      endKmUpperBound: overrides.endKmUpperBound === undefined ? null : overrides.endKmUpperBound,
      reviewStatus: overrides.reviewStatus ?? "NONE",
      reviewReason: overrides.reviewReason === undefined ? null : overrides.reviewReason,
      reviewNote: overrides.reviewNote === undefined ? null : overrides.reviewNote,
      ...(overrides.reviewedById
        ? { reviewedBy: { connect: { id: overrides.reviewedById } } }
        : {}),
      reviewedAt: overrides.reviewedAt === undefined ? null : overrides.reviewedAt,
      destination: overrides.destination === undefined ? null : overrides.destination,
    },
  });
}
