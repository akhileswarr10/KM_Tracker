export function mapTripApiError(
  code: string | undefined,
  fallbackMessage: string | undefined,
  details?: { minAllowedKm?: number; reason?: string },
): string {
  switch (code) {
    case "VEHICLE_BUSY":
      return "This vehicle already has an active trip. Pick another vehicle or wait until it is closed.";
    case "VEHICLE_INACTIVE":
      return "This vehicle is inactive and cannot be used for trips. Pick an active vehicle.";
    case "DRIVER_HAS_ACTIVE_TRIP":
      return "You already have an active trip open. Close your current trip before starting another.";
    case "ODOMETER_TOO_LOW":
      return details?.minAllowedKm !== undefined
        ? `That reading is lower than the last one for this vehicle (${details.minAllowedKm.toLocaleString("en-IN")} km). Check the odometer and try again.`
        : "That reading is lower than the last recorded reading. Check the odometer and try again.";
    case "ODOMETER_OUT_OF_RANGE":
      return "That reading is outside the allowed odometer range. Check the odometer and try again.";
    case "TRIP_NOT_ACTIVE":
      return "This trip is already closed. Refresh the screen to see the latest status.";
    case "IDEMPOTENCY_CONFLICT":
      return "A different request was sent with the same submission key. Refresh and try again.";
    case "VALIDATION_FAILED":
      if (details?.reason === "STALE_TRIP_USE_LATE_CLOSE") {
        return "This trip has been open past 16 hours. Contact your admin or use late closure when available.";
      }
      return fallbackMessage || "Check the entered reading and try again.";
    default:
      return fallbackMessage || "Unable to complete the request. Check your connection and try again.";
  }
}
