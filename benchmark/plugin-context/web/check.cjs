// Optional visual check. Use a local Playwright installation and a loopback page or a file.
const { chromium } = require(process.env.PLAYWRIGHT ?? 'playwright');
const { strict: assert } = require('node:assert');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

async function check() {
  const url = process.argv[2] || pathToFileURL(join(__dirname, '..', 'index.html')).toString();
  const dest = new URL(url);
  assert(dest.protocol === 'file:' || (dest.protocol === 'http:' && dest.hostname === '127.0.0.1'));
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  try {
    for (const width of [1360, 390]) {
      const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 935 } });
      const errors = [];
      page.on('pageerror', err => errors.push(err.message));
      await page.route('**/*', r => {
        if (r.request().url() === url) return r.continue();
        errors.push('Unexpected request ' + r.request().url());
        return r.abort();
      });
      await page.goto(url);
      assert.deepEqual(errors, []);
      const answers = page.locator('#out .answer');
      const checkAnswers = async values => assert.deepEqual(await answers.allTextContents(), values);
      const first = ['6本入りで4箱、端数1本', '12本入りで2箱、端数1本', '補足なし'];
      await checkAnswers(first);
      assert.equal(await page.locator('table').count(), 8);
      assert.equal(await page.locator('#matrix details').count(), 12);
      const noOverflow = async () =>
        assert(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth));
      await noOverflow();
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'context-' + width + '.png') });
      await page.selectOption('#units', '8');
      await checkAnswers([first[0], '8本入りで3箱、端数1本', first[2]]);
      assert.match(await page.innerText('#snippet'), /shopRequest\(q, 6, 8\)/);
      await page.fill('#bottles', '32');
      await checkAnswers(['6本入りで5箱、端数2本', '8本入りで4箱、端数0本', first[2]]);
      const hold = Array(3).fill('補足なし');
      await page.selectOption('#confirmed', 'no');
      await checkAnswers(hold);
      await page.selectOption('#confirmed', 'yes');
      await page.fill('#bottles', '-1');
      await checkAnswers(hold);
      await page.click('#reset');
      await checkAnswers(first);
      await page.selectOption('#question', { index: 1 });
      await checkAnswers(Array(3).fill(first[0]));
      await page.selectOption('#question', { index: 2 });
      await checkAnswers(Array(3).fill('5本入りで5箱、端数0本'));
      for (const index of [3, 4]) {
        await page.selectOption('#question', { index });
        await checkAnswers(hold);
      }
      await page.click('#reset');
      await page.selectOption('#units', '');
      await checkAnswers([first[0], first[2], first[2]]);
      const purpose = page.locator('#purpose-out .answer');
      const full = '満箱は2箱、残り1本';
      const shipping = '全量を送るには3箱必要';
      assert.deepEqual(await purpose.allTextContents(), [full, shipping, first[2]]);
      await page.selectOption('#binding', 'blind');
      assert.deepEqual(await purpose.allTextContents(), hold);
      await page.selectOption('#binding', 'stale');
      assert.deepEqual(await purpose.allTextContents(), [shipping, full, first[2]]);
      assert.equal(await page.locator('#purpose-out .different').count(), 2);
      if (process.env.SHOTS)
        await page.locator('#purpose').screenshot({ path: join(process.env.SHOTS, 'purpose-' + width + '.png') });
      await page.selectOption('#intent', { index: 1 });
      assert.equal(await page.locator('#purpose-out .different').count(), 0);
      assert.deepEqual(await purpose.allTextContents(), Array(3).fill(full));
      await page.selectOption('#intent', { index: 2 });
      assert.deepEqual(await purpose.allTextContents(), Array(3).fill(shipping));
      await page.fill('#quantity', '24');
      assert.deepEqual(await purpose.allTextContents(), Array(3).fill('全量を送るには2箱必要'));
      await page.selectOption('#certainty', 'no');
      assert.deepEqual(await purpose.allTextContents(), hold);
      await page.selectOption('#certainty', 'yes');
      await page.selectOption('#intent', { index: 3 });
      assert.deepEqual(await purpose.allTextContents(), hold);
      await page.click('#inspect');
      assert.match(await page.innerText('#snippet'), /describeBoxes/);
      await page.selectOption('#pick', 'connect');
      await page.click('[data-lang=py]');
      assert.match(await page.innerText('#snippet'), /shop_request\(q, 6, None\)/);
      for (const lang of ['py', 'ts']) {
        await page.click('[data-lang=' + lang + ']');
        for (let i = 0; i < 10; i++) {
          await page.selectOption('#pick', { index: i });
          assert((await page.textContent('#filename')).endsWith('.' + lang));
          assert((await page.textContent('#snippet')).length > 70);
          assert((await page.textContent('#explain')).length > 10);
          await noOverflow();
        }
      }
      assert.match(await page.innerText('#storage'), /11箱.*99箱/);
      await page.locator('#per-case summary').click();
      assert.equal(await page.locator('#swapped tbody tr').count(), 7);
      await noOverflow();
      await page.locator('#matrix summary').last().click();
      assert.match(await page.locator('#matrix details').last().innerText(), /モデル/);
      await noOverflow();
      assert.deepEqual(errors, []);
      await page.close();
      console.log(width, 'px. Examples, controls, source, results and overflow checks passed.');
    }
  } finally {
    await browser.close();
  }
}
check().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
