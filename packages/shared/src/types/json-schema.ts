import { z } from 'zod';
import type { JsonObject, JsonValue } from './json.js';

/** Zod schema for JsonValue (finite numbers only, like isJsonValue). */
export const JsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number().finite(),
    z.boolean(),
    z.null(),
    z.array(JsonValueSchema),
    z.record(z.string(), JsonValueSchema),
  ])
);

/** Zod schema for JsonObject (a JSON object, never a primitive or an array). */
export const JsonObjectSchema: z.ZodType<JsonObject> = z.record(z.string(), JsonValueSchema);
