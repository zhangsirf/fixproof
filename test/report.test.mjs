import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { writeReport } from '../src/report.mjs';

async function directory(t) {
  const dir = await mkdtemp(join(tmpdir(), 'fixproof-out-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('a report cannot replace a pre-existing unrelated index.html', async t => {
  const dir = await directory(t);
  const index = join(dir, 'index.html');
  await writeFile(index, 'Hello');
  await assert.rejects(writeReport(dir, {}), /--out/);
  assert.equal(await readFile(index, 'utf8'), 'Hello');
});

test('reports escape page text and remove stale screenshots on rerun', async t => {
  const dir = await directory(t);
  const before = { status: 'fail', url: 'http://localhost/', actual: '<script>danger()</script>' };
  const report = {
    generator: 'fixproof', name: 'Escaping', expected: 'ok', startedAt: new Date().toISOString(),
    browser: 'Chromium', status: 'fixed', before, after: { ...before, status: 'pass', actual: 'ok' },
  };
  const index = await writeReport(dir, { report, images: { before: Buffer.from('previous') } });
  const html = await readFile(index, 'utf8');
  assert.ok(html.includes('&lt;script&gt;danger()&lt;/script&gt;'));
  assert.ok(!html.includes(before.actual));
  const error = { status: 'error', error: 'Timed out' };
  await writeReport(dir, { report: { ...report, status: 'inconclusive', before: error }, images: {} });
  assert.deepEqual((await readdir(dir)).sort(), ['index.html', 'report.json']);
});
