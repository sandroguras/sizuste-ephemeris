// SPDX-License-Identifier: GPL-3.0-only
import { chromium } from 'playwright-core';

import { readFileSync } from 'node:fs';
import { positionTT } from '../index.mjs';
import assert from 'node:assert/strict';
const browser = await chromium.launch({ channel: 'chrome' });
try {
	for (const width of [1440, 1280, 960, 768, 390, 320]) {
		const p = await browser.newPage({ viewport: { width, height: 820 }, reducedMotion: 'reduce' });
		const errors = [];
		p.on('pageerror', (e) => errors.push(e));
		p.on('request', (r) => {
			if (r.url().startsWith('http')) errors.push(r.url());
		});
		await p.goto(new URL('index.html', import.meta.url).href);
		await p.evaluate(() => document.fonts.ready);
		assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
		assert.ok(!/[\u10A0-\u10FF]|Georgian/i.test(await p.locator('body').innerText()));
		assert.equal(await p.locator('h1').innerText(), 'Sizuste');
		const comet = readFileSync(new URL('letters/comet.svg', import.meta.url), 'utf8').trim();
		assert.equal(decodeURIComponent((await p.getAttribute('link[rel=icon]', 'href')).split(',')[1]), comet);
		assert.ok(
			await p
				.locator('.brand svg')
				.evaluate(
					(svg, source) =>
						svg.innerHTML.trim() ===
						new DOMParser().parseFromString(source, 'text/html').querySelector('svg').innerHTML.trim(),
					comet
				)
		);
		await p.locator('#key button').nth(8).focus();
		await p.keyboard.press('Enter');
		assert.match(await p.innerText('#readout'), /Neptune/);
		for (const date of ['2027-12-31', '2027-01-01']) {
			await p.fill('#date', date);
			await p.locator('#date').press('Tab');
			assert.equal(await p.locator('#rows tr').count(), 10);
		}
		if (width === 1280) {
			const [file] = await Promise.all([p.waitForEvent('download'), p.click('#csvYear')]);
			const lines = readFileSync(await file.path(), 'utf8')
				.trim()
				.split(/\r?\n/)
				.slice(1);
			assert.equal(lines.length, 3650);
			lines.forEach((row, i) => {
				const [date, , jd, , ...fields] = row.split(',');
				const tt = 2440587.5 + Date.parse(date) / 86400000;
				assert.equal(Number(jd), tt);
				const pos = positionTT(tt, i % 10);
				for (const [k, key] of ['lon', 'lat', 'speed', 'distance'].entries())
					assert.ok(Math.abs(pos[key] - Number(fields[k])) < 1e-9);
			});
		}
		assert.deepEqual(errors, []);
		console.log(width, 'passed');
		await p.close();
	}
} finally {
	await browser.close();
}
