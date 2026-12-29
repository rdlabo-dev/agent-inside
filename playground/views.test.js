import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';

async function playground(t) {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const unexpected = [];
  page.on('pageerror', error => unexpected.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === 'https://playground.test' && route.request().method() === 'GET')
      return route.fulfill({ path: 'dist' + (url.pathname === '/' ? '/index.html' : url.pathname) });
    unexpected.push(url.origin);
    return route.abort();
  });
  t.after(() => assert.deepEqual(unexpected, []));
  await page.goto('https://playground.test/');
  await page
    .getByText(/7 pm or 8 pm/)
    .first()
    .waitFor();
  return page;
}

test('switching views preserves the draft and history and starts a new mock demo only on return', async t => {
  const page = await playground(t);
  const draft = page.getByLabel('Message', { exact: true });
  const log = page.getByRole('log');
  await page.getByText('5 guests', { exact: true }).click();
  await page.getByText('Run 2', { exact: true }).waitFor();
  const conversation = await log.innerText();
  await draft.fill('six');
  await page.getByText('MCP', { exact: true }).click();
  await page.getByRole('article').getByText('tables', { exact: true }).waitFor();
  await page.getByText('Chat', { exact: true }).click();
  await draft.waitFor();
  assert.equal(await draft.inputValue(), 'six');
  assert.equal(await log.innerText(), conversation);
  await page.getByText('Run 2', { exact: true }).waitFor();
  await page.getByText('mcp.ts').click();
  await page.getByLabel('Demo', { exact: true }).click();
  await page.getByRole('option', { name: /inventory/i }).click();
  await page.getByRole('article').getByText('stock', { exact: true }).waitFor();
  assert.equal(await page.locator('.user').count(), 0);
  await page.getByText('agent.ts').click();
  await log.getByText(/12 bottles/).waitFor();
  assert.equal(await page.locator('.user').count(), 1);
});

test('MCP can show Walkthrough with a live provider without sending requests or losing the connection', async t => {
  const page = await playground(t);
  const model = page.getByLabel('Model', { exact: true });
  await model.click();
  await page.getByRole('option', { name: 'OpenRouter' }).click();
  await page.getByLabel('API key').fill('fixture');
  await page.getByText('Use OpenRouter').click();
  await page.getByText('MCP', { exact: true }).click();
  const demo = page.getByLabel('Demo', { exact: true });
  await demo.click();
  await page.getByRole('option', { name: /walkthrough/i }).click();
  // Walkthrough remains read-only in MCP.
  const definitions = page.getByRole('article');
  await definitions.getByText('stock', { exact: true }).waitFor();
  assert.equal(await definitions.getByText('reserve', { exact: true }).count(), 0);
  await page.getByText('Chat', { exact: true }).click();
  await page
    .getByRole('log')
    .getByText(/12 red bottles/)
    .waitFor();
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const stock = inspector.getByRole('group', { name: 'stock', exact: true });
  await stock.getByText('Check stock', { exact: true }).waitFor();
  await stock.getByText('sku · string').waitFor();
  await stock.getByText('count · integer').waitFor();
  await inspector.getByRole('group', { name: 'estimate', exact: true }).getByText('available · integer').waitFor();
  await inspector.getByText('Events', { exact: true }).click();
  const events = inspector.getByRole('listitem');
  await events.last().getByText('run.completed').waitFor();
  const sequence = await events.allTextContents();
  const read = sequence.findIndex(text => text.includes('read.started'));
  assert.ok(read >= 0 && read < sequence.findIndex(text => text.includes('tool.completed')));
  assert.match(sequence.at(-1), /tokens .* ms/);
  await page.getByText(/Other demos use OpenRouter/).waitFor();
  await page.getByText('Reserve', { exact: true }).last().click();
  await page
    .getByRole('log')
    .getByText(/from 12 to 11 bottles.*Reserve one red bottle/)
    .waitFor();
  await page.getByRole('button', { name: 'Decline' }).click();
  await page.getByRole('log').getByText('Action declined.').waitFor();
  assert.equal(await page.getByRole('img', { name: 'Succeeded' }).count(), 0);
  await page.getByText('Preview', { exact: true }).click();
  await page
    .getByRole('log')
    .getByText(/Reserving one would leave 11 bottles/)
    .waitFor();
  await demo.click();
  await page.getByRole('option', { name: /inventory/i }).click();
  await model.getByText('OpenRouter').waitFor();
  assert.equal(await page.locator('.user').count(), 0);
});

test('the packaged Python worker runs the restaurant and preview demos', async t => {
  const page = await playground(t);
  await page.getByLabel('Code language', { exact: true }).click();
  await page.getByRole('option', { name: 'Python' }).click();
  await page.getByText('agent.py', { exact: true }).waitFor();
  await page
    .getByRole('log')
    .getByText(/7 pm or 8 pm/)
    .waitFor({ timeout: 15000 });
  await page.getByText('5 guests', { exact: true }).click();
  await page.getByRole('log').getByText('8 pm', { exact: true }).waitFor();
  await page.getByLabel('Demo', { exact: true }).click();
  await page.getByRole('option', { name: /walkthrough/i }).click();
  await page
    .getByRole('log')
    .getByText(/12 red bottles/)
    .waitFor();
  const stock = page.getByRole('region', { name: 'Inspector' }).getByRole('group', { name: 'stock', exact: true });
  await stock.getByText('count · integer').waitFor();
  await page.getByText('Preview', { exact: true }).click();
  await page
    .getByRole('log')
    .getByText(/11 bottles/)
    .waitFor();
  await page.getByText('Reserve', { exact: true }).last().click();
  await page
    .getByRole('log')
    .getByText(/from 12 to 11 bottles.*Reserve one red bottle/)
    .waitFor();
  await page.getByRole('button', { name: 'Decline' }).click();
  await page.getByRole('log').getByText('Action declined.').waitFor();
  assert.equal(await page.getByRole('img', { name: 'Succeeded' }).count(), 0);
});

test('resizing keeps the current turn and restores each split independently', async t => {
  const page = await playground(t);
  const code = page.locator('.source');
  const inspector = page.locator('.inspect');
  const columns = page.getByRole('separator', { name: 'Resize code' });
  const rows = page.getByRole('separator', { name: 'Resize chat and Inspector' });
  const draft = page.getByLabel('Message', { exact: true });
  const size = async () => [
    Math.round((await code.boundingBox()).width),
    Math.round((await inspector.boundingBox()).height),
  ];
  async function drag(handle, dx, dy) {
    const box = await handle.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 5 });
    await page.mouse.up();
  }
  const original = await size();
  await draft.fill('six');
  await rows.waitFor();
  await drag(rows, 0, -100);
  await drag(columns, -100, 0);
  const adjusted = await size();
  assert.ok(adjusted[0] < original[0] - 95 && adjusted[1] > original[1] + 95);
  await page.getByText('MCP', { exact: true }).click();
  await page.getByRole('article').getByText('tables', { exact: true }).waitFor();
  assert.deepEqual(await size(), adjusted);
  await page.getByLabel('Expand inspector').click();
  await rows.waitFor({ state: 'hidden' });
  await page.keyboard.press('Escape');
  await page.getByText('Chat', { exact: true }).click();
  assert.deepEqual(await size(), adjusted);
  assert.equal(await draft.inputValue(), 'six');
  assert.equal(await page.locator('.user').count(), 1);
  await page.setViewportSize({ width: 900, height: 720 });
  await rows.waitFor({ state: 'hidden' });
  await page.setViewportSize({ width: 1280, height: 720 });
  await rows.waitFor();
  assert.deepEqual(await size(), adjusted);
  await page.reload();
  await rows.waitFor();
  assert.deepEqual(await size(), adjusted);
  await rows.press('ArrowDown');
  await page.waitForFunction(h => globalThis.document.querySelector('.inspect').offsetHeight < h, adjusted[1]);
  assert.ok((await size())[1] < adjusted[1]);
  await rows.press('Enter');
  await page.waitForFunction(h => globalThis.document.querySelector('.inspect').offsetHeight === h, original[1]);
  assert.deepEqual(await size(), [adjusted[0], original[1]]);
  await columns.dblclick();
  assert.deepEqual(await size(), original);
});

test('compact panes keep their controls when storage is blocked and the screen changes', async t => {
  const page = await playground(t);
  await page.addInitScript(() =>
    Object.defineProperty(globalThis, 'localStorage', {
      get() {
        throw new Error('blocked');
      },
    }),
  );
  await page.reload();
  const handles = page.getByRole('separator');
  for (const width of [900, 901, 1000, 1001]) {
    await page.setViewportSize({ width, height: 660 });
    if (width === 900) {
      assert.equal(await handles.count(), 0);
      continue;
    }
    const rows = handles.last();
    await rows.waitFor();
    const inspector = page.locator('.inspect');
    assert.equal((await inspector.boundingBox()).height, width <= 1000 ? 220 : 188);
    if (width !== 901) continue;
    for (const [handle, key] of [
      [handles.first(), 'ArrowRight'],
      [rows, 'ArrowUp'],
    ]) {
      for (let step = 0; step < 8; step++) await handle.press(key);
    }
    const chat = page.locator('.chat');
    const box = await chat.boundingBox();
    assert.equal(box.width, 400);
    assert.equal(box.height, 320);
    await chat.getByLabel('Message', { exact: true }).fill('A table for 5?');
    await chat.getByRole('button', { name: 'Send', exact: true }).click();
    await page.getByText('Run 2', { exact: true }).waitFor();
    await rows.press('Enter');
    await handles.first().press('Enter');
    await page.waitForFunction(
      h => globalThis.document.querySelector('.inspect').offsetHeight === h,
      width <= 1000 ? 220 : 188,
    );
  }
});

test('an expired MCP offer cannot be approved and a fresh run starts at the original price', async t => {
  const page = await playground(t);
  await page.clock.install();
  await page.goto('https://playground.test/?demo=restaurant&view=mcp&scenario=reapproval');
  const button = name => page.getByRole('button', { name, exact: true });
  await button('Approve').click();
  await button('Approve $220').waitFor();
  await page.clock.fastForward(15 * 60_000);
  await page.getByText('Approval expired. Start a new demo.').waitFor();
  assert.equal(await button('Approve $220').count(), 0);
  await button('Change booking').click();
  await button('Approve').waitFor();
  assert.match(await page.locator('.inspect dl').innerText(), /pending.*\$200.*MCP calls\s+1.*Writes\s+0/s);
  await button('Back to tools').click();
  await button('Change booking').waitFor();
});

for (const sdk of ['ts', 'py']) {
  test(sdk + ' restaurant requires approval of the new offer and keeps earlier runs', async t => {
    const page = await playground(t);
    if (sdk === 'py') {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto('https://playground.test/?demo=restaurant&sdk=py');
      await page
        .getByRole('log')
        .getByText(/7 pm or 8 pm/)
        .waitFor({ timeout: 15000 });
    }
    const log = page.getByRole('log');
    const button = name => page.getByRole('button', { name, exact: true });
    const inspector = page.locator('.inspect dl');
    await button('Change booking').click();
    await log.getByText('Change my booking to four.').waitFor();
    await button('Approve').click();
    await log.getByText('Simulated price change').waitFor();
    assert.equal(await button('Approve').count(), 0);
    assert.match(await inspector.innerText(), /booking.update.*"guests":4.*\$220.*pending.*Writes\s+0/s);
    await button('Approve $220').click();
    await log.getByText('Your booking has been updated to 4 guests. The total is $220.').waitFor();
    assert.match(await inspector.innerText(), /\$220.*completed.*Writes\s+1/s);
    await page.getByLabel('Inspect run', { exact: true }).click();
    await page.getByRole('option', { name: /Change my booking/ }).click();
    await inspector.getByText('$200', { exact: true }).waitFor();
    assert.match(await inspector.innerText(), /\$200.*pending.*Writes\s+0/s);
    await button('New conversation').click();
    await button('Change booking').click();
    await button('Decline').click();
    await log.getByText('Action declined.').waitFor();
    await page.goto('https://playground.test/?demo=restaurant&scenario=reapproval&sdk=' + sdk);
    await button('Approve').waitFor({ timeout: sdk === 'py' ? 15000 : undefined });
    assert.equal(await log.locator('.user').count(), 1);
    assert.match(await log.innerText(), /\$100\s+\$200/);
    const initial = await button('Approve').boundingBox();
    await button('Approve').click();
    await button('Approve $220').waitFor();
    // A second click can land after the new action ID has already been rendered.
    await page.mouse.click(initial.x + initial.width / 2, initial.y + initial.height / 2);
    await button('Approve $220').click({ trial: true });
    assert.match(await inspector.innerText(), /pending.*Writes\s+0/s);
    await button('Decline').click();
    await log.getByText('Action declined.').waitFor();
    assert.match(await inspector.innerText(), /Writes\s+0/);
  });

  test(sdk + ' MCP restores the new quote in the host without repeating the client call', async t => {
    const page = await playground(t);
    if (sdk === 'py') page.setDefaultTimeout(25000);
    const url = 'https://playground.test/?demo=restaurant&view=mcp&sdk=' + sdk;
    const button = name => page.getByRole('button', { name, exact: true });
    const panel = page.getByRole('region', { name: 'Inspector' });
    const tab = name => panel.getByText(name, { exact: true }).click();
    const host = panel.locator('dl');
    const tools = page.getByRole('article');
    const name = sdk === 'py' ? 'update_booking' : 'updateBooking';
    await page.goto(url);
    await tools.getByText(name, { exact: true }).waitFor();
    await tools.getByText('May write').waitFor();
    assert.equal(await tools.count(), 2);
    assert.equal(await button('Approve').count(), 0);
    await button('Change booking').click();
    await button('Approve').waitFor();
    assert.match(await host.innerText(), /pending.*\$200.*Writes\s+0/s);
    await button('Decline').click();
    await page.getByText('Action declined.', { exact: true }).waitFor();
    assert.match(await host.innerText(), /rejected.*\$100.*Writes\s+0/s);
    await button('Back to tools').click();
    await tools.getByText(name, { exact: true }).waitFor();

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(url + '&scenario=reapproval');
    await button('Approve').waitFor();
    const first = await button('Approve').boundingBox();
    await button('Approve').click();
    await button('Approve $220').waitFor();
    await page.mouse.click(first.x + first.width / 2, first.y + first.height / 2);
    await button('Approve $220').click({ trial: true });
    assert.match(await host.innerText(), /pending.*\$220.*MCP calls\s+1.*Writes\s+0/s);
    assert.match(await host.innerText(), /booking\.update.*"guests":4/s);
    await tab('Request');
    const wire = await panel.locator('pre').innerText();
    const { request, result } = JSON.parse(wire);
    assert.deepEqual(request, { method: 'tools/call', params: { name, arguments: { guests: 4 } } });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /Do not retry/);
    assert.doesNotMatch(wire, /actionId|action_id|threadId|thread_id|revision/);
    await tab('Host');
    await button('Approve $220').click();
    await page.getByText('Booking updated.', { exact: true }).waitFor();
    assert.match(await host.innerText(), /executed.*\$220.*MCP calls\s+1.*Writes\s+1/s);
    await tab('Request');
    assert.equal(await panel.locator('pre').innerText(), wire);
    await tab('Tools');
    assert.match(await panel.locator('pre').innerText(), new RegExp(name));
    assert.equal(await page.locator('.user').count(), 0);
    assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth));
  });

  test(sdk + ' switching to MCP keeps the pending chat offer independent', async t => {
    const page = await playground(t);
    if (sdk === 'py') page.setDefaultTimeout(25000);
    await page.goto('https://playground.test/?demo=restaurant&scenario=reapproval&sdk=' + sdk);
    const chat = name => page.getByRole('log').getByRole('button', { name, exact: true });
    const mcp = name => page.locator('.mcp-booking').getByRole('button', { name, exact: true });
    const mode = name => page.getByText(name, { exact: true }).click();
    await chat('Approve').waitFor();
    await mode('MCP');
    await page.getByRole('button', { name: 'Change booking', exact: true }).click();
    await mcp('Approve').click();
    await mcp('Approve $220').waitFor();
    await mode('Chat');
    await chat('Approve').click();
    await chat('Approve $220').waitFor();
    await mode('MCP');
    await mcp('Decline').click();
    await page.locator('.mcp-booking').getByText('Action declined.', { exact: true }).waitFor();
    assert.match(await page.locator('.inspect dl').innerText(), /rejected.*\$100.*Writes\s+0/s);
    await mode('Chat');
    await chat('Approve $220').click();
    await page.getByText(/Your booking has been updated to 4 guests/).waitFor();
  });
}

test('two tabs cannot commit the same thread version in IndexedDB', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const context = await browser.newContext();
  await context.route('https://storage.test/**', route =>
    route.request().resourceType() === 'script'
      ? route.fulfill({ path: '../sdk/typescript/core/dist' + new URL(route.request().url()).pathname })
      : route.fulfill({ contentType: 'text/html', body: '' }),
  );
  const tabs = await Promise.all([context.newPage(), context.newPage()]);
  await Promise.all(tabs.map(tab => tab.goto('https://storage.test/')));
  for (const version of [0, 1]) {
    const saved = await Promise.all(
      tabs.map((tab, i) =>
        tab.evaluate(
          async ({ i, version }) => {
            const { webStorage } = await import('/web.js');
            return webStorage().save('thread', { state: String(i), version, messages: [] }, []);
          },
          { i, version },
        ),
      ),
    );
    assert.equal(saved.filter(Boolean).length, 1);
    const other = tabs[saved.indexOf(false)];
    await other.reload();
    const row = await other.evaluate(async () => (await import('/web.js')).webStorage().load('thread'));
    assert.deepEqual(row, {
      messages: [],
      state: String(saved.indexOf(true)),
      version: version + 1,
    });
  }
});
