import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@vkm/db";
import type { ServiceContext } from "../auth";
import { escapeCsvCell, formatTripCsvRow, streamTripsCsv } from "./trips-csv";

const ADMIN_CTX: ServiceContext = {
  user: {
    id: "admin-1",
    role: "ADMIN",
    name: "Admin",
    loginId: "admin",
    isActive: true,
    mustChangePassword: false,
  },
  sessionId: "sess-1",
  requestId: "req-1",
};

describe("trips CSV export (CSV injection & 50k streaming)", () => {
  it("escapes formula injection prefixes (=, +, -, @) and quotes commas/newlines", () => {
    expect(escapeCsvCell("=CMD|'/C calc'!A0")).toBe("'=CMD|'/C calc'!A0");
    expect(escapeCsvCell("+SUM(A1:A2)")).toBe("'+SUM(A1:A2)");
    expect(escapeCsvCell("-1+1")).toBe("'-1+1");
    expect(escapeCsvCell("@SUM(1,2)")).toBe("\"'@SUM(1,2)\"");
    expect(escapeCsvCell('Kochi, "Port"')).toBe('"Kochi, ""Port"""');

    const line = formatTripCsvRow(
      {
        id: "t-1",
        startKm: 1000,
        endKm: 1050,
        distanceKm: 50,
        startedAt: new Date("2026-02-10T08:00:00.000Z"),
        endedAt: new Date("2026-02-10T09:00:00.000Z"),
        status: "CLOSED",
        closureType: "DRIVER_LIVE",
        endKmSource: "DRIVER_LIVE",
        isVerified: true,
        reviewStatus: "NONE",
        destination: "=HYPERLINK(\"http://evil\",\"click\")",
        vehicle: { registrationNo: "KL-01-AA-0001", name: "Ace" },
        driver: { name: "+Admin" },
      },
      "Asia/Kolkata",
    );

    expect(line).toContain("'+Admin");
    expect(line).toContain("'=HYPERLINK(");
  });

  it("streams 50,000 rows in batches without exceeding a 50 MB heap growth ceiling", async () => {
    const totalRows = 50_000;
    const batchSize = 1000;
    let emitted = 0;

    const fakePrisma = {
      trip: {
        findMany: async ({ take }: { take: number }) => {
          const count = Math.min(take, totalRows - emitted);
          if (count <= 0) return [];
          const batch = Array.from({ length: count }, (_, idx) => {
            const n = emitted + idx;
            return {
              id: `trip-${n}`,
              startKm: 1000 + n,
              endKm: 1010 + n,
              distanceKm: 10,
              startedAt: new Date("2026-02-10T08:00:00.000Z"),
              endedAt: new Date("2026-02-10T08:30:00.000Z"),
              status: "CLOSED",
              closureType: "DRIVER_LIVE",
              endKmSource: "DRIVER_LIVE",
              isVerified: true,
              reviewStatus: "NONE",
              destination: "Depot",
              vehicle: { registrationNo: "KL-01-AA-0001", name: "Ace" },
              driver: { name: "Driver" },
            };
          });
          emitted += count;
          return batch;
        },
      },
    } as unknown as PrismaClient;

    const heapBefore = process.memoryUsage().heapUsed;
    let peakHeap = heapBefore;
    let lineCount = 0;
    let byteLength = 0;

    for await (const chunk of streamTripsCsv(fakePrisma, ADMIN_CTX, {}, batchSize)) {
      byteLength += chunk.length;
      lineCount += chunk.split("\r\n").length - 1;
      const currentHeap = process.memoryUsage().heapUsed;
      if (currentHeap > peakHeap) {
        peakHeap = currentHeap;
      }
    }

    const heapGrowthMb = (peakHeap - heapBefore) / (1024 * 1024);
    console.info(
      `[6.3-benchmark] Streamed ${lineCount} CSV lines (${(byteLength / (1024 * 1024)).toFixed(2)} MB), peak heap delta: ${heapGrowthMb.toFixed(2)} MB`,
    );

    expect(lineCount).toBe(50_001); // 1 header + 50,000 rows
    expect(heapGrowthMb).toBeLessThan(50);
  });
});
