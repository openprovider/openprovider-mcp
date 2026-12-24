import { z } from 'zod';

/**
 * The JSON Schema a client receives for a tool. It describes what to send, so a
 * field with a default is optional and transforms are left out. The overrides keep
 * what clients have always received where Zod's own conversion says more or less.
 */
export function toToolJsonSchema(schema: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(schema, {
    target: 'draft-7',
    io: 'input',
    override: ({ zodSchema, jsonSchema }) => {
      const def = zodSchema._zod.def;
      if (def.type === 'object') {
        jsonSchema.additionalProperties = !(
          !def.catchall || def.catchall._zod.def.type === 'never'
        );
        // A field is required when leaving it out fails. That also covers preprocess and unknown.
        const required = Object.entries(def.shape)
          .filter(([, field]) => !z.safeParse(field, undefined).success)
          .map(([key]) => key);
        if (required.length > 0) jsonSchema.required = required;
        else delete jsonSchema.required;
      }
      // Zod leaves out the default of a field it converts on the way in.
      if (def.type === 'default') jsonSchema.default = def.defaultValue;
      if (def.type === 'record') delete jsonSchema.propertyNames;
      // The format says it. The pattern is Zod's own regular expression.
      if (jsonSchema.format === 'email' || jsonSchema.format === 'uuid') delete jsonSchema.pattern;
      // Every .int() is limited to safe integers, which is not a rule of any tool.
      if (jsonSchema.minimum === Number.MIN_SAFE_INTEGER) delete jsonSchema.minimum;
      if (jsonSchema.maximum === Number.MAX_SAFE_INTEGER) delete jsonSchema.maximum;
    },
  });
}
