// Run with node --test tests/game.cjs and playwright-core available.
// Override the installed browser with PLINKO_BROWSER=chrome if needed.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const { chromium } = require('playwright-core');

test('offline round, simultaneous finish, undo and reset', async t => {
    const browser = await chromium.launch({ channel: process.env.PLINKO_BROWSER || 'msedge' });
    t.after(() => browser.close());
    const page = await browser.newPage({ offline: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(pathToFileURL(resolve(__dirname, '../index.html')).href);
    await page.fill('textarea', 'Alice\nBob\nCharlie');
    await page.reload();
    assert.equal(await page.innerText('#players-count'), '3');

    for (const [width, height] of [[1280, 800], [390, 844], [320, 568], [844, 390]]) {
        await page.setViewportSize({ width, height });
        await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
        const board = await page.locator('canvas').boundingBox();
        assert.ok(board.width > 200 && board.x >= 0 && board.x + board.width <= width);
        assert.ok(await page.locator('aside').evaluate(e => e.scrollWidth <= e.clientWidth));
    }

    await page.click('#settings-btn');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('dialog').isVisible(), false);

    // Capture the real physics world and deliver two contacts in one event.
    await page.evaluate(() => {
        const update = Matter.Engine.update;
        window.steps = 0;
        Matter.Engine.update = function (engine, ...args) {
            window.gameEngine = engine;
            window.steps++;
            return update(engine, ...args);
        };
    });
    await page.click('#drop-btn');
    await page.waitForFunction(() => window.gameEngine);
    await page.evaluate(() => {
        const bodies = Matter.Composite.allBodies(window.gameEngine.world);
        const exit = bodies.find(body => body.label === 'exit');
        const balls = bodies.filter(body => body.label === 'ball');
        const pairs = balls.slice(0, 2).map(bodyA => ({ bodyA, bodyB: exit }));
        Matter.Events.trigger(window.gameEngine, 'collisionStart', { pairs });
    });
    assert.equal(await page.innerText('#results-count'), '1');
    assert.ok(await page.locator('textarea').evaluate(e => e.readOnly));
    await page.click('#redo-btn');
    assert.equal(await page.innerText('#results-count'), '0');
    await page.click('#drop-btn');
    await page.click('#reset-btn');
    const steps = await page.evaluate(() => window.steps);
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => window.steps), steps);
    await page.click('#clear-list-btn');
    await page.reload();
    assert.equal(await page.innerText('#players-count'), '0');
    assert.deepEqual(errors, []);
});
