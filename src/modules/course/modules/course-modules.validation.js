import { z } from "zod";
import AppError from "../../../utils/AppError.js";

const configuration = z.strictObject({
  modules: z.array(z.strictObject({
    moduleId: z.string().uuid(),
    isEnabled: z.boolean(),
    displayOrder: z.number().int().min(1).max(2147483647),
  })).max(1000),
});

export function parseModuleConfiguration(body) {
  const result = configuration.safeParse(body);
  if (!result.success) throw new AppError("Invalid module configuration.", 400);
  const entries = result.data.modules;
  if (new Set(entries.map(entry => entry.moduleId.toLowerCase())).size !== entries.length) {
    throw new AppError("Duplicate module IDs are not allowed.", 400);
  }
  // The complete configuration must have contiguous, unique positions.
  const orders = entries.map(entry => entry.displayOrder).sort((a, b) => a - b);
  if (orders.some((order, index) => order !== index + 1)) {
    throw new AppError("Module display orders must be unique and sequential starting from 1.", 400);
  }
  return entries.map(entry => ({ ...entry, moduleId: entry.moduleId.toLowerCase() }));
}
