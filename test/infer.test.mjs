import assert from 'node:assert/strict';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { analyzeFolder, renderReport } from '../analyst.mjs';

const D = '/tmp/inf';
await rm(D, { recursive: true, force: true });
await mkdir(D, { recursive: true });

// مزرعة 1: عناوين مالهاش معنى (x1..x5). القيم محسوبة هنا بالإيد، مش من الكود اللي بيتجرب.
const days = 35;
const cumDead = [], cumFeed = [], weight = [], noise = [];
let dead = 0, feed = 0;
for (let i = 1; i <= days; i++) {
    dead += i % 3 === 0 ? 2 : 1;       // يومي 1 أو 2
    feed += 40 + i * 6;                // يومي 46..250 كجم
    cumDead.push(dead); cumFeed.push(feed);
    weight.push(40 + i * 60);          // 100..2140 جم
    noise.push(((i * 37) % 23) + 5);   // أرقام بتتذبذب من غير معنى واضح
}
const rows = ['x1,x2,x3,x4,x5'];
for (let i = 0; i < days; i++) rows.push(`${i + 1},${cumDead[i]},${cumFeed[i]},${weight[i]},${noise[i]}`);
await writeFile(`${D}/farm1.csv`, rows.join('\n') + '\n', 'utf8');

const a = await analyzeFolder(D);
const fl = a.flocks[0];
const text = renderReport(a);
console.log(a.readings.join('\n'));
const readingFor = (letter, kind) => a.readings.some((r) => r.includes(`عمود ${letter}`) && r.includes(kind));
assert.ok(readingFor('A', 'عمر'), 'age');
assert.ok(readingFor('B', 'نافق تراكمي'), 'cum dead');
assert.ok(readingFor('C', 'علف تراكمي'), 'cum feed');
assert.ok(readingFor('D', 'وزن'), 'weight');
assert.ok(a.readings.some((r) => r.includes('وحدة الوزن') && r.includes('جم')), 'unit inferred and declared');
assert.ok(a.unresolvedCols.some((u) => u.includes('عمود E')), 'noise column left unresolved, said once');
// النافق بالأسبوع من فرق التراكمي: أسبوع k = cum[7k-1] - cum[7(k-1)-1]
const week = (k) => cumDead[Math.min(7 * k, days) - 1] - (k === 1 ? 0 : cumDead[7 * (k - 1) - 1]);
// العمر يبدأ من 1: الأسبوع = ⌊age/7⌋+1، فأيام 1..6 أسبوع 1، 7..13 أسبوع 2 ... نحسبها مباشرة
const expectedWeeks = new Map();
let prev = 0;
for (let i = 1; i <= days; i++) { const d = cumDead[i - 1] - prev; prev = cumDead[i - 1]; const w = Math.floor(i / 7) + 1; expectedWeeks.set(w, (expectedWeeks.get(w) || 0) + d); }
assert.deepEqual(fl.metrics.mortalityByWeek.map((x) => [x.week, x.dead]), [...expectedWeeks.entries()].sort((x, y) => x[0] - y[0]));
assert.equal(fl.metrics.totalDead.value, cumDead[days - 1]);
// الوزن عند آخر عمر = 2140 جم، ومفيش FCR لأن عدد المدخل مش موجود (مش مفترض)
const last = fl.metrics.weights.at(-1);
assert.equal(last.age, 35); assert.equal(last.mean, 40 + 35 * 60); assert.equal(last.unit, 'g'); assert.equal(last.unitInferred, true);
assert.equal(fl.metrics.fcr, undefined);
assert.ok(fl.missing.includes('عدد الكتاكيت المدخلة'));
assert.match(text, /وحدة مستنتجة/);
assert.match(text, /قراءات استنتجتها/);

// تصحيح: «العمود E هو العلف» محفوظ كـoverride، فبيدخل في الحساب وبيتعلّم إنه من إجابته
const b = await analyzeFolder(D, { overrides: { 'farm1.csv|farm1.csv|4': 'feed' } });
assert.ok(b.readings.some((r) => r.includes('من إجابتك السابقة')));
assert.ok(!b.unresolvedCols.some((u) => u.includes('عمود E')));

// ربط الملفات: ملف من غير عنبر بيتربط بالعنبر اللي تواريخه بتتداخل معاه بس
await rm(D, { recursive: true, force: true }); await mkdir(D, { recursive: true });
const A = ['تاريخ,عنبر,النافق'];
for (let d = 1; d <= 10; d++) A.push(`2026-01-${String(d).padStart(2, '0')},1,${d % 3}`);
for (let d = 1; d <= 10; d++) A.push(`2026-02-${String(d).padStart(2, '0')},2,${d % 2}`);
await writeFile(`${D}/dead.csv`, A.join('\n') + '\n', 'utf8');
const B = ['تاريخ,العلف كجم'];
for (let d = 3; d <= 8; d++) B.push(`2026-01-${String(d).padStart(2, '0')},${100 + d}`);
await writeFile(`${D}/feed-nobarn.csv`, B.join('\n') + '\n', 'utf8');
const c = await analyzeFolder(D);
assert.equal(c.flocks.length, 2);
assert.ok(c.readings.some((r) => r.includes('اتربطت بالعنبر 1')), c.readings.join('|'));
// مفيش تداخل مع أي عنبر → مش بيتربط
await writeFile(`${D}/feed-nobarn.csv`, 'تاريخ,العلف كجم\n2026-05-01,100\n2026-05-02,101\n', 'utf8');
const e = await analyzeFolder(D);
assert.ok(e.flocks.some((x) => x.id === 'غير محدد'));
assert.ok(e.readings.some((r) => r.includes('مربطتهاش')));
console.log('INFER OK');

// حفظ الإجابة من المحادثة
import { startServer } from '../server.mjs';
import { loadRoleOverrides } from '../chat.mjs';
import { addFolder } from '../config.mjs';
await rm(D, { recursive: true, force: true }); await mkdir(D, { recursive: true });
await writeFile(`${D}/farm1.csv`, rows.join('\n') + '\n', 'utf8');
const H = '/tmp/inf-home'; await rm(H, { recursive: true, force: true }); await mkdir(H, { recursive: true });
await addFolder(H, D);
const app = await startServer({ home: H, port: 0, executors: {} });
const reply = await app.chat.handle('العمود E في farm1.csv هو العلف');
assert.match(reply, /اتسجّل/);
const ov = await loadRoleOverrides(H);
assert.deepEqual(ov, { 'farm1.csv|farm1.csv|4': 'feed' });
const g = await analyzeFolder(D, { overrides: ov });
assert.ok(!g.unresolvedCols.some((u) => u.includes('عمود E')));
await app.close();
console.log('REMEMBER OK');
