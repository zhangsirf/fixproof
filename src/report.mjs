import { mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const titles = {
  fixed: ['Fix verified', 'pass'],
  unresolved: ['Still failing', 'fail'],
  regressed: ['Regression detected', 'fail'],
  'not-reproduced': ['Bug not reproduced', 'error'],
  inconclusive: ['Inconclusive', 'error'],
};

function escape(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function display(value) {
  return value === '' ? '""' : escape(value ?? '—');
}

const icons = {
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  split: 'M3 4h7v16H3z M14 4h7v16h-7z',
  overlay: 'M12 2v20 M8 5H3v14h5 M16 5h5v14h-5',
  pass: 'm5 12 4 4 10-10',
  fail: 'M6 6l12 12M6 18 18 6',
  error: 'M12 6v7m0 4v1',
};
function icon(key) {
  return `<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"
    fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">
    <path d="${icons[key]}"/></svg>`;
}

function panel(label, result, image) {
  const { status, actual, url, durationMs, error } = result;
  const badge = { pass: 'Passed', fail: 'Failed', error: 'Error' }[status];
  return `<section class="panel">
    <div class="panel-head">
      <h2>${label}</h2>
      <span class="badge ${status}">${icon(status)}${badge}</span>
      <span class="duration">${durationMs} ms</span>
    </div>
    ${image ? `<img alt="${label} screenshot" src="data:image/png;base64,${image.toString('base64')}">`
      : `<pre>${escape(error)}</pre>`}
    <div class="observed">
      <span>Observed</span>
      <strong class="${status}">${display(actual)}</strong>
    </div>
    <div class="url">${escape(url)}</div>
  </section>`;
}

async function render({ report, images }, json) {
  const css = await readFile(new URL('report.css', import.meta.url), 'utf8');
  const [title, tone] = titles[report.status];
  const date = report.startedAt.slice(0, 19).replace('T', ' ') + ' UTC';
  const both = images.before && images.after;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escape(report.name)} · FixProof</title>
  <style>${css}</style>
</head>
<body>
  <header><div class="wrap nav">
    <div class="brand">
      <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="9" fill="#563be3"/>
        <path fill="#c4baff" d="M7 7h18l-4 4H7z"/>
        <path fill="white" d="M7 14h10l-4 4H7zM7 21h4v4H7zM14 21l3-3 2 2 6-6v6l-6 6z"/>
      </svg>FixProof
    </div>
    <span class="nav-title">Comparison report</span>
    <a download="report.json" href="data:application/json;base64,${Buffer.from(json).toString('base64')}">${icon('download')}Export JSON</a>
  </div></header>
  <main class="wrap">
    <div class="summary"><span class="verdict ${tone}">${icon(tone)}${title}</span>
      <time datetime="${report.startedAt}">${date}</time>
    </div>
    <h1>${escape(report.name)}</h1>
    <div class="tools">
      <p>Expected <strong>${display(report.expected)}</strong></p>
      ${both ? `<div class="modes" role="group" aria-label="Screenshot view">
        <button aria-pressed="true" id="split">${icon('split')}Side by side</button>
        <button aria-pressed="false" id="overlay">${icon('overlay')}Slider</button>
      </div>` : ''}
    </div>
    <div class="panels">
      ${panel('Before', report.before, images.before)}
      ${panel('After', report.after, images.after)}
    </div>
    ${both ? `<div class="slider" hidden>
      <div class="handle" aria-hidden="true"><span>↔</span></div>
      <input aria-label="Before screenshot width" type="range" min="0" max="100" value="50">
    </div>` : ''}
    <footer><span>${escape(report.browser)}</span><span>1000 × 620 px</span></footer>
  </main>
  ${both ? `<script>
    const slider = document.querySelector('.slider');
    const range = slider.querySelector('input');
    const split = document.querySelector('#split');
    const overlay = document.querySelector('#overlay');
    const panels = document.querySelector('.panels');
    for (const image of panels.querySelectorAll('img')) slider.prepend(image.cloneNode());
    function setMode(enabled) {
      slider.hidden = !enabled;
      panels.classList.toggle('compact', enabled);
      split.setAttribute('aria-pressed', String(!enabled));
      overlay.setAttribute('aria-pressed', String(enabled));
    }
    split.onclick = () => setMode(false);
    overlay.onclick = () => setMode(true);
    range.oninput = () => slider.style.setProperty('--cut', range.value + '%');
  </script>` : ''}
</body>
</html>\n`;
}

export async function writeReport(out, run) {
  await mkdir(out, { recursive: true });
  const files = await readdir(out, { withFileTypes: true });
  const artifacts = new Set(['before.png', 'after.png', 'index.html', 'report.json']);
  if (files.some(file => !file.isFile() || !artifacts.has(file.name))) {
    throw new Error('Use a dedicated report directory with --out.');
  }
  if (files.length) {
    const previous = await readFile(join(out, 'report.json'), 'utf8')
      .then(JSON.parse).catch(() => null);
    if (previous?.generator !== 'fixproof') {
      throw new Error('This directory has other files. Select an empty folder with --out.');
    }
  }
  const json = JSON.stringify(run.report, null, 2) + '\n';
  const html = await render(run, json);
  // Clear old screenshots as well when a subsequent run cannot capture both pages.
  for (const file of files) await unlink(join(out, file.name));
  for (const [side, image] of Object.entries(run.images)) {
    if (image) await writeFile(join(out, side + '.png'), image);
  }
  await writeFile(join(out, 'report.json'), json);
  const index = join(out, 'index.html');
  await writeFile(index, html);
  return index;
}
