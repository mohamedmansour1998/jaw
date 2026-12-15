import assert from 'node:assert/strict';
import { mkdir, rm, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { startServer } from '../server.mjs';
import { addFolder } from '../config.mjs';
import { parseWhen } from '../chat.mjs';
import { Scheduler, Store } from '../scheduler.mjs';

execFileSync('python3', ['/downloads/desktop-agent/test/make-lg.py']);
const HOME = '/tmp/mansour-home';
await rm(HOME, { recursive: true, force: true });
await mkdir(HOME, { recursive: true });
let clock = new Date(2026, 11, 15, 5, 0, 0).getTime();
const at = (h, m = 0, s = 0, d = 15) => new Date(2026, 11, d, h, m, s).getTime();
const calls = [];
const executors = {
    open: async (t) => { calls.push(['open', t]); return 'فتحت ' + t; },
    shutdown: async () => { calls.push(['shutdown']); return 'عدّ 60 ثانية'; },
    prepareReport: async (task) => { calls.push(['report', task.action.recipient]); return 'مسودة جاهزة'; }
};

// parseWhen
let w = parseWhen('الساعة 6', clock); assert.ok(w.ask && /صباحًا ولا مساءً/.test(w.ask));
w = parseWhen('الساعة 6 الصبح', clock); assert.equal(w.dueAt, at(6)); 
w = parseWhen('الساعة 3 العصر', clock); assert.equal(w.dueAt, at(15));
w = parseWhen('15:00', clock); assert.equal(w.dueAt, at(15));
w = parseWhen('الساعة 11 مساءً', clock); assert.equal(w.dueAt, at(23));
w = parseWhen('بعد 10 دقايق', clock); assert.equal(w.dueAt, clock + 600000);
w = parseWhen('الساعة 4 الصبح', clock); assert.ok(w.ask && /عدّت/.test(w.ask), 'وقت عدّى = سؤال');
w = parseWhen('الساعة 4 الصبح بكرة', clock); assert.equal(w.dueAt, at(4, 0, 0, 16));
w = parseWhen('كل يوم الساعة 6 الصبح', clock); assert.equal(w.recurrence, 'daily');

const app = await startServer({ home: HOME, port: 0, executors, now: () => clock, intervalMs: 3600000 });
const { chat, scheduler, store } = app;
const tick = async (t) => { clock = t; await scheduler.tick(); };
await addFolder(HOME, '/tmp/lg');

// القرآن: بيسأل عن المصدر، مبيخترعش
let r = await chat.handle('شغّل القرآن الساعة 6 الصبح', new Date(clock));
assert.match(r, /رابط|مسار/); assert.equal((await scheduler.tasks()).length, 0);
r = await chat.handle('https://example.com/quran-audio', new Date(clock));
assert.match(r, /جدولت/); assert.equal((await scheduler.tasks()).length, 1);
await tick(at(6, 0, 20));
assert.deepEqual(calls.pop(), ['open', 'https://example.com/quran-audio']);

// إغلاق الجهاز: لازم تأكيد
r = await chat.handle('اقفل الجهاز الساعة 11 مساءً', new Date(clock));
assert.match(r, /أكد/);
await tick(at(23, 0, 10)); // من غير تأكيد
assert.equal(calls.length, 0);
let hist = await scheduler.history(50);
assert.ok(hist.some((h) => h.event === 'not-run' && /ماتأكدتش/.test(h.reason)));
// تاني: متأكدة وفي ميعادها
clock = at(7);
await chat.handle('اقفل الجهاز الساعة 11 مساءً', new Date(clock));
r = await chat.handle('أكد', new Date(clock)); assert.match(r, /اتأكدت/);
await tick(at(23, 0, 30));
assert.deepEqual(calls.pop(), ['shutdown']);
// متأكدة بس الجهاز كان نايم: فاتت ومتنفذتش
clock = at(8);
await chat.handle('اقفل الجهاز الساعة 11 مساءً', new Date(clock));
await chat.handle('أكد', new Date(clock));
await tick(at(23, 20));
assert.equal(calls.length, 0, 'الإغلاق ماينفذش متأخر');
hist = await scheduler.history(80);
assert.ok(hist.some((h) => h.event === 'missed' && /فاتت/.test(h.reason)));
assert.ok(hist.some((h) => h.event === 'gap'), 'فجوة الجهاز اتسجلت');

// تقرير: مسودة بس
clock = at(9);
await chat.handle('ابعت التقرير لجروب العمل الساعة 3 العصر', new Date(clock));
await tick(at(15, 0, 40));
assert.deepEqual(calls.pop(), ['report', 'جروب العمل']);

// تسجيل من المحادثة
clock = at(16);
r = await chat.handle('عنبر 1 علف 120 كجم النهارده', new Date(clock));
assert.match(r, /اتسجّل/); assert.match(r, /records\.xlsx/); assert.match(r, /الصف 5/); assert.match(r, /نسخة احتياطية/);
r = await chat.handle('عنبر 1 علف 50 كجم النهارده', new Date(clock));
assert.match(r, /بنفس التاريخ/);
r = await chat.handle('لا', new Date(clock)); assert.match(r, /ماكتبتش/);
r = await chat.handle('نافق 7', new Date(clock)); // أكتر من جدول: سؤال
assert.match(r, /\n1\)/);
r = await chat.handle('2', new Date(clock)); console.log('PICK->', r.split('\n')[0]);

// الاستمرارية بعد إعادة التشغيل
await app.close();
const s2 = new Store(HOME); const sch2 = new Scheduler({ store: s2, executors });
assert.ok((await sch2.tasks()).length >= 4);
assert.ok((await s2.readLines('chat', 500)).length > 10);
assert.ok((await sch2.history(100)).length > 5);
const apr = await s2.readJson('approvals', []); assert.equal(apr.length, 0); // الـfake executor ما ضافش مسودة
console.log('CHAT OK');
