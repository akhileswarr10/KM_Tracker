import { createCreateFuelHandler, createListFuelHandler } from "@/lib/api/fuel-handlers";

export const GET = createListFuelHandler();
export const POST = createCreateFuelHandler();
