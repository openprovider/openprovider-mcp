import { z, type ZodTypeAny } from 'zod';

/**
 * Zod's default object behaviour is to drop keys the schema does not declare.
 * For a tool boundary that is the wrong default: a model that passes a field
 * we have not modelled gets a successful call that did not do what it asked
 * (update_domain lost owner_handle this way for every gTLD owner change until
 * v0.10.33). This finds such keys before parsing so the call fails with a
 * message naming them and the fields the tool does accept.
 *
 * Nested objects and arrays are checked too, so records.replace on
 * update_dns_zone is refused instead of dropped. Records and schemas that accept
 * extra keys are left alone. Wrappers (`.transform`, `.optional`, `.default`)
 * are unwrapped to reach the schema underneath.
 */
export interface UnknownKeysReport {
  unknown: string[];
  allowed: string[];
}

export class UnknownKeysError extends Error {
  constructor(public readonly report: UnknownKeysReport) {
    super(
      `unknown field(s): ${report.unknown.join(', ')}. This tool accepts: ${report.allowed.join(', ')}`,
    );
    this.name = 'UnknownKeysError';
  }
}

function unwrap(schema: ZodTypeAny): ZodTypeAny {
  let s = schema;
  for (;;) {
    // A transform is a pipe out of the schema, a preprocess is a pipe into it.
    if (s instanceof z.ZodPipe) {
      s = (s.in instanceof z.ZodTransform ? s.out : s.in) as ZodTypeAny;
    } else if (
      s instanceof z.ZodOptional ||
      s instanceof z.ZodNullable ||
      s instanceof z.ZodDefault
    ) {
      s = s.unwrap() as ZodTypeAny;
    } else return s;
  }
}

const DEFAULT_MAX_ITEMS = 5000;

/** The only place that reads the limit of a list from Zod's internals. */
function maxItems(list: z.ZodArray<ZodTypeAny>): number {
  const limits = (list._zod.def.checks ?? []).flatMap(({ _zod: { def } }) => {
    if (def.check === 'max_length') return [(def as z.core.$ZodCheckMaxLengthDef).maximum];
    if (def.check === 'length_equals') return [(def as z.core.$ZodCheckLengthEqualsDef).length];
    return [];
  });
  return limits.length ? Math.min(...limits) : DEFAULT_MAX_ITEMS;
}

/**
 * Reports the outermost object that holds undeclared keys, or null when there is none.
 * Throws a ZodError for a list that is too long, because Zod would check every item
 * and report each one.
 */
export function findUnknownKeys(
  schema: ZodTypeAny,
  args: unknown,
  path = '',
): UnknownKeysReport | null {
  const s = unwrap(schema);
  if (s instanceof z.ZodArray) {
    if (!Array.isArray(args)) return null;
    const maximum = maxItems(s as z.ZodArray<ZodTypeAny>);
    if (args.length > maximum) {
      throw new z.ZodError([
        {
          code: 'too_big',
          origin: 'array',
          maximum,
          inclusive: true,
          path: path.split('.').slice(0, -1),
          message: `at most ${maximum} items`,
        },
      ]);
    }
    for (const [i, item] of args.entries()) {
      const report = findUnknownKeys(s.element as ZodTypeAny, item, `${path}${i}.`);
      if (report) return report;
    }
    return null;
  }
  if (!(s instanceof z.ZodObject)) return null;
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return null;
  const shape = s.shape as Record<string, ZodTypeAny>;
  // No catchall means undeclared keys are dropped.
  if (s.def.catchall === undefined) {
    const unknown = Object.keys(args).filter((k) => !Object.hasOwn(shape, k));
    if (unknown.length > 0) {
      return {
        unknown: unknown.sort().map((k) => path + k),
        allowed: Object.keys(shape).map((k) => path + k),
      };
    }
  }
  for (const [key, value] of Object.entries(args)) {
    const child = Object.hasOwn(shape, key) ? shape[key] : undefined;
    const report = child && findUnknownKeys(child, value, `${path}${key}.`);
    if (report) return report;
  }
  return null;
}

/** Throws UnknownKeysError when `args` carries keys the schema would silently drop. */
export function assertNoUnknownKeys(schema: ZodTypeAny, args: unknown): void {
  const report = findUnknownKeys(schema, args);
  if (report) throw new UnknownKeysError(report);
}
