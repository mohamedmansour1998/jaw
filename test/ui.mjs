import { mkdir, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';
import { startServer } from '../server.mjs';

execFileSync('python3', ['/downloads/desktop-agent/test/make-lg.py']);
const HOME = '/tmp/mansour-ui';
await rm(HOME, { recursive: true, force: true });
await mkdir(HOME, { recursive: true });
const app = await startServer({ home: HOME, port: 0, executors: { open: async () => 'x', shutdown: async () => 'x', prepareReport: async () => 'x' } });
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome-stable', headless: true, args: ['--no-sandbox', '--disable-gpu'] });
const out = {};
try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1100, height: 700 });
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto(app.url);
    await page.waitForFunction(() => window.__ready);
    out.title = await page.title();
    out.firstScreenVisible = await page.$eval('#folders', (e) => !e.hidden);
    await page.screenshot({ path: '/downloads/mansour-1-folders.png' });
    await page.type('#path', 'relative/path');
    await page.click('#add');
    await page.waitForFunction(() => document.querySelector('#ferr').textContent.length > 0);
    out.badPathError = await page.$eval('#ferr', (e) => e.textContent);
    await page.$eval('#path', (e) => (e.value = ''));
    await page.type('#path', '/tmp/lg');
    await page.click('#add');
    await page.waitForFunction(() => document.querySelectorAll('#flist .f').length === 1);
    await page.click('#done');
    await page.waitForFunction(() => !document.querySelector('#app').hidden);
    for (const msg of ['عنبر 1 علف 120 كجم النهارده', 'شغّل القرآن الساعة 6']) {
        await page.type('#txt', msg);
        await page.keyboard.press('Enter');
        await page.waitForFunction((n) => document.querySelectorAll('.m').length >= n, {}, msg.startsWith('عنبر') ? 2 : 4);
    }
    await new Promise((r) => setTimeout(r, 300));
    await page.screenshot({ path: '/downloads/mansour-2-chat.png' });
    out.messages = await page.$$eval('.m', (els) => els.map((e) => e.textContent.slice(0, 90)));
    out.errs = errs;
    // بعد إعادة تحميل الصفحة: القايمة والمحادثة باقيين
    await page.reload();
    await page.waitForFunction(() => window.__ready);
    out.afterReload = { folders: await page.$$eval('#sf .it', (e) => e.length), msgs: await page.$$eval('.m', (e) => e.length), chatVisible: await page.$eval('#app', (e) => !e.hidden) };
    // طلب من غير توكن / بـHost غريب
    const bad = await fetch(app.url + 'api/state');
    out.noTokenStatus = bad.status;
    const badHost = await fetch(app.url + 'api/state', { headers: { host: 'evil.com:80', 'x-token': app.token } }).catch((e) => ({ status: 'err' }));
    out.badHostStatus = badHost.status;
} finally {
    await browser.close();
    await app.close();
}
console.log(JSON.stringify(out, null, 1));
