import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { parseLogInstruction, planLog, executeLog } from '../logger.mjs';

import { execFileSync as ex } from 'node:child_process';
ex('python3', ['/downloads/desktop-agent/test/make-lg.py']);
const D = '/tmp/lg';
const now = new Date(2026, 11, 15, 9, 0, 0);
const P = (t) => parseLogInstruction(t, now);

// تحليل الجمل
let p = P('عنبر 1 نافق 7');
assert.deepEqual([p.ok, p.kind, p.value, p.flockText, p.dateDefaulted], [true, 'mortality', 7, '1', true]);
p = P('feed today 120 kg'); assert.deepEqual([p.kind, p.value, p.unit, p.dateISO, p.dateDefaulted], ['feed', 120, 'kg', '2026-12-15', false]);
p = P('العلف النهارده ١٢٠ كيلو'); assert.deepEqual([p.kind, p.value, p.unit], ['feed', 120, 'kg']);
p = P('barn 1 got vitamin X today'); assert.deepEqual([p.kind, p.product, p.flockText], ['medication', 'vitamin X', '1']);
p = P('نافق امبارح 4'); assert.equal(p.dateISO, '2026-12-14');
assert.equal(P('إزيك').ok, false);
assert.equal(P('نافق 3 وعلف 100').ok, false);

// العنبر 1 والعنبر 2 في نفس الجدول + ملف csv فيه نافق = أكتر من جدول فبيسأل
let plan = await planLog([D], P('نافق 7 النهارده'));
assert.equal(plan.status, 'ask'); assert.ok(plan.options.length >= 2, 'أكتر من جدول لازم يسأل');
plan = await planLog([D], P('عنبر 1 نافق 7 النهارده'));
assert.equal(plan.status, 'ready'); assert.equal(plan.plan.candidate.rel, 'records.xlsx');
// عنبر B مش موجود
plan = await planLog([D], P('عنبر Z نافق 1 النهارده'));
assert.equal(plan.status, 'ask'); assert.match(plan.question, /مالقيتش عنبر/);
// علف: جدول واحد بس فيه علف، والعنبر 1 موجود
plan = await planLog([D], P('عنبر 1 علف 120 كجم النهارده'));
assert.equal(plan.status, 'ready'); assert.equal(plan.plan.candidate.rel, 'records.xlsx');
// من غير عنبر والجدول فيه عنبرين: بيسأل
plan = await planLog([D], P('علف 120 كجم النهارده')); assert.equal(plan.status, 'ask');
// دواء: مفيش غير العمود في records.xlsx
plan = await planLog([D], P('عنبر 1 فيتامين X النهارده')); assert.equal(plan.status, 'ready');

const snapshot = async () => Object.fromEntries(await Promise.all(['records.xlsx', 'other/csvonly.csv', 'other/totals.xlsx'].map(async (f) => [f, (await readFile(`${D}/${f}`)).toString('base64')])));
const s0 = await snapshot();

// كتابة xlsx حقيقية
plan = await planLog([D], P('عنبر 1 علف 120 كجم النهارده'));
let r = await executeLog([D], plan.plan);
assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.row, 5);
console.log(JSON.stringify({ wrote: r.file, sheet: r.sheet, row: r.row, cells: r.cells, backup: r.backup }));
const bak = (await readdir(`${D}/_backup`));
assert.equal(bak.length, 1);
assert.equal((await readFile(r.backup)).toString('base64'), s0['records.xlsx'], 'النسخة الاحتياطية = الأصل');

// تحقق مستقل بـopenpyxl: الخلايا القديمة زي ما هي والصف الجديد صح
const py = `
import openpyxl, json, datetime
wb=openpyxl.load_workbook('${D}/records.xlsx'); ws=wb['يومي']
rows=[[c.value for c in r] for r in ws.iter_rows()]
print(json.dumps(rows, default=str, ensure_ascii=False))
print(ws['A5'].number_format)
`;
const out = execFileSync('python3', ['-c', py]).toString().split('\n');
const rows = JSON.parse(out[0]);
assert.deepEqual(rows[0], ['التاريخ', 'العنبر', 'النافق', 'العلف كجم', 'الدواء']);
assert.deepEqual(rows[1].slice(1, 4), ['1', 3, 100]); assert.deepEqual(rows[3].slice(1, 4), ['2', 5, 90]);
assert.deepEqual(rows[4], ['2026-12-15 00:00:00', '1', null, 120, null]);
assert.equal(out[1], 'yyyy-mm-dd');
// LibreOffice يفتحه ويحوّله من غير خطأ
execFileSync('soffice', ['--headless', '--convert-to', 'csv', '--outdir', '/tmp/lg-out', `${D}/records.xlsx`], { stdio: 'pipe', timeout: 60000 });
const csv = (await readFile('/tmp/lg-out/records.csv', 'utf8')).trim().split('\n');
assert.equal(csv.length, 5); assert.match(csv[4], /120/);

// تكرار: نفس التاريخ والعنبر والعلف → بيتنبّه
plan = await planLog([D], P('عنبر 1 علف 50 كجم النهارده'));
assert.equal(plan.status, 'ready'); assert.equal(plan.plan.duplicateRow, 5);

// csv
const csvPlan = await planLog(['/tmp/lg/other'], P('عنبر A نافق 7 النهارده'));
assert.equal(csvPlan.status, 'ready');
r = await executeLog(['/tmp/lg/other'], csvPlan.plan);
assert.equal(r.ok, true, JSON.stringify(r));
assert.equal((await readFile(`${D}/other/csvonly.csv`, 'utf8')), 'التاريخ,العنبر,النافق\n2026-12-01,A,4\n2026-12-15,A,7\n');

// آخر صف فيه معادلة → رفض، والملف ما اتغيّرش
const tp = await planLog(['/tmp/lg/other'], P('نافق 2 النهارده'));
assert.equal(tp.status, 'ask'); // csvonly وtotals الاتنين ينفعوا
const before = (await readFile(`${D}/other/totals.xlsx`)).toString('base64');
const cand = tp.candidates.find((x) => x.rel === 'totals.xlsx');
const rr = await planLog(['/tmp/lg/other'], P('نافق 2 النهارده'));
const planTot = { candidate: cand, cells: [{ col: 0, kind: 'date', value: '2026-12-15' }, { col: 1, kind: 'number', value: 2 }], notes: [] };
const refused = await executeLog(['/tmp/lg/other'], planTot);
assert.equal(refused.ok, false); assert.match(refused.refused, /معادلات/);
assert.equal((await readFile(`${D}/other/totals.xlsx`)).toString('base64'), before);

// مسار برّه الفولدر المسموح
await assert.rejects(() => executeLog(['/tmp/lg/other'], { ...plan.plan }), /برّه الفولدرات/);
console.log('LOGGER OK');
