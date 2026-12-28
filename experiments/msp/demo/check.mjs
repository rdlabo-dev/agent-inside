import { chromium } from '../dist/tools/node_modules/playwright/index.mjs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
const file = pathToFileURL(resolve(process.argv[2] || 'dist/try.html')).href;
const exe = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, executablePath: existsSync(exe) ? exe : undefined });
try {
  for (const width of [1280, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: width > 740 ? 980 : 850 }, offline: true });
    page.setDefaultTimeout(4000);
    const errors = [],
      requests = [];
    page.on('pageerror', e => errors.push(e.message.slice(0, 180)));
    page.on('console', m => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 180));
    });
    page.on('request', r => requests.push(r.url().slice(0, 160)));
    await page.goto(file);
    const text = q => page.locator(q).innerText();
    async function fits() {
      assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth), width);
      assert.deepEqual(errors, []);
    }
    assert.deepEqual(errors, []);
    await fits();
    if (width !== 320) await page.screenshot({ path: 'dist/screen-' + width + '.png' });
    assert.match(await text('#field-result'), /120cm=1200mm/);
    assert.match(await text('#field-result'), /満たしません/);
    assert.match(await text('#cost-table'), /"modifier":"total"/);
    await page.getByRole('button', { name: 'ひも・cm' }).click();
    assert.match(await text('#field-result'), /満たします/);
    assert.equal(await page.locator('#raw').inputValue(), '{"length":120}');
    await page.getByRole('button', { name: '例外あり' }).click();
    assert.match(await text('#field-result'), /保留/);
    await page.getByRole('button', { name: '店頭価格' }).click();
    assert.match(await text('#field-result'), /消費税込み/);
    await page.getByRole('button', { name: '定義と補足が矛盾' }).click();
    assert.doesNotMatch(await text('#field-result'), /120cm=/);
    await page.locator('#description').fill('<img src="x" onerror="alert(42)">');
    assert.equal(await page.locator('img').count(), 0);
    await page.locator('#raw').fill('{');
    assert.match(await text('#field-result'), /有効なJSON/);
    assert.equal(await text('#cost-table'), '');
    await page.getByRole('button', { name: '多言語の部分解析' }).click();
    assert.match(await text('#relations'), /6 件の関係/);
    await fits();
    for (const value of await page.locator('#engine option').evaluateAll(a => a.map(x => x.value))) {
      await page.locator('#engine').selectOption(value);
      assert.equal(await page.locator('#lang-table tbody tr').count(), 16);
    }
    await page.locator('#engine').selectOption('inline');
    assert.match(await text('#lang-table'), /178件中7件/);
    await page.getByRole('button', { name: 'ID', exact: true }).click();
    assert.match(await text('#relations'), /0 件の関係/);
    await page.getByRole('button', { name: '試験結果' }).click();
    assert.match(await text('#study-table'), /43,280/);
    const series = await page.locator('#series option').evaluateAll(a => a.map(x => x.value));
    for (const value of series) {
      await page.locator('#series').selectOption(value);
      assert((await page.locator('#study-table tbody tr').count()) >= 4);
      await fits();
    }
    assert.deepEqual(requests, [file]);
    console.log(width, series.length, 'studies, 11 parsers, no external traffic');
    await page.close();
  }
} finally {
  await browser.close();
}
