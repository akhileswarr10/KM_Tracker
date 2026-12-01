import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  createPrismaClient,
  type MileageMethod,
  type PrismaClient,
  type Role,
  type VehicleStatus,
} from "./index";

const OLD_PLACEHOLDER_HASH =
  "$argon2id$v=19$m=65536,t=3,p=4$c2VlZHNhbHRkZXZvbmx5$fictional-dev-seed-hash-replace-in-1-3";
const DEV_ADMIN_PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$l5112bCET8Mk0Np6EiXKNA$8paiuL7mJXy6hTfPH8yox0A7aLsM54VNeYxXAaGGOmM"; // admin1234
const DEV_DRIVER_PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$HtsVCHFfDx/DpfNe+FP/KQ$w/dGoJ7Z6cemTYChTsYI7wZjBs4Lab+s6vITk8zQMRs"; // driver1234

function resolveDatabaseUrl(): string {
  const envUrl = process.env["DATABASE_URL"];
  if (envUrl) {
    return envUrl;
  }
  const envCandidates = [
    resolve(process.cwd(), ".env"),
    resolve(__dirname, "../.env"),
    resolve(__dirname, "../../../.env"),
  ];
  for (const envPath of envCandidates) {
    try {
      const raw = readFileSync(envPath, "utf8");
      const match = /^DATABASE_URL\s*=\s*"?([^"\r\n]+)"?/m.exec(raw);
      if (match?.[1]) {
        return match[1];
      }
    } catch {
      // try next candidate
    }
  }
  throw new Error("DATABASE_URL is not set");
}

function addDaysUtc(base: Date, days: number): Date {
  const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

export function assertSeedAllowed(nodeEnv: string | undefined = process.env["NODE_ENV"]): void {
  if (nodeEnv === "production") {
    throw new Error("Refusing to run db:seed when NODE_ENV is production.");
  }
}

interface SeedUser {
  loginId: string;
  name: string;
  role: Role;
  phone: string;
  mustChangePassword: boolean;
}

interface SeedVehicle {
  registrationNo: string;
  name: string;
  brand: string;
  model: string;
  type: string;
  fuelType: string;
  initialOdometer: number;
  currentOdometer: number;
  insuranceOffsetDays: number;
  pucOffsetDays: number;
  status: VehicleStatus;
  mileageMethod: MileageMethod;
  requireOdometerPhoto: boolean;
}

const SEED_USERS: readonly SeedUser[] = [
  {
    loginId: "admin",
    name: "Rajesh Nair",
    role: "ADMIN",
    phone: "+91-98470-00001",
    mustChangePassword: false,
  },
  {
    loginId: "driver1",
    name: "Suresh Babu",
    role: "DRIVER",
    phone: "+91-98470-00002",
    mustChangePassword: true,
  },
  {
    loginId: "driver2",
    name: "Manoj Kumar",
    role: "DRIVER",
    phone: "+91-98470-00003",
    mustChangePassword: true,
  },
  {
    loginId: "driver3",
    name: "Anil Thomas",
    role: "DRIVER",
    phone: "+91-98470-00004",
    mustChangePassword: true,
  },
  {
    loginId: "driver4",
    name: "Vinod Menon",
    role: "DRIVER",
    phone: "+91-98470-00005",
    mustChangePassword: true,
  },
];

// Six fictional vehicles with Kerala-style registration numbers, varied types/fuels,
// and some insurance/PUC dates inside the EXPIRY_ALERT_DAYS window (30, 7, 0 days).
const SEED_VEHICLES: readonly SeedVehicle[] = [
  {
    registrationNo: "KL-01-AB-1042",
    name: "Trivandrum Cargo 1",
    brand: "Tata",
    model: "Ace Gold",
    type: "LCV",
    fuelType: "DIESEL",
    initialOdometer: 12000,
    currentOdometer: 14850,
    insuranceOffsetDays: 5, // inside 7-day alert window
    pucOffsetDays: 45,
    status: "ACTIVE",
    mileageMethod: "FULL_TO_FULL",
    requireOdometerPhoto: true,
  },
  {
    registrationNo: "KL-07-CD-2891",
    name: "Kochi Van 2",
    brand: "Maruti Suzuki",
    model: "Eeco Cargo",
    type: "VAN",
    fuelType: "CNG",
    initialOdometer: 8500,
    currentOdometer: 11240,
    insuranceOffsetDays: 120,
    pucOffsetDays: 20, // inside 30-day alert window
    status: "ACTIVE",
    mileageMethod: "AUTO",
    requireOdometerPhoto: false,
  },
  {
    registrationNo: "KL-11-EF-3310",
    name: "Kozhikode Pickup 3",
    brand: "Mahindra",
    model: "Bolero Pik-Up",
    type: "PICKUP",
    fuelType: "DIESEL",
    initialOdometer: 45000,
    currentOdometer: 52310,
    insuranceOffsetDays: -2, // expired (inside 0-day alert window)
    pucOffsetDays: 60,
    status: "ACTIVE",
    mileageMethod: "RESERVE_TO_RESERVE",
    requireOdometerPhoto: true,
  },
  {
    registrationNo: "KL-08-GH-4407",
    name: "Thrissur Sedan 4",
    brand: "Toyota",
    model: "Etios",
    type: "SEDAN",
    fuelType: "PETROL",
    initialOdometer: 31000,
    currentOdometer: 34920,
    insuranceOffsetDays: 180,
    pucOffsetDays: 3, // inside 7-day alert window
    status: "ACTIVE",
    mileageMethod: "FULL_TO_FULL",
    requireOdometerPhoto: false,
  },
  {
    registrationNo: "KL-14-JK-5523",
    name: "Kasaragod SUV 5",
    brand: "Force",
    model: "Trax Cruiser",
    type: "SUV",
    fuelType: "DIESEL",
    initialOdometer: 62000,
    currentOdometer: 68400,
    insuranceOffsetDays: 25, // inside 30-day alert window
    pucOffsetDays: 90,
    status: "ACTIVE",
    mileageMethod: "AUTO",
    requireOdometerPhoto: false,
  },
  {
    registrationNo: "KL-05-LM-6689",
    name: "Kottayam EV 6",
    brand: "Tata",
    model: "Ace EV",
    type: "LCV",
    fuelType: "ELECTRIC",
    initialOdometer: 1500,
    currentOdometer: 2780,
    insuranceOffsetDays: 200,
    pucOffsetDays: 365,
    status: "ACTIVE",
    mileageMethod: "AUTO",
    requireOdometerPhoto: false,
  },
];

export async function seedDatabase(
  prismaClient?: PrismaClient,
  nodeEnv: string | undefined = process.env["NODE_ENV"],
): Promise<{ usersSeeded: number; vehiclesSeeded: number }> {
  assertSeedAllowed(nodeEnv);

  const ownsClient = prismaClient === undefined;
  const prisma = prismaClient ?? createPrismaClient(resolveDatabaseUrl());
  const now = new Date();

  try {
    for (const user of SEED_USERS) {
      const devHash =
        user.role === "ADMIN" ? DEV_ADMIN_PASSWORD_HASH : DEV_DRIVER_PASSWORD_HASH;
      const existing = await prisma.user.findUnique({
        where: { loginId: user.loginId },
        select: { passwordHash: true },
      });
      await prisma.user.upsert({
        where: { loginId: user.loginId },
        update: {
          name: user.name,
          role: user.role,
          phone: user.phone,
          isActive: true,
          ...(existing?.passwordHash === OLD_PLACEHOLDER_HASH
            ? { passwordHash: devHash }
            : {}),
        },
        create: {
          loginId: user.loginId,
          name: user.name,
          role: user.role,
          passwordHash: devHash,
          isActive: true,
          mustChangePassword: user.mustChangePassword,
          phone: user.phone,
        },
      });
    }

    for (const vehicle of SEED_VEHICLES) {
      await prisma.vehicle.upsert({
        where: { registrationNo: vehicle.registrationNo },
        update: {
          name: vehicle.name,
          brand: vehicle.brand,
          model: vehicle.model,
          type: vehicle.type,
          fuelType: vehicle.fuelType,
          insuranceExpiry: addDaysUtc(now, vehicle.insuranceOffsetDays),
          pucExpiry: addDaysUtc(now, vehicle.pucOffsetDays),
          status: vehicle.status,
          mileageMethod: vehicle.mileageMethod,
          requireOdometerPhoto: vehicle.requireOdometerPhoto,
        },
        create: {
          registrationNo: vehicle.registrationNo,
          name: vehicle.name,
          brand: vehicle.brand,
          model: vehicle.model,
          type: vehicle.type,
          fuelType: vehicle.fuelType,
          initialOdometer: vehicle.initialOdometer,
          currentOdometer: vehicle.currentOdometer,
          insuranceExpiry: addDaysUtc(now, vehicle.insuranceOffsetDays),
          pucExpiry: addDaysUtc(now, vehicle.pucOffsetDays),
          status: vehicle.status,
          mileageMethod: vehicle.mileageMethod,
          requireOdometerPhoto: vehicle.requireOdometerPhoto,
        },
      });
    }

    return {
      usersSeeded: SEED_USERS.length,
      vehiclesSeeded: SEED_VEHICLES.length,
    };
  } finally {
    if (ownsClient) {
      await prisma.$disconnect();
    }
  }
}

const isDirectExecution =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  seedDatabase()
    .then((result) => {
      process.stdout.write(
        `Seeded ${result.usersSeeded} users and ${result.vehiclesSeeded} vehicles.\n`,
      );
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      process.stderr.write(`Seed failed: ${message}\n`);
      process.exitCode = 1;
    });
}
