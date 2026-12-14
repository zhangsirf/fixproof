import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
const exec = promisify(execFile);

async function run(t, exitCode, ...args) {
  const cwd = await mkdtemp(join(tmpdir(), 'fixproof-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));

  if (args[0] === 'compare') {
    await writeFile(join(cwd, 'scenario.mjs'), `
      export default {
        name: 'Show the welcome message',
        expected: 'Welcome',
        async run(page) {
          if (new URL(page.url()).pathname === '/timeout') await new Promise(() => {});
          return page.locator('body').innerText();
        }
      };
    `);
    args.push('--scenario', 'scenario.mjs');
  }

  const argsWithOutput = [cli, ...args, '--out', 'report'];
  const result = await exec(process.execPath, argsWithOutput, { cwd, timeout: 30_000 })
    .then(() => ({ code: 0 }), error => error);
  assert.equal(result.code, exitCode, result.stderr || result.stdout || result.message);

  const output = file => readFile(join(cwd, 'report', file));
  const report = JSON.parse(await output('report.json'));
  return { output, report };
}

async function site(t) {
  const server = createServer((request, response) => {
    response.writeHead(request.url === '/error' ? 500 : 200, { 'Content-Type': 'text/html' });
    // The buggy page only greets returning visitors. Shared storage would fake a fix.
    response.end(`<!doctype html><body><script>
      document.body.innerText = location.pathname === '/fixed' || localStorage.seen
        ? 'Welcome' : 'Missing';
      localStorage.seen = 'yes';
    </script></body>`);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test('demo verifies the cart fix and embeds both PNGs in the offline report', async t => {
  const { report, output } = await run(t, 0, 'demo');
  assert.equal(report.status, 'fixed');
  assert.equal(report.expected, '$48.00');
  assert.equal(report.before.status, 'fail');
  assert.equal(report.before.actual, '$24.00');
  assert.equal(report.after.status, 'pass');
  assert.equal(report.after.actual, '$48.00');

  const html = (await output('index.html')).toString();
  for (const file of ['before.png', 'after.png']) {
    const image = await output(file);
    assert.equal(image.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.ok(html.includes(`data:image/png;base64,${image.toString('base64')}`), file);
  }
});

test('the same broken page remains unresolved in two fresh contexts', async t => {
  const url = await site(t);
  const { report } = await run(t, 1, 'compare', '--before', url, '--after', url);
  assert.equal(report.status, 'unresolved');
  assert.equal(report.before.actual, 'Missing');
  assert.equal(report.after.actual, 'Missing');
});

test('an HTTP 500 on the baseline cannot establish a fix', async t => {
  const url = await site(t);
  const { report } = await run(t, 2, 'compare', '--before', url + '/error', '--after', url + '/fixed');
  assert.equal(report.status, 'inconclusive');
  assert.equal(report.before.status, 'error');
  assert.equal(report.after.status, 'pass');
});

test('a timed-out scenario cannot establish a fix', async t => {
  const url = await site(t);
  const { report } = await run(t, 2, 'compare', '--timeout', '1500',
    '--before', url + '/timeout', '--after', url + '/fixed');
  assert.equal(report.status, 'inconclusive');
  assert.match(report.before.error, /exceeded/);
  assert.equal(report.after.status, 'pass');
});
