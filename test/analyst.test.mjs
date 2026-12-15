// اختبار المحلل على ملفات صناعية، والقيم المتوقعة محسوبة بالإيد وبشكل مستقل عن الكود.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { analyzeFolder, renderReport } from '../analyst.mjs';
import { makeXlsx } from './zipbuild.mjs';

const D = '/tmp/analyst-fixtures';
await rm(D, { recursive: true, force: true });
await mkdir(D + '/sub', { recursive: true });
const w = (p, t) => writeFile(`${D}/${p}`, t, 'utf8');

await w('placement.csv', 'قطيع,عدد الكتاكيت,تاريخ الدخول\nA,1000,2026-01-01\n');
// A عمر 7: 180,200,220 (mean 200, sd 20, cv 10%). عمر 28: 1000..1400 (mean 1200, sd sqrt(25000)=158.1139, cv 13.1762%)
await w('weights.csv', 'قطيع,العمر,الوزن (جم)\nA,7,180\nA,7,200\nA,7,220\nA,28,1000\nA,28,1100\nA,28,1200\nA,28,1300\nA,28,1400\nB,28,1500\nB,28,1700\n');
// نافق: أسبوع1 = 2+3 = 5، أسبوع2 = 4، أسبوع3 = 1، أسبوع4 = 5. المجموع 15
await w('sub/mortality.csv', 'قطيع,العمر,النافق\nA,3,2\nA,5,3\nA,9,4\nA,20,1\nA,27,5\n');
await w('standard-hubbard.csv', 'العمر,الوزن (جم)\n7,190\n28,1250\n');
await w('prices.csv', 'قطيع,العمر,سعر\nA,7,12\n');
await w('notes.csv', 'ملاحظة,كاتب\nكل شيء تمام,سيد\n');
await w('broken.xlsx', 'not a zip');
await w('vaccines.csv', 'قطيع,العمر,تحصين\nA,7,لاسوتا\n');
// علف: 200+500+1500 = 2200 كجم، تكلفة 1000+2500+7500 = 11000
await writeFile(`${D}/feed.xlsx`, makeXlsx([{ name: 'علف', rows: [['قطيع', 'العمر', 'كمية العلف كجم', 'تكلفة العلف'], ['A', 7, 200, 1000], ['A', 14, 500, 2500], ['A', 28, 1500, 7500]] }]));

const a = await analyzeFolder(D);
const A = a.flocks.find((x) => x.id === 'A');
const B = a.flocks.find((x) => x.id === 'B');
const near = (x, y, t = 1e-3) => assert.ok(Math.abs(x - y) <= t, `${x} vs ${y}`);

const w28 = A.metrics.weights.find((x) => x.age === 28);
near(w28.mean, 1200, 1e-9); near(w28.sd, 158.1139, 1e-3); near(w28.cvPct, 13.1762, 1e-3); assert.equal(w28.n, 5);
near(A.metrics.weights.find((x) => x.age === 7).cvPct, 10, 1e-9);
assert.deepEqual(A.metrics.mortalityByWeek.map((x) => [x.week, x.dead]), [[1, 5], [2, 4], [3, 1], [4, 5]]);
near(A.metrics.mortalityByWeek[0].pct, 0.5, 1e-9);
near(A.metrics.totalMortalityPct.value, 1.5, 1e-9);
// 985 طائر حي × 1.2 كجم = 1182 كجم
near(A.metrics.liveKg.value, 1182, 1e-9);
near(A.metrics.fcr.value, 2200 / 1182, 1e-9);
near(A.metrics.costPerKg.value, 11000 / 1182, 1e-9);
const g28 = A.metrics.standardGap.find((x) => x.age === 28);
near(g28.diffG, -50, 1e-9); near(g28.diffPct, -4, 1e-9);
near(A.metrics.standardGap.find((x) => x.age === 7).diffG, 10, 1e-9);
assert.equal(A.metrics.medicationRecords.count, 1);
// القطيع B: مفيش مدخل ولا نافق ولا علف، فمفيش FCR ولا تكلفة، وكله متقال إنه ناقص
assert.equal(B.metrics.fcr, undefined); assert.equal(B.metrics.costPerKg, undefined);
for (const m of ['عدد الكتاكيت المدخلة', 'سجل النافق', 'سجل العلف']) assert.ok(B.missing.includes(m), m);
near(B.metrics.weights[0].mean, 1600, 1e-9);
// ملفات غير مفهومة
assert.ok(a.skipped.some((s) => s.file === 'broken.xlsx'));
assert.ok(a.unclassified.some((s) => s.includes('notes.csv')));
assert.ok(a.ambiguousPrice.length === 1);
const report = renderReport(a);
assert.match(report, /مقارنة|المعيار/);
assert.match(report, /FCR عند عمر 28: 1\.861/);
assert.ok(!/undefined|NaN/.test(report), 'مفيش undefined/NaN في التقرير');

// من غير ملف معيار
await rm(`${D}/standard-hubbard.csv`);
const b = await analyzeFolder(D);
assert.equal(b.flocks.find((x) => x.id === 'A').metrics.standardGap, 'unavailable');
assert.match(renderReport(b), /المعيار \(هبرد\) مش موجود/);

console.log(report);
console.log('\nOK');
