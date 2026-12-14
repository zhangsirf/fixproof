import { chromium } from 'playwright';
import { performance } from 'node:perf_hooks';

const isValue = value =>
  typeof value === 'boolean' || typeof value === 'string' || Number.isFinite(value);

export function validateScenario(scenario) {
  if (typeof scenario?.name !== 'string' || !scenario.name.trim() || typeof scenario.run !== 'function') {
    throw new Error('Default export must include a name and a run(page) function.');
  }
  const { expected, broken } = scenario;
  if (!isValue(expected) || (broken !== undefined && !isValue(broken))) {
    throw new Error('Use a string, boolean or finite number for expected and optional broken.');
  }
  if (broken !== undefined && typeof broken !== typeof expected) {
    throw new Error('The broken and expected values must have the same type.');
  }
  if (broken === expected) throw new Error('The broken and expected values must differ.');
}

export function classify(before, after) {
  if (before === 'error' || after === 'error') return 'inconclusive';
  if (before === 'pass') return after === 'pass' ? 'not-reproduced' : 'regressed';
  return after === 'pass' ? 'fixed' : 'unresolved';
}

export function verdict(actual, { expected, broken }, side) {
  if (!isValue(actual)) throw new Error('run(page) must return a string, boolean or finite number.');
  if (typeof actual !== typeof expected) throw new Error('The observed and expected values have different types.');
  if (actual === expected) return 'pass';
  if (side === 'before' && broken !== undefined && actual !== broken) {
    throw new Error('The baseline differed from both the expected value and the known bug.');
  }
  return 'fail';
}

async function observe(browser, side, url, scenario, timeout) {
  const start = performance.now();
  const context = await browser.newContext({
    viewport: { width: 1000, height: 620 }, locale: 'en-US', timezoneId: 'UTC',
    reducedMotion: 'reduce', colorScheme: 'light',
  });
  context.setDefaultTimeout(timeout);
  const result = { status: 'error', url: url.origin + url.pathname };
  let timer, screenshot;
  try {
    const page = await context.newPage();
    const measure = async () => {
      const response = await page.goto(url.href, { waitUntil: 'domcontentloaded' });
      if (!response?.ok()) throw new Error(`Navigation failed (HTTP ${response?.status() ?? 'unknown'}).`);
      return scenario.run(page);
    };
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Scenario exceeded ${timeout} ms.`)), timeout);
    });
    const actual = await Promise.race([measure(), deadline]);
    clearTimeout(timer);
    if (isValue(actual)) result.actual = actual;
    const status = verdict(actual, scenario, side);
    screenshot = await page.screenshot({ animations: 'disabled' });
    result.status = status;
    result.screenshot = side + '.png';
  } catch (error) {
    // Exceptions, including Playwright assertion failures, are never evidence of a bug.
    result.error = String(error?.message ?? error).replaceAll(url.href, result.url).slice(0, 1500);
  } finally {
    clearTimeout(timer);
    await context.close();
  }
  result.durationMs = Math.round(performance.now() - start);
  return { result, screenshot };
}

export async function compare({ before, after, scenario, timeout }) {
  validateScenario(scenario);
  // Keep the same test and acceptance criteria even if user code mutates its export.
  const spec = Object.freeze({ ...scenario });
  const browser = await chromium.launch();
  try {
    const startedAt = new Date().toISOString();
    const first = await observe(browser, 'before', before, spec, timeout);
    const second = await observe(browser, 'after', after, spec, timeout);
    return {
      report: {
        generator: 'fixproof',
        name: spec.name,
        expected: spec.expected,
        broken: spec.broken,
        startedAt,
        browser: `Chromium ${browser.version()}`,
        status: classify(first.result.status, second.result.status),
        before: first.result,
        after: second.result,
      },
      images: { before: first.screenshot, after: second.screenshot },
    };
  } finally {
    await browser.close();
  }
}
