/** Builds arguments that fill in every field of a tool's input schema. */
const BY_KEY = {
  ttl: 3600,
  extension: 'com',
  name: 'example',
  type: 'A',
  email: 'jane@example.com',
  csr: '-----BEGIN CERTIFICATE REQUEST-----\nAAAA\n-----END CERTIFICATE REQUEST-----',
};

export function sampleArgs(schema, key = '') {
  if (schema.anyOf) return sampleArgs(schema.anyOf[0], key);
  if ('const' in schema) return schema.const;
  if (schema.enum) return schema.enum.includes('master') ? 'master' : schema.enum[0];
  if (schema.type === 'object') {
    return Object.fromEntries(
      Object.entries(schema.properties ?? {}).map(([k, v]) => [k, sampleArgs(v, k)]),
    );
  }
  if (schema.type === 'array') return [sampleArgs(schema.items ?? {}, key)];
  if (key in BY_KEY) return BY_KEY[key];
  if (schema.type === 'number' || schema.type === 'integer') return 1;
  if (schema.type === 'boolean') return true;
  return 'NL';
}
