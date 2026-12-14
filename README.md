# FixProof

[简体中文](README.zh-CN.md) · [Example scenario](examples/cart.mjs) · [MIT](LICENSE)

**Did the patch fix the bug, or did the test always pass?** FixProof runs the same Playwright scenario on two live URLs and saves the observations and screenshots in a single offline HTML report.

In the demo, a customer adds a second $24 bag of coffee. The old cart still charges $24. The patched cart shows $48. The scenario checks the quantity before reading the total, so a click that did nothing cannot count as a reproduction.

![The same cart after increasing the quantity, with the incorrect $24 total on the left and the corrected $48 total on the right](docs/report.png)

## Try the demo

Use Node.js 22 or later and npm.

```sh
git clone https://github.com/zhangsirf/fixproof.git
cd fixproof
npm ci
npx playwright install --only-shell chromium
npm run demo
```

Open **`fixproof-report/index.html`** in a browser. Choose **Slider** and drag across the total, or use the arrow keys. Both screenshots are embedded, so you can share just the HTML file. The demo starts and stops its own loopback server.

On a minimal Ubuntu runner, use `npx playwright install --with-deps --only-shell chromium` to include browser dependencies.

## Verify your own patch

Start both versions of your app. For a cart with the same accessible labels as the example, save this as `check.mjs` in the working directory. Adjust the actions, readiness check and values for your case.

```js
export default {
  name: 'Update the cart total',
  broken: '$24.00',
  expected: '$48.00',
  async run(page) {
    await page.getByRole('button', { name: 'Increase quantity' }).click();
    const quantity = await page.getByLabel('Quantity', { exact: true }).innerText();
    if (quantity !== '2') throw new Error('Quantity did not change');
    return page.getByLabel('Total', { exact: true }).innerText();
  },
};
```

```sh
npm run compare -- --before http://localhost:3000/cart --after http://localhost:3001/cart --scenario ./check.mjs
```

- FixProof navigates each page in a fresh Chromium context. Cookies and browser storage are isolated. Use independent server-side test data and keep the scenario free of shared mutable state.
- Return the observed string, finite number or boolean, matching the type of `expected`. For asynchronous UIs, wait for a completion signal that works on both builds, such as a loading indicator disappearing. Waiting for the expected value itself can time out on the broken build.
- Supply `broken` to check a specific symptom. If omitted, any valid value different from `expected` counts as a failure. A thrown exception, invalid observation or failed navigation makes the comparison inconclusive.
- Use `--timeout 30000` to change the per-build navigation and scenario limit from 15 seconds. Use `--out DIR` for a separate report. Running again in the same report directory replaces the previous results.
- Only run trusted scenario files. They execute as Node.js code. Review screenshots, observations and error messages for private data before sharing.

## Read the result

| Before | After | Status | Exit code |
| --- | --- | --- | --- |
| Fails | Passes | `fixed` | 0 |
| Fails | Fails | `unresolved` | 1 |
| Passes | Fails | `regressed` | 1 |
| Passes | Passes | `not-reproduced` | 1 |
| Either run has an error or the baseline shows an unexpected symptom | | `inconclusive` | 2 |

Invalid input or setup errors also exit with code 2 and may produce no report. A verified fix applies to the observation in this scenario. Screenshots help you inspect the behavior visually. They do not determine the verdict.

## Continuous integration

The [GitHub Actions workflow](.github/workflows/ci.yml) runs `npm test`, checks the demo and saves the report as an artifact. To check your application, start the two builds and replace the demo command with your comparison. Keep the artifact upload under `if: always()` to inspect failures.

For automation, read `status`, `before.actual` and `after.actual` from `fixproof-report/report.json`. Successful captures are also available as `before.png` and `after.png`.
