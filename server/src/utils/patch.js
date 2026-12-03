import { z } from "zod";

// Builds a schema for PATCH bodies: every field optional and NO defaults applied.
// (Zod 4 applies defaults inside .partial()/.optional(), which would silently reset
// fields the client did not send, e.g. adults → 1 or a menu item back to available.)
function stripDefaults(schema) {
  let s = schema;
  for (;;) {
    if (s instanceof z.ZodDefault || s instanceof z.ZodPrefault) s = s.unwrap();
    else if (s instanceof z.ZodOptional) s = s.unwrap();
    else break;
  }
  if (s instanceof z.ZodObject) s = patchSchema(s.shape);
  return s.optional();
}

export function patchSchema(shape) {
  return z.object(Object.fromEntries(Object.entries(shape).map(([k, v]) => [k, stripDefaults(v)])));
}
