#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { compare } from './compare.mjs';
import { writeReport } from './report.mjs';

const help = `FixProof • Verify a bug fix with the same Playwright scenario on two builds.

  fixproof demo [--out DIR]
  fixproof compare --before URL --after URL --scenario FILE [--out DIR] [--timeout MS]

  --out        Report folder (default fixproof-report)
  --timeout    Navigation and scenario budget per build in ms (default 15000)

Only run trusted scenario modules. See examples/cart.mjs for the contract.
Exit codes   0 fixed   1 fix unverified   2 inconclusive or invalid input`;

function target(input) {
  const url = new URL(input);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Use HTTP(S) URLs without embedded credentials.');
  }
  return url;
}

async function demo(timeout) {
  const html = await readFile(new URL('../examples/cart.html', import.meta.url));
  const { default: scenario } = await import('../examples/cart.mjs');
  const server = createServer((request, response) => {
    if (!['/before', '/after'].includes(request.url)) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    return await compare({ before: target(base + '/before'), after: target(base + '/after'), scenario, timeout });
  } finally {
    server.close();
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      before: { type: 'string' }, after: { type: 'string' }, scenario: { type: 'string' },
      out: { type: 'string', default: 'fixproof-report' },
      timeout: { type: 'string', default: '15000' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help || process.argv.length === 2) {
    console.log(help);
    return 0;
  }
  const [command] = positionals;
  if (positionals.length !== 1 || !['compare', 'demo'].includes(command)) throw new Error(help);
  const timeout = Number(values.timeout);
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 2147483647) {
    throw new Error('Use a positive --timeout in milliseconds, up to 2147483647.');
  }
  const { before, after, scenario } = values;
  if (!values.out.trim()) throw new Error('Provide a directory for --out.');
  let run;
  if (command === 'demo') {
    if ([before, after, scenario].some(v => v !== undefined)) {
      throw new Error('Use compare for custom targets and scenarios.');
    }
    run = await demo(timeout);
  } else {
    if (!before || !after || !scenario) throw new Error('compare requires --before, --after and --scenario.');
    const options = { before: target(before), after: target(after), timeout };
    const module = await import(pathToFileURL(resolve(scenario)).href);
    run = await compare({ ...options, scenario: module.default });
  }
  const index = await writeReport(resolve(values.out), run);
  const { report } = run;
  console.log(`${report.status.toUpperCase()}  ${report.name}  (expected ${JSON.stringify(report.expected)})`);
  for (const side of ['before', 'after']) {
    const { status, error, actual } = report[side];
    console.log(`  ${side.padEnd(6)}  ${status.padEnd(5)}  ${error ?? JSON.stringify(actual)}`);
  }
  console.log(`Report  ${pathToFileURL(index).href}`);
  return report.status === 'fixed' ? 0 : report.status === 'inconclusive' ? 2 : 1;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error('FixProof:', error?.message ?? error);
  process.exitCode = 2;
}
