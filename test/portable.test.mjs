// Flo stands alone: nothing imports from Cflow, the shared core runs anywhere,
// and the only way to Cflow is the one read-only call in server/cflow.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const SKIP = new Set(['.git', '.seed', 'node_modules', '.wrangler', 'dist', 'hardware', 'vendor', 'fixtures']);
const files = (dir, out = []) => {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (/\.(m?js|html|css|json|toml)$/.test(name)) out.push(p);
  }
  return out;
};
const code = files(ROOT).map(p => ({ path: relative(ROOT, p), src: readFileSync(p, 'utf8') }));
const importsOf = src => [...src.matchAll(/(?:^|\n)\s*(?:import|export)\b[^'"\n;]*?from\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)].map(m => m[1] || m[2]);

test('no file imports from Cflow or reaches outside the repository', () => {
  for (const { path, src } of code) {
    for (const spec of importsOf(src)) {
      assert.doesNotMatch(spec, /cflow|deskbot|^\.\.\/\.\.\//i, `${path} imports ${spec}`);
      if (spec.startsWith('.')) assert.ok(existsSync(join(ROOT, path, '..', spec)), `${path} imports a missing ${spec}`);
    }
    if (path !== 'test/portable.test.mjs') assert.doesNotMatch(src, /cflow-erp|js\/deskbot|deskbot\.html/i, path);
  }
});

test('the rules and the face have no imports at all; the rest of shared/ imports only shared/', () => {
  for (const f of ['shared/logic.js', 'shared/face.js']) assert.deepEqual(importsOf(readFileSync(join(ROOT, f), 'utf8')), [], f);
  for (const { path, src } of code.filter(c => c.path.startsWith('shared/'))) {
    for (const spec of importsOf(src)) assert.match(spec, /^\.\/[a-z]+\.js$/, `${path} imports ${spec}`);
    // The face draws on a canvas it is given; everything else runs in a Worker, Node and a page alike.
    if (path !== 'shared/face.js') assert.doesNotMatch(src, /\b(document|window|localStorage|process\.env|require\()\b/, path);
  }
});

test('the only Cflow address in the server is the one read-only feed', () => {
  for (const { path, src } of code.filter(c => c.path.startsWith('server/'))) {
    for (const m of src.matchAll(/\/rest\/v1\/[\w/.-]*/g)) {
      assert.equal(path, 'server/cflow.js', `${path} names ${m[0]}`);
      assert.equal(m[0], '/rest/v1/rpc/fn_sales_feed_public', `${path} names ${m[0]}`);
    }
    assert.doesNotMatch(src, /supabase\.co|service_role|sb_secret_/i, path);
  }
});
