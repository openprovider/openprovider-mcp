import { z } from 'zod';
import { UnknownKeysError } from './unknown-keys.js';

function typeName(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (Number.isNaN(value)) return 'nan';
  return typeof value;
}

/**
 * The wording clients already get, which Zod 4 changed. Pass it to `parse` wherever
 * the message reaches a user. A message set on a schema still comes first.
 */
export const validationMessages: z.core.$ZodErrorMap = (issue) => {
  switch (issue.code) {
    case 'invalid_type': {
      if (issue.input === undefined) return 'Required';
      if (issue.input === Infinity || issue.input === -Infinity) return 'Number must be finite';
      if (issue.expected === 'int') return 'Expected integer, received float';
      const expected = issue.expected === 'record' ? 'object' : issue.expected;
      return `Expected ${expected}, received ${typeName(issue.input)}`;
    }
    case 'invalid_value': {
      if (issue.inst instanceof z.ZodLiteral) {
        return `Invalid literal value, expected ${JSON.stringify(issue.values[0])}`;
      }
      if (issue.input === undefined) return 'Required';
      const options = issue.values.map((v) => `'${String(v)}'`).join(' | ');
      return typeof issue.input === 'string'
        ? `Invalid enum value. Expected ${options}, received '${issue.input}'`
        : `Expected ${options}, received ${typeName(issue.input)}`;
    }
    case 'too_small':
    case 'too_big': {
      const small = issue.code === 'too_small';
      const limit = String(small ? issue.minimum : issue.maximum);
      const amount = issue.exact ? 'exactly' : small ? 'at least' : 'at most';
      if (issue.origin === 'string') return `String must contain ${amount} ${limit} character(s)`;
      if (issue.origin === 'array') return `Array must contain ${amount} ${limit} element(s)`;
      const than = small ? 'greater than' : 'less than';
      return `Number must be ${than}${issue.inclusive ? ' or equal to' : ''} ${limit}`;
    }
    case 'invalid_format':
      if (issue.format === 'email' || issue.format === 'url') return `Invalid ${issue.format}`;
      return issue.format === 'guid' ? 'Invalid uuid' : undefined;
    default:
      return undefined;
  }
};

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
    // Zod 4 goes on to check the length of a value that has the wrong type.
    const at = (i: z.core.$ZodIssue): string => JSON.stringify(i.path);
    const wrongType = new Set(err.issues.filter((i) => i.code === 'invalid_type').map(at));
    const issues = err.issues.filter(
      (i) => !((i.code === 'too_small' || i.code === 'too_big') && wrongType.has(at(i))),
    );
    const parts = issues.slice(0, MAX).map((i) => {
      const path = i.path.length ? i.path.join('.') : '(root)';
      return `${path}: ${i.message}`;
    });
    const more = issues.length > MAX ? ` (+${issues.length - MAX} more)` : '';
    return `Invalid arguments — ${parts.join('; ')}${more}`;
  }
  return 'Invalid arguments';
}
