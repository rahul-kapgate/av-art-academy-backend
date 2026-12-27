import { z } from "zod";
import { practiceResultFields, validDateRange } from "../../mock-test/results/mock-results.validation.js";
export const pyqResultQuery=z.strictObject({
  ...practiceResultFields,
  paperId:z.string().uuid().optional(),
  year:z.coerce.number().int().min(1900).max(2200).optional(),
  examDay:z.union([z.literal("none"),z.coerce.number().int().min(1).max(31)]).optional(),
}).refine(validDateRange,"Start date must be on or before end date.");
