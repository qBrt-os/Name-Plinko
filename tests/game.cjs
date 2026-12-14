// Run with node --test tests/game.cjs and playwright-core available.
// Override the installed browser with PLINKO_BROWSER=chrome if needed.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const { chromium } = require('playwright-core');

test('Pyramid presses the landing slot and plays a score-specific note', async t => {
    const browser = await chromium.launch({ channel: process.env.PLINKO_BROWSER || 'msedge' });
    t.after(() => browser.close());
    const page = await browser.newPage({ offline: true });
    await page.goto(pathToFileURL(resolve(__dirname, '../index.html')).href);
    await page.fill('textarea', 'Alice');
    await page.click('#settings-btn');
    await page.fill('#ball-count', '1');
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
        // Start just above the chosen slot, retaining the actual landing and render loop.
        const step = Pyramid.step;
        Pyramid.step = (entries, ...args) => {
            Object.assign(entries[0].body, {progress: 12.99, rights: window.slot});
            return step(entries, ...args);
        };
        const ramp = AudioParam.prototype.exponentialRampToValueAtTime;
        AudioParam.prototype.exponentialRampToValueAtTime = function (value, end) {
            if (value > 1) window.notes.push(value);
            return ramp.call(this, value, end);
        };
        const translate = CanvasRenderingContext2D.prototype.translate;
        CanvasRenderingContext2D.prototype.translate = function (x, y) {
            if (x === 0 && y !== 0) window.offsets.push(y);
            return translate.call(this, x, y);
        };
    });
    for (const slot of [6, 0, 12]) {
        if (slot === 12) {
            await page.emulateMedia({ reducedMotion: 'reduce' });
            await page.click('#sound-toggle-btn');
        }
        await page.evaluate(i => {
            window.slot = i;
            window.offsets = [];
            window.notes = [];
        }, slot);
        await page.click('#drop-btn');
        await page.waitForSelector('.winner-banner.visible');
        await page.waitForTimeout(350);
        const {notes, offsets} = await page.evaluate(() => ({notes, offsets}));
        if (slot === 12) {
            assert.deepEqual(notes, []);
            assert.deepEqual(offsets, []);
        } else {
            assert.equal(notes[0], slot === 6 ? 196 : 783.99);
            assert.ok(offsets.some(y => y > 0));
            assert.ok(offsets.some(y => y < 0));
        }
        await page.click('#reset-btn');
    }
});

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
    assert.equal(await page.locator('#settings-modal').isVisible(), false);
    await page.click('#settings-btn');
    await page.click('#more-balls');
    await page.click('#custom-counts summary');
    assert.equal(await page.textContent('#ball-total'), '18 balls total');
    await page.fill('[aria-label="Balls for Bob"]', '5');
    await page.keyboard.press('Tab');
    assert.equal(await page.textContent('#ball-total'), '17 balls total');

    await page.keyboard.press('Escape');
    await page.click('#classic-btn');
    await page.reload();
    assert.equal(await page.getAttribute('#classic-btn', 'aria-pressed'), 'true');
    await page.click('#pyramid-btn');
    assert.equal(await page.textContent('#ball-total'), '17 balls total');
    await page.click('#classic-btn');
    await page.click('#settings-btn');
    assert.equal(await page.isVisible('#round-settings'), false);
    await page.keyboard.press('Escape');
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
    assert.equal(await page.evaluate(() => Matter.Composite.allBodies(window.gameEngine.world)
        .filter(body => body.label === 'ball').length), 3);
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
    assert.equal(await page.getAttribute('#classic-btn','aria-pressed'), 'true');
    assert.equal(await page.innerText('#players-count'), '0');
    assert.deepEqual(errors, []);
});

test('Pyramid resolves a tie once, preserves history and excludes the winner', async t => {
    const browser = await chromium.launch({ channel: process.env.PLINKO_BROWSER || 'msedge' });
    t.after(() => browser.close());
    const page = await browser.newPage({ offline: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(pathToFileURL(resolve(__dirname, '../index.html')).href);
    await page.fill('textarea', 'Alice\nBob');
    assert.equal(await page.getAttribute('#pyramid-btn','aria-pressed'), 'true');
    await page.click('#settings-btn');
    assert.equal(await page.isVisible('#round-settings'), true);
    assert.equal(await page.inputValue('#ball-count'), '5');
    await page.keyboard.press('Escape');
    // Force all right turns and choose the second tied player.
    await page.evaluate(() => { Math.random = () => 0.9; });
    await page.click('#drop-btn');
    assert.ok(await page.isDisabled('#classic-btn'));
    assert.equal(await page.locator('#drop-btn.dropping').count(), 1);
    assert.ok(await page.isDisabled('#ball-count'));
    assert.ok(await page.isDisabled('#restore-defaults'));
    await page.waitForSelector('.winner-banner.visible');
    assert.deepEqual(await page.locator('.result-name').allTextContents(), ['Bob']);
    assert.equal(await page.textContent('#winner-name'), 'Bob');
    assert.deepEqual(await page.locator('.ranked .roster-name').allTextContents(), ['Alice', 'Bob']);
    const border = locator => locator.evaluate(el => getComputedStyle(el).borderTopColor);
    assert.equal(await border(page.locator('#winner-banner')), await border(page.locator('.results-list .roster-color-dot')));
    assert.equal(await page.textContent('#ball-total'), '5 balls next drop');
    assert.equal(await page.textContent('.result-row .score'), '250×');
    assert.match(await page.textContent('#winner-label'), /Tie/);
    assert.deepEqual(await page.locator('#landings b').allTextContents(), ['5', '5']);
    assert.equal(await page.locator('#landings button').count(), 0);
    await page.click('#classic-btn');
    assert.equal(await page.locator('#landings > *, .ranked').count(), 0);
    assert.equal(await page.innerText('#results-count'), '1');
    await page.click('#pyramid-btn');
    await page.click('#drop-btn');
    await page.waitForSelector('.winner-banner.visible');
    assert.deepEqual(await page.locator('.result-name').allTextContents(), ['Bob', 'Alice']);
    assert.equal(await border(page.locator('#winner-banner')), await border(page.locator('.ranked .roster-color-dot')));
    assert.deepEqual(await page.locator('.new-result .result-name').allTextContents(), ['Alice']);
    assert.doesNotMatch(await page.textContent('#winner-label'), /Tie/);
    assert.ok(await page.isDisabled('#drop-btn'));
    await page.click('#redo-btn');
    assert.equal(await page.innerText('#results-count'), '1');
    await page.click('#drop-btn');
    assert.equal(await page.locator('#drop-btn').evaluate(btn => getComputedStyle(btn, '::before').animationName), 'none');
    await page.click('#reset-btn');
    assert.equal(await page.locator('#drop-btn.dropping').count(), 0);
    assert.equal(await page.innerText('#results-count'), '0');
    assert.deepEqual(errors, []);
});

test('Pyramid scoring and mode cookie survive board changes', async t => {
    const browser = await chromium.launch({ channel: process.env.PLINKO_BROWSER || 'msedge' });
    t.after(() => browser.close());
    const page = await browser.newPage();
    const origin = 'https://plinko.test';
    await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        return route.fulfill({path: resolve(__dirname, '..', url.pathname.slice(1) || 'index.html')});
    });
    await page.goto(origin);
    assert.equal(await page.getAttribute('#pyramid-btn','aria-pressed'), 'true');
    for (const [button, mode] of [['classic','funnel'], ['pyramid','pyramid']]) {
        await page.click('#' + button + '-btn');
        const cookies = await page.context().cookies(origin);
        const cookie = cookies.find(c => c.name === 'plinko_mode');
        assert.equal(cookie.value, mode);
        assert.ok(cookie.expires > Date.now() / 1000);
        await page.reload();
        assert.equal(await page.getAttribute('#' + button + '-btn','aria-pressed'), 'true');
    }
    await page.fill('textarea', 'Alice\nBob');
    await page.click('#sound-toggle-btn');
    await page.click('#settings-btn');
    assert.equal(await page.inputValue('#scoring'), 'cumulative');
    await page.selectOption('#scoring', 'highest');
    const sliders = { volume: '0', speed: '1', bounciness: '0.4' };
    for (const [id, value] of Object.entries(sliders)) await page.fill('#' + id + '-slider', value);
    const percentages = page.locator('.setting-group label span');
    assert.deepEqual(await percentages.allTextContents(), ['0%', '100%', '40%']);
    await page.fill('#ball-count', '2');
    await page.click('#custom-counts summary');
    await page.fill('[aria-label="Balls for Alice"]', '1');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Escape');
    await page.click('#classic-btn');
    await page.reload();
    assert.ok((await page.context().cookies(origin)).some(c => c.name === 'plinko_settings' && c.expires > Date.now() / 1000));
    assert.equal(await page.getAttribute('#sound-toggle-btn', 'aria-pressed'), 'false');
    assert.equal(await page.inputValue('#scoring'), 'highest');
    for (const [id, value] of Object.entries(sliders)) assert.equal(await page.inputValue('#' + id + '-slider'), value);
    assert.equal(await page.textContent('#ball-total'), '2 balls total');
    await page.click('#pyramid-btn');
    assert.equal(await page.textContent('#ball-total'), '3 balls total');
    // Every ball scores 50. Alice wins the single-score tie, Bob wins on total.
    await page.evaluate(() => { Math.random = () => 0; });
    for (const [mode, name, score] of [['highest','Alice',50],['cumulative','Bob',100]]) {
        await page.click('#settings-btn');
        await page.selectOption('#scoring', mode);
        await page.keyboard.press('Escape');
        await page.click('#drop-btn');
        await page.waitForSelector('.winner-banner.visible');
        assert.deepEqual(await page.locator('.result-name').allTextContents(), [name]);
        assert.equal(await page.textContent('.result-row .score'), score + '×');
        assert.equal(await page.locator('.ranked .roster-name').first().textContent(), name);
        assert.equal(await page.locator('.ranked .score').first().textContent(), score + '×');
        assert.equal(await page.locator('#landings .roster-color-dot:has(b)').textContent(), 'BO2');
        assert.equal(await page.locator('#landings button').count(), 0);
        await page.click('#redo-btn');
        assert.equal(await page.locator('#landings > *, .ranked').count(), 0);
    }
    await page.click('#settings-btn');
    await page.selectOption('#scoring', 'highest');
    await page.click('#restore-defaults');
    assert.deepEqual(await percentages.allTextContents(), ['70%', '60%', '55%']);
    await page.reload();
    assert.deepEqual(await percentages.allTextContents(), ['70%', '60%', '55%']);
    assert.equal(await page.inputValue('#scoring'), 'cumulative');
    assert.equal(await page.textContent('#ball-total'), '10 balls total');
    assert.equal(await page.getAttribute('#sound-toggle-btn', 'aria-pressed'), 'false');
});

test('Only slots with more than three players expand, ordered by hits', async t => {
    const browser = await chromium.launch({ channel: process.env.PLINKO_BROWSER || 'msedge' });
    t.after(() => browser.close());
    const page = await browser.newPage({ offline: true });
    await page.goto(pathToFileURL(resolve(__dirname, '../index.html')).href);
    await page.fill('textarea', 'Alice\nBob\nCharlie\nDiana');
    await page.click('#settings-btn');
    await page.fill('#ball-count', '4');
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
        const step = Pyramid.step;
        Pyramid.step = (entries, ...args) => {
            entries.forEach(({body}, i) => {
                body.progress = 13;
                body.rights = Math.floor(i / 4) < [1, 4, 2, 3][i % 4] ? 5 : 6;
            });
            return step(entries, ...args);
        };
        Math.random = () => 0;
    });
    await page.click('#drop-btn');
    await page.waitForSelector('.winner-banner.visible');
    assert.deepEqual(await page.locator('#landings > div .roster-color-dot').allTextContents(), ['AL3', 'CH2', 'DI']);
    const slot = page.locator('#landings button');
    assert.deepEqual(await slot.locator('.roster-color-dot').allTextContents(), ['BO4', 'DI3', 'CH2']);
    const bottoms = await page.locator('#landings .roster-color-dot:last-child').evaluateAll(
        dots => dots.map(dot => dot.getBoundingClientRect().bottom));
    assert.ok(Math.abs(bottoms[0] - bottoms[1]) < 1);
    await slot.click();
    assert.deepEqual(await page.locator('#slot-players .roster-name').allTextContents(), ['Bob', 'Diana', 'Charlie', 'Alice']);
});
