import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(__dirname, '../src');

function collectFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFiles(full));
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.vue')) {
      out.push(full);
    }
  }
  return out;
}

describe('frontend security static checks', () => {
  it('never uses v-html, innerHTML, localStorage, sessionStorage, eval, or console logging in src/', () => {
    const files = collectFiles(srcRoot);
    expect(files.length).toBeGreaterThan(5);

    const forbidden = [
      /\bv-html\b/,
      /\binnerHTML\b/,
      /\blocalStorage\b/,
      /\bsessionStorage\b/,
      /\beval\s*\(/,
      /\bconsole\.(log|info|debug|warn|error)\s*\(/,
    ];

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      for (const pattern of forbidden) {
        expect(pattern.test(content), `Forbidden pattern ${pattern} found in ${file}`).toBe(false);
      }
    }
  });

  it('keeps total package dependencies under 15', () => {
    const pkgPath = path.resolve(__dirname, '../package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const total =
      Object.keys(pkg.dependencies ?? {}).length +
      Object.keys(pkg.devDependencies ?? {}).length;
    expect(total).toBeLessThan(15);
  });
});
