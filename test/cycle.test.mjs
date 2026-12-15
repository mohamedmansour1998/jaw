// صورة الدورة: بتتبني من الملفات، وبتتغير بعد كل تسجيل، ومفيش رقم مخترع.
import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { startServer } from '../server.mjs';
import { addFolder } from '../config.mjs';
import { buildCycle, renderCycle, cycleDelta } from '../cycle.mjs';

execFileSync('python3', ['/downloads/desktop-agent/test/make-cycle.py']);
const HOME = '/tmp/cycle-home';
const SRC = '/tmp/cyc';
await rm(HOME, { recursive: true, force: true });
await mkdir(HOME, { recursive: true });

let c1 = await buildCycle([SRC]);
assert.ok(c1.folders.length === 1);
assert.ok(c1.folders[0].flocks.length >= 2, 'لازم يقرا العنابر');
const text = renderCycle(c1);
assert.match(text, /صورة الدورة/);
assert.match(text, /عنبر 1/);
assert.match(text, /مدخل مش مسجّل|مدخل \d/, 'بيقول المدخل أو إنه ناقص');

const flock1 = c1.folders[0].flocks.find((f) => f.id === '1');
assert.equal(flock1.dead.value, 12, 'إجمالي النافق محسوب من الملف');
assert.equal(flock1.latestWeight.age, 28, 'آخر وزن عمره 28');
assert.ok(flock1.placed === null && flock1.missing.includes('عدد الكتاكيت المدخلة'), 'المدخل ناقص وبيتقول');

const app = await startServer({ home: HOME, port: 0, intervalMs: 3600000 });
const { chat, store } = app;
await addFolder(HOME, SRC);
const before = await store.readJson('cycle', null);
assert.equal(before, null, 'مفيش صورة محفوظة قبل أول تسجيل');

const reply = await chat.handle('عنبر 1 نافق 7', new Date('2026-12-15T09:00:00'));
assert.match(reply, /اتسجّل/, reply);
assert.match(reply, /صورة الدورة/, 'الرد لازم يجيب الصورة الجديدة: ' + reply);
const saved = await store.readJson('cycle', null);
assert.ok(saved && saved.at, 'الصورة اتخزنت');

const after = await buildCycle([SRC]);
const delta = cycleDelta(c1, after);
assert.ok(delta.length >= 1, 'لازم يبان فرق بعد التسجيل: ' + JSON.stringify(delta));
assert.ok(delta.some((d) => /النافق/.test(d)), JSON.stringify(delta));

const cmd = await chat.handle('صورة الدورة');
assert.match(cmd, /صورة الدورة/);

const empty = renderCycle(await buildCycle([]));
assert.match(empty, /مفيش فولدرات/);

await app.close();
console.log('cycle.test.mjs: كل الاختبارات نجحت');
