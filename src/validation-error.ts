import { z } from 'zod';
import { UnknownKeysError } from './unknown-keys.js';

/**
 * Turn a validation failure into a concise, agent-friendly message — field
 * path + reason — instead of dumping the raw Zod error object, which leaked
 * internal validation metadata (`expected`/`received`/`code`) in API responses
 * (pentest MEDIUM-04). Field names are already public via /docs/tools, so
 * surfacing "role: Required" lets an LLM client self-correct without exposing
 * anything new; the full ZodError is still logged server-side by the caller.
 */
export function formatValidationError(err: unknown): string {
  if (err instanceof UnknownKeysError) return `Invalid arguments — ${err.message}`;
  if (err instanceof z.ZodError) {
    const MAX = 10;
    const parts = err.issues.slice(0, MAX).map((i) => {
      const path = i.path.length ? i.path.join('.') : '(root)';
      return `${path}: ${i.message}`;
    });
    const more = err.issues.length > MAX ? ` (+${err.issues.length - MAX} more)` : '';
    return `Invalid arguments — ${parts.join('; ')}${more}`;
  }
  return 'Invalid arguments';
}
