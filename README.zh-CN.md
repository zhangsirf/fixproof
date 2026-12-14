# FixProof

[English](README.md) · [示例脚本](examples/cart.mjs) · [MIT 许可证](LICENSE)

**新版通过了测试，旧版真的能复现这个 Bug 吗？** FixProof 在两个网页地址上执行同一段 Playwright 操作，把前后两次的实测值和截图放在一份可离线打开的 HTML 报告里。

示例中，一袋咖啡售价 24 美元。用户把数量增加到两袋后，旧版总价仍是 24 美元，修复版显示 48 美元。脚本会先确认数量已变成 2，再读取总价，避免把点击无效误当成复现了计价错误。

![增加购物车数量后，左侧旧版总价为 24 美元，右侧修复版总价为 48 美元](docs/report.png)

## 在本地体验

准备 Node.js 22 或更高版本和 npm。

```sh
git clone https://github.com/zhangsirf/fixproof.git
cd fixproof
npm ci
npx playwright install --only-shell chromium
npm run demo
```

浏览器打开 **`fixproof-report/index.html`**。点击 **Slider**，拖动分隔线或按方向键，对比总价变化。两张截图均已嵌入，分享时只需发送这个 HTML 文件。示例会自行启动和关闭本地服务。

精简版 Ubuntu 环境可执行 `npx playwright install --with-deps --only-shell chromium` 一并安装浏览器依赖。

## 验证自己的网页

先启动修复前、修复后两个版本。下面以购物车为例，把代码保存到当前目录的 `check.mjs`，再按实际页面调整操作步骤、完成条件和预期值。

```js
export default {
  name: '更新购物车总价',
  broken: '$24.00',
  expected: '$48.00',
  async run(page) {
    await page.getByRole('button', { name: 'Increase quantity' }).click();
    const quantity = await page.getByLabel('Quantity', { exact: true }).innerText();
    if (quantity !== '2') throw new Error('商品数量未更新');
    return page.getByLabel('Total', { exact: true }).innerText();
  },
};
```

```sh
npm run compare -- --before http://localhost:3000/cart --after http://localhost:3001/cart --scenario ./check.mjs
```

- 两次运行分别使用全新的 Chromium 浏览器上下文，Cookie 和本地存储互不影响。请独立准备服务端数据，避免脚本在两次运行间共享可变状态。
- `run(page)` 返回实测值，类型可选字符串、有限数字或布尔值，且需与 `expected` 一致。遇到异步页面，请等待两个版本都能触发的完成信号，例如加载提示消失。如果直接等正确答案出现，旧版可能一直等到超时。
- 可选的 `broken` 用来指定旧版应当出现的错误值。省略它时，任何与预期不同的有效值都会记为失败。脚本抛出异常、返回值无效或导航失败时，结果为无法判定。
- 每个版本默认有 15 秒完成导航和场景操作，可用 `--timeout 30000` 改为 30 秒。用 `--out 目录名` 指定其他报告目录。重复使用同一个报告目录会替换上次结果。
- 场景脚本会作为 Node.js 代码执行，请只运行可信脚本。分享前请检查截图、实测值和错误信息中是否有敏感内容。

## 判断结果

| 旧版 | 新版 | 结果 | 退出码 |
| --- | --- | --- | --- |
| 失败 | 通过 | `fixed` 已验证修复 | 0 |
| 失败 | 失败 | `unresolved` 仍有问题 | 1 |
| 通过 | 失败 | `regressed` 出现回归 | 1 |
| 通过 | 通过 | `not-reproduced` 未复现 | 1 |
| 任意一侧运行出错，或旧版出现其他错误值 | | `inconclusive` 无法判定 | 2 |

输入无效或环境启动失败时也会返回 2，可能无法生成报告。验证结论仅覆盖场景中检查的行为。截图便于人工对照，判定依据是脚本返回的值。

## 持续集成

[GitHub Actions 工作流](.github/workflows/ci.yml) 会执行 `npm test`、运行示例并上传报告。接入自己的项目时，先启动两个版本，再将示例命令换成实际对比命令。保留上传步骤中的 `if: always()`，方便在检查失败后下载报告。

自动化程序可以读取 `fixproof-report/report.json` 中的 `status`、`before.actual` 和 `after.actual`。截图成功后还会生成独立的 `before.png` 和 `after.png`。
