import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const specPath = path.resolve(__dirname, '../../../docs/public/openapi.json');
const outPath = path.resolve(__dirname, '../src/api/generated.ts');

const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));

function schemaToTs(schema, indent = 0) {
  if (!schema || typeof schema !== 'object') return 'unknown';
  if (schema.$ref) {
    const name = schema.$ref.split('/').pop();
    return name || 'unknown';
  }
  if (Array.isArray(schema.anyOf)) {
    return schema.anyOf.map((s) => schemaToTs(s, indent)).join(' | ');
  }
  if (Array.isArray(schema.oneOf)) {
    return schema.oneOf.map((s) => schemaToTs(s, indent)).join(' | ');
  }
  if (schema.const !== undefined) {
    return JSON.stringify(schema.const);
  }
  if (Array.isArray(schema.enum)) {
    return schema.enum.map((v) => JSON.stringify(v)).join(' | ');
  }
  if (schema.type === 'string') return 'string';
  if (schema.type === 'number' || schema.type === 'integer') return 'number';
  if (schema.type === 'boolean') return 'boolean';
  if (schema.type === 'null') return 'null';
  if (schema.type === 'array') {
    return `Array<${schemaToTs(schema.items, indent)}>`;
  }
  if (schema.type === 'object' || schema.properties) {
    const props = schema.properties || {};
    const required = new Set(schema.required || []);
    const entries = Object.entries(props);
    if (entries.length === 0) return 'Record<string, unknown>';
    const pad = '  '.repeat(indent + 1);
    const closePad = '  '.repeat(indent);
    const lines = entries.map(([k, v]) => {
      const opt = required.has(k) ? '' : '?';
      const safeKey = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(k) ? k : JSON.stringify(k);
      return `${pad}${safeKey}${opt}: ${schemaToTs(v, indent + 1)};`;
    });
    return `{\n${lines.join('\n')}\n${closePad}}`;
  }
  return 'unknown';
}

const pathLines = [];
for (const [routePath, methods] of Object.entries(spec.paths || {})) {
  const methodLines = [];
  for (const [method, op] of Object.entries(methods)) {
    const reqBody = op.requestBody?.content?.['application/json']?.schema;
    const okResp =
      op.responses?.['200']?.content?.['application/json']?.schema ||
      op.responses?.['201']?.content?.['application/json']?.schema;
    const reqTs = reqBody ? schemaToTs(reqBody, 2) : 'never';
    const resTs = okResp ? schemaToTs(okResp, 2) : 'unknown';
    methodLines.push(
      `    ${method.toUpperCase()}: {\n      request: ${reqTs};\n      response: ${resTs};\n    };`,
    );
  }
  pathLines.push(`  ${JSON.stringify(routePath)}: {\n${methodLines.join('\n')}\n  };`);
}

const output = `/* eslint-disable */
// Auto-generated from docs/public/openapi.json via scripts/gen-api-types.mjs

export interface ApiPaths {
${pathLines.join('\n')}
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
`;

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, output, 'utf8');
console.log(`Generated ${outPath} (${Object.keys(spec.paths || {}).length} paths)`);
