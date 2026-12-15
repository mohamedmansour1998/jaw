// محلل دورة الدواجن: بيقرا ملفات الفولدر، بيبني صورة لكل قطيع، وبيطلّع تقرير عربي.
// قواعد مطلقة: كل رقم له مصدر (ملف/ورقة/خلية)، أي مدخل ناقص بيتقال إنه ناقص ومش بيتخمّن،
// والمعيار (هبرد) مش مدمج في التطبيق: لازم ملف معيار من صاحب المزرعة جوه الفولدر.
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, basename } from 'node:path';
import { readSpreadsheet } from './lib/sheet/index.js';
import { normalizeDigits, parseNumber } from './lib/sheet/analyze.js';

const MAX_FILES = 300;
const SKIP_DIRS = new Set(['node_modules', 'profile', 'runs', 'pending', '.git']);

const ROLE_TESTS = [
    ['placeDate', /(تاريخ\s*الدخول|placement\s*date|in\s*date|set\s*date)/i],
    ['placed', /(المدخل|الكتاكيت\s*المدخلة|عدد\s*الكتاكيت|placed|initial|chicks\s*placed)/i],
    ['cost', /(تكلفة|تكلفه|cost|إجمالي|اجمالي|total)/i],
    ['price', /(سعر|ثمن|price)/i],
    ['date', /(تاريخ|date)/i],
    ['age', /(عمر|age|يوم\s*رقم|\bday\b)/i],
    ['flock', /(flock|house|batch|عنبر|دفعة|قطيع)/i],
    ['weight', /(وزن|weight|\bbw\b)/i],
    ['dead', /(نافق|نفوق|وفيات|dead|mortality)/i],
    ['feed', /(علف|feed)/i],
    ['fcr', /(fcr|معامل\s*التحويل)/i],
    ['med', /(دواء|أدوية|ادوية|medic|vaccin|تحصين|لقاح)/i]
];

export function colLetter(i) {
    let s = '';
    let n = i + 1;
    while (n > 0) {
        s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
        n = Math.floor((n - 1) / 26);
    }
    return s;
}

export function roleOf(header) {
    const h = normalizeDigits(String(header)).trim();
    for (const [role, re] of ROLE_TESTS) if (re.test(h)) return role;
    return null;
}

export function unitOf(header) {
    if (/(كجم|كيلو|kg)/i.test(header)) return 'kg';
    if (/(جم|جرام|\bg\b|gram)/i.test(header)) return 'g';
    return null;
}

export function parseDate(cell) {
    if (!cell || cell.kind === 'blank') return null;
    if (cell.kind === 'date') return String(cell.text).slice(0, 10);
    const t = normalizeDigits(String(cell.text)).trim();
    let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
    let y, mo, d;
    if (m) {
        y = +m[1];
        mo = +m[2];
        d = +m[3];
    } else {
        m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
        if (!m) return null;
        const a = +m[1];
        const b = +m[2];
        y = +m[3];
        if (a > 12 && b <= 12) {
            d = a;
            mo = b;
        } else if (b > 12 && a <= 12) {
            d = b;
            mo = a;
        } else return null; // يوم/شهر ولا شهر/يوم؟ مش مؤكد، فمش بنخمّن
    }
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return dt.toISOString().slice(0, 10);
}

function daysBetween(a, b) {
    return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

function numOf(cell) {
    if (!cell || cell.kind === 'blank') return { blank: true, v: null };
    if (cell.kind === 'number') return { blank: false, v: Number(cell.value) };
    if (cell.kind === 'bool' || cell.kind === 'date') return { blank: false, v: null };
    if (String(cell.text).trim() === '') return { blank: true, v: null };
    return { blank: false, v: parseNumber(String(cell.text)) };
}

async function walk(dir, root, out) {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const e of entries) {
        if (out.length >= MAX_FILES) return;
        const full = join(dir, e.name);
        if (e.isDirectory()) {
            if (!SKIP_DIRS.has(e.name)) await walk(full, root, out);
        } else if (/\.(csv|tsv|xlsx|xlsm)$/i.test(e.name) && !e.name.startsWith('~$')) out.push(full);
    }
}

const f = (n, d = 2) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : Number(n.toFixed(d)).toString());

export function refsSummary(refs) {
    if (!refs.length) return '';
    const groups = new Map();
    for (const r of refs) {
        const k = (r.sheet === basename(r.file) ? `${r.file} / ` : `${r.file} / ${r.sheet} / `) + r.col;
        const g = groups.get(k) || { min: r.row, max: r.row, n: 0, col: r.col, key: k };
        g.min = Math.min(g.min, r.row);
        g.max = Math.max(g.max, r.row);
        g.n++;
        groups.set(k, g);
    }
    return [...groups.values()]
        .map((g) => (g.n === 1 ? `${g.key}${g.min}` : `${g.key}${g.min}:${g.col}${g.max} (${g.n} خلية)`))
        .join('، ');
}

function getFlock(map, id) {
    if (!map.has(id)) map.set(id, { id, placed: [], placeDates: [], mort: [], weights: [], feed: [], costs: [], med: [], issues: [], sources: new Set() });
    return map.get(id);
}


// ===== استنتاج أدوار الأعمدة من القيم (لما العنوان مش واضح) =====
// كل استنتاج بيرجع مع سبب مكتوب. مفيش رقم بيتخترع: ده بس بيقرر العمود ده إيه.
function colStats(table, j) {
    const vals = [];
    table.rows.forEach((row, i) => {
        const c = row[j];
        if (!c || c.kind === 'blank' || String(c.text).trim() === '') return;
        vals.push({ i, c });
    });
    return vals;
}
function groupedSteps(table, vals, flockIdx) {
    // خطوات متتالية جوه كل عنبر (لو فيه عمود عنبر)
    const steps = [];
    const last = new Map();
    for (const { i, c } of vals) {
        const n = numOf(c).v;
        if (n === null) continue;
        const key = flockIdx !== undefined && table.rows[i][flockIdx] ? String(table.rows[i][flockIdx].text).trim() : '_';
        if (last.has(key)) steps.push(n - last.get(key));
        last.set(key, n);
    }
    return steps;
}
const median = (a) => {
    const s = a.slice().sort((x, y) => x - y);
    return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null;
};

export function inferColumns(table, roles, costCols = []) {
    const out = { roles: {}, readings: [], unresolved: [], weightUnit: null };
    const taken = new Set([...Object.values(roles), ...costCols]);
    const hasDateOrAge = () => roles.date !== undefined || roles.age !== undefined || out.roles.date !== undefined || out.roles.age !== undefined;
    const name = (j) => `عمود ${colLetter(j)}${table.headers[j] && !/^عمود \d+$/.test(table.headers[j]) ? ` («${table.headers[j]}»)` : ''}`;
    const cand = [];
    for (let j = 0; j < table.headers.length; j++) {
        if (taken.has(j)) continue;
        const vals = colStats(table, j);
        if (vals.length < 5) continue;
        const nums = vals.map((v) => numOf(v.c).v);
        const numericShare = nums.filter((x) => x !== null).length / vals.length;
        const dateShare = vals.filter((v) => parseDate(v.c) !== null).length / vals.length;
        cand.push({ j, vals, nums: nums.filter((x) => x !== null), numericShare, dateShare, text: vals.map((v) => String(v.c.text).trim()) });
    }
    const set = (role, j, why) => {
        out.roles[role] = j;
        taken.add(j);
        out.readings.push(`${name(j)} اتقرا كـ«${role === 'deadCum' ? 'نافق تراكمي' : role === 'feedCum' ? 'علف تراكمي' : { date: 'تاريخ', age: 'عمر', flock: 'عنبر/قطيع', weight: 'وزن', dead: 'نافق', feed: 'علف' }[role]}»: ${why}`);
    };
    // تاريخ
    for (const c of cand) if (roles.date === undefined && out.roles.date === undefined && c.dateShare >= 0.9 && c.numericShare < 0.5) set('date', c.j, `${Math.round(c.dateShare * 100)}% من القيم تواريخ مفهومة`);
    // عنبر/قطيع: نص قصير متكرر
    for (const c of cand) {
        if (taken.has(c.j) || roles.flock !== undefined || out.roles.flock !== undefined) continue;
        const d = new Set(c.text);
        if (c.numericShare < 0.3 && d.size >= 1 && d.size <= 12 && d.size < c.text.length && c.text.every((t) => t.length <= 12 && !/\s{2,}/.test(t))) set('flock', c.j, `نص قصير بيتكرر (${d.size} قيمة مختلفة في ${c.text.length} صف: ${[...d].slice(0, 4).join('، ')})`);
        else if (c.numericShare >= 0.9 && c.nums.every(Number.isInteger) && d.size <= 6 && d.size >= 1 && c.nums.every((x) => x >= 0 && x <= 99) && c.text.length >= 2 * d.size && median(groupedSteps(table, c.vals)) === 0) set('flock', c.j, `أرقام صحيحة ثابتة بتتكرر (${[...d].join('، ')})، شكل رقم عنبر`);
    }
    const flockIdx = roles.flock ?? out.roles.flock;
    const num = cand.filter((c) => !taken.has(c.j) && c.numericShare >= 0.9);
    const info = num.map((c) => {
        const steps = groupedSteps(table, c.vals, flockIdx);
        const up = steps.length ? steps.filter((x) => x >= 0).length / steps.length : 0;
        const unit = steps.length ? steps.filter((x) => x === 0 || x === 1).length / steps.length : 0;
        return { ...c, up, unit, min: Math.min(...c.nums), max: Math.max(...c.nums), med: median(c.nums), allInt: c.nums.every(Number.isInteger) };
    });
    // عمر: أعداد صحيحة 0..120، بتزيد بخطوة 0 أو 1
    for (const c of info) {
        if (hasDateOrAge() || taken.has(c.j)) continue;
        if (c.allInt && c.min >= 0 && c.max <= 120 && c.up >= 0.95 && c.unit >= 0.9 && new Set(c.nums).size >= 3) set('age', c.j, `أعداد صحيحة من ${c.min} إلى ${c.max} بتزيد يوم بيوم (${Math.round(c.unit * 100)}% من الخطوات 0 أو 1)`);
    }
    const ageIdx = roles.age ?? out.roles.age;
    // الباقي: تراكمي ولا يومي
    const rest = info.filter((c) => !taken.has(c.j));
    const rising = rest.filter((c) => c.up >= 0.95 && new Set(c.nums).size >= 3);
    const fluct = rest.filter((c) => c.up < 0.95);
    const risingBig = rising.slice().sort((a, b) => b.max - a.max);
    for (const c of rising) {
        if (taken.has(c.j)) continue;
        const rangeTxt = `من ${f(c.min, 0)} إلى ${f(c.max, 0)} وبتزيد في ${Math.round(c.up * 100)}% من الخطوات`;
        if (c.allInt && c.max < 3000 && c.max <= 0.1 * 30000 && c.med < 600 && rising.length > 1 && c !== risingBig[0]) {
            set('deadCum', c.j, `أعداد صحيحة ${rangeTxt}، أصغر من باقي الأعمدة المتصاعدة، شكل نافق تراكمي`);
        } else if (rising.length >= 2 && c === risingBig[0] && c.max >= 3000) {
            set('feedCum', c.j, `${rangeTxt}، وهو أكبر عمود متصاعد، شكل علف تراكمي`);
        } else if (c.min >= 0 && c.max >= 30 && c.max <= 8000 && !c.allInt || (c.max >= 100 && c.max <= 8000)) {
            if (roles.weight === undefined && out.roles.weight === undefined) {
                set('weight', c.j, `${rangeTxt}، والمدى (مئات لآلاف) شكل وزن`);
                out.weightUnit = c.med >= 100 ? 'g' : c.med < 10 ? 'kg' : null;
                if (out.weightUnit) out.readings.push(`وحدة الوزن في ${name(c.j)} اتفترضت ${out.weightUnit === 'g' ? 'جم' : 'كجم'} من حجم القيم (مفيش وحدة في العنوان)`);
            }
        } else if (c.max > 8000 && roles.feed === undefined && out.roles.feedCum === undefined) {
            set('feedCum', c.j, `${rangeTxt}، وقيمته الكبيرة (آلاف) شكل علف تراكمي`);
        }
    }
    for (const c of fluct) {
        if (taken.has(c.j)) continue;
        const clustered = ageIdx !== undefined && sameAgeClustered(table, c, ageIdx);
        if (clustered && roles.weight === undefined && out.roles.weight === undefined && c.med >= 30 && c.max <= 8000) {
            set('weight', c.j, `فيه أكتر من قراءة لنفس العمر والقيم متقاربة (عينات)، ووسيطها ${f(c.med, 0)}`);
            out.weightUnit = c.med >= 100 ? 'g' : c.med < 10 ? 'kg' : null;
            if (out.weightUnit) out.readings.push(`وحدة الوزن في ${name(c.j)} اتفترضت ${out.weightUnit === 'g' ? 'جم' : 'كجم'} من حجم القيم (مفيش وحدة في العنوان)`);
        } else if (c.allInt && c.min >= 0 && c.max <= 300 && c.med <= 30 && roles.dead === undefined && out.roles.dead === undefined && out.roles.deadCum === undefined && roles.deadCum === undefined) {
            set('dead', c.j, `أعداد صحيحة صغيرة بتتذبذب (من ${c.min} إلى ${c.max}، وسيط ${f(c.med, 0)})، شكل نافق يومي`);
        } else {
            out.unresolved.push(`${name(c.j)}: أرقام بتتذبذب (من ${f(c.min, 0)} إلى ${f(c.max, 0)}، وسيط ${f(c.med, 0)}) والقيم لوحدها مش بتحسم هو إيه، فمش داخل في أي حساب`);
        }
    }
    for (const c of info) if (!taken.has(c.j) && !out.unresolved.some((u) => u.startsWith(name(c.j)))) out.unresolved.push(`${name(c.j)}: مش قادر أحدد هو إيه من القيم`);
    return out;
}
function sameAgeClustered(table, c, ageIdx) {
    const byAge = new Map();
    for (const { i, c: cell } of c.vals) {
        const a = numOf(table.rows[i][ageIdx]).v;
        const v = numOf(cell).v;
        if (a === null || v === null) continue;
        byAge.set(a, [...(byAge.get(a) || []), v]);
    }
    const groups = [...byAge.values()].filter((g) => g.length >= 2);
    if (!groups.length) return false;
    return groups.every((g) => Math.max(...g) <= Math.min(...g) * 1.5 + 1e-9);
}

export async function analyzeFolder(folder, options = {}) {
    const overrides = options.overrides || {};
    const readings = [];
    const unresolvedCols = [];
    const files = [];
    await walk(folder, folder, files);
    const flocks = new Map();
    const skipped = [];
    const unclassified = [];
    const used = [];
    const ambiguousPrice = [];
    let standard = null;

    for (const path of files) {
        const rel = relative(folder, path);
        const fileName = basename(path);
        let result;
        try {
            result = await readSpreadsheet({ name: fileName, bytes: new Uint8Array(await readFile(path)) });
        } catch (error) {
            skipped.push({ file: rel, reason: String(error.message || error) });
            continue;
        }
        const isStandard = /(standard|معيار|hubbard|هبرد)/i.test(fileName);
        for (const table of result.tables) {
            const roles = {};
            const costCols = [];
            table.headers.forEach((h, i) => {
                const role = roleOf(h);
                if (!role) return;
                if (role === 'cost') costCols.push(i);
                else if (role === 'price') ambiguousPrice.push(`${rel} / ${table.name} / ${colLetter(i)}1 («${h}»)`);
                else if (roles[role] === undefined) roles[role] = i;
            });
            const offset = table.rowOffset ?? 1;
            const ref = (col, i) => ({ file: rel, sheet: table.name, col: colLetter(col), row: i + offset + 1 });

            if (isStandard) {
                if (roles.age !== undefined && roles.weight !== undefined) {
                    const unit = unitOf(table.headers[roles.weight]);
                    const rows = new Map();
                    const fcrs = new Map();
                    table.rows.forEach((row, i) => {
                        const a = numOf(row[roles.age]).v;
                        const w = numOf(row[roles.weight]).v;
                        if (a !== null && w !== null) rows.set(a, { w, ref: ref(roles.weight, i) });
                        if (roles.fcr !== undefined) {
                            const fc = numOf(row[roles.fcr]).v;
                            if (a !== null && fc !== null) fcrs.set(a, { v: fc, ref: ref(roles.fcr, i) });
                        }
                    });
                    standard = { file: rel, unit, weights: rows, fcrs };
                    used.push(`${rel} (معيار)`);
                } else skipped.push({ file: rel, reason: 'ملف المعيار مفيهوش عمود عمر وعمود وزن' });
                continue;
            }

            const roleNames = { 'تاريخ': 'date', 'عمر': 'age', 'وزن': 'weight', 'نافق': 'dead', 'علف': 'feed', 'عنبر': 'flock' };
            for (const [k, v] of Object.entries(overrides)) {
                const [of, os, oc] = k.split('|');
                if (of === rel && os === table.name) {
                    const j = Number(oc);
                    for (const r of Object.keys(roles)) if (roles[r] === j) delete roles[r];
                    const idx = costCols.indexOf(j);
                    if (idx >= 0) costCols.splice(idx, 1);
                    if (v === 'cost') costCols.push(j);
                    else if (v !== 'ignore') roles[roleNames[v] || v] = j;
                    readings.push(`${rel} / ${table.name} / عمود ${colLetter(j)}: القراءة من إجابتك السابقة («${v}»)`);
                }
            }
            const inf = inferColumns(table, roles, costCols);
            for (const [r, j] of Object.entries(inf.roles)) roles[r] = j;
            for (const x of inf.readings) readings.push(`${rel} / ${table.name}: ${x}`);
            for (const x of inf.unresolved) unresolvedCols.push(`${rel} / ${table.name}: ${x}`);
            const need = [];
            const hasAgeOrDate = roles.age !== undefined || roles.date !== undefined;
            const relevant = roles.weight !== undefined || roles.dead !== undefined || roles.deadCum !== undefined || roles.feed !== undefined || roles.feedCum !== undefined || costCols.length || roles.placed !== undefined || roles.med !== undefined;
            if (!relevant) {
                unclassified.push(`${rel} / ${table.name}`);
                continue;
            }
            used.push(`${rel} / ${table.name}`);
            if (!hasAgeOrDate && (roles.weight !== undefined || roles.dead !== undefined || roles.feed !== undefined)) {
                need.push(`الجدول ${rel} / ${table.name} فيه أرقام من غير عمود عمر أو تاريخ`);
            }
            const wUnit = roles.weight !== undefined ? unitOf(table.headers[roles.weight]) || inf.weightUnit || null : null;
            const wUnitInferred = roles.weight !== undefined && !unitOf(table.headers[roles.weight]) && !!inf.weightUnit;

            table.rows.forEach((row, i) => {
                if (row.every((c) => !c || c.kind === 'blank' || String(c.text).trim() === '')) return;
                const id = roles.flock !== undefined && row[roles.flock] && String(row[roles.flock].text).trim() ? String(row[roles.flock].text).trim() : 'غير محدد';
                const fl = getFlock(flocks, id);
                fl.sources.add(`${rel} / ${table.name}`);
                for (const n of need) if (!fl.issues.includes(n)) fl.issues.push(n);
                const age = roles.age !== undefined ? numOf(row[roles.age]).v : null;
                const date = roles.date !== undefined ? parseDate(row[roles.date]) : null;
                const common = { age, date };
                if (roles.date !== undefined && date === null && roles.age === undefined && row[roles.date] && String(row[roles.date].text).trim()) {
                    fl.issues.push(`تاريخ مش مفهوم أو ملتبس (يوم/شهر) في ${rel} / ${table.name} / ${colLetter(roles.date)}${i + offset + 1}`);
                }
                const take = (role, push) => {
                    if (roles[role] === undefined) return;
                    const cell = row[roles[role]];
                    const n = numOf(cell);
                    if (n.blank) return;
                    if (n.v === null) {
                        fl.issues.push(`قيمة مش رقم اتتجاهلت في ${rel} / ${table.name} / ${colLetter(roles[role])}${i + offset + 1}`);
                        return;
                    }
                    push(n.v, ref(roles[role], i));
                };
                take('placed', (v, r) => fl.placed.push({ v, ref: r }));
                if (roles.placeDate !== undefined) {
                    const d = parseDate(row[roles.placeDate]);
                    if (d) fl.placeDates.push({ v: d, ref: ref(roles.placeDate, i) });
                }
                take('weight', (v, r) => fl.weights.push({ ...common, w: v, unit: wUnit, unitInferred: wUnitInferred, ref: r }));
                take('dead', (v, r) => fl.mort.push({ ...common, v, ref: r }));
                take('feed', (v, r) => fl.feed.push({ ...common, v, ref: r }));
                take('deadCum', (v, r) => fl.mort.push({ ...common, v, cum: true, flockKey: id, ref: r }));
                take('feedCum', (v, r) => fl.feed.push({ ...common, v, cum: true, ref: r }));
                for (const c of costCols) {
                    const n = numOf(row[c]);
                    if (n.blank) continue;
                    if (n.v === null) {
                        fl.issues.push(`تكلفة مش رقم اتتجاهلت في ${rel} / ${table.name} / ${colLetter(c)}${i + offset + 1}`);
                        continue;
                    }
                    fl.costs.push({ ...common, v: n.v, cat: table.headers[c], ref: ref(c, i) });
                }
                if (roles.med !== undefined && row[roles.med] && String(row[roles.med].text).trim()) fl.med.push({ ref: ref(roles.med, i) });
            });
        }
    }

    // ربط بيانات «غير محدد» بعنبر بالتاريخ: لو عنبر واحد بس تتداخل فترته مع تواريخها
    const rng = (fl) => {
        const ds = [...fl.mort, ...fl.weights, ...fl.feed, ...fl.costs].map((x) => x.date).filter(Boolean).sort();
        return ds.length ? [ds[0], ds[ds.length - 1]] : null;
    };
    const unk = flocks.get('غير محدد');
    if (unk && flocks.size > 1) {
        const ur = rng(unk);
        const named = [...flocks.values()].filter((x) => x.id !== 'غير محدد');
        const overl = ur ? named.filter((x) => { const r2 = rng(x); return r2 && r2[0] <= ur[1] && ur[0] <= r2[1]; }) : [];
        if (named.length === 1 && !ur) {
            readings.push(`بيانات من غير عنبر مالهاش تواريخ، ومفيش غير عنبر واحد (${named[0].id}). ما ربطتهاش بيه من غير دليل.`);
        } else if (overl.length === 1) {
            const tgt = overl[0];
            for (const k of ['placed', 'placeDates', 'mort', 'weights', 'feed', 'costs', 'med', 'issues']) tgt[k].push(...unk[k]);
            for (const x of unk.sources) tgt.sources.add(x);
            flocks.delete('غير محدد');
            readings.push(`بيانات من غير عمود عنبر (${[...unk.sources].join('، ')}) اتربطت بالعنبر ${tgt.id} لأن تواريخها (${ur[0]} إلى ${ur[1]}) بتتداخل مع فترته بس، ومفيش عنبر تاني بيتداخل.`);
        } else if (overl.length > 1) {
            readings.push(`بيانات من غير عنبر (${[...unk.sources].join('، ')}) تواريخها بتتداخل مع أكتر من عنبر (${overl.map((x) => x.id).join('، ')})، فمربطتهاش بأي واحد.`);
        } else if (named.length) readings.push(`بيانات من غير عنبر (${[...unk.sources].join('، ')}) مفيش عنبر بتتداخل تواريخها معاه، فمربطتهاش.`);
    }
    const out = [];
    for (const fl of flocks.values()) out.push(computeFlock(fl, standard));
    return { folder, files: files.map((p) => relative(folder, p)), used, unclassified, skipped, ambiguousPrice, readings, unresolvedCols, standard: standard ? { file: standard.file, unit: standard.unit } : null, flocks: out };
}

function resolveAges(items, placeDate, fl, label) {
    let unresolved = 0;
    for (const it of items) {
        if (it.age !== null && it.age !== undefined) continue;
        if (it.date && placeDate) it.age = daysBetween(placeDate, it.date);
        else unresolved++;
    }
    if (unresolved) fl.issues.push(`${unresolved} صف ${label} من غير عمر ولا تاريخ دخول، فاتستبعد من الحساب المعتمد على العمر`);
}

function computeFlock(fl, standard) {
    const r = { id: fl.id, sources: [...fl.sources], issues: fl.issues.slice(), missing: [], metrics: {} };
    const distinctPlaced = [...new Set(fl.placed.map((p) => p.v))];
    const distinctDates = [...new Set(fl.placeDates.map((p) => p.v))];
    let placed = null;
    let placedRefs = [];
    if (distinctPlaced.length === 1) {
        placed = distinctPlaced[0];
        placedRefs = fl.placed.map((p) => p.ref);
    } else if (distinctPlaced.length > 1) r.issues.push(`فيه أكتر من رقم للكتاكيت المدخلة (${distinctPlaced.join('، ')})، فمش هاخد أي واحد منهم`);
    const placeDate = distinctDates.length === 1 ? distinctDates[0] : null;
    if (distinctDates.length > 1) r.issues.push('فيه أكتر من تاريخ دخول، فمش هحسب أعمار من التواريخ');
    if (placed === null) r.missing.push('عدد الكتاكيت المدخلة');
    r.metrics.placed = placed === null ? null : { value: placed, source: refsSummary(placedRefs) };

    resolveAges(fl.mort, placeDate, fl, 'نافق');
    resolveAges(fl.weights, placeDate, fl, 'وزن');
    resolveAges(fl.feed, placeDate, fl, 'علف');

    const cumMort = fl.mort.filter((m) => m.cum && m.age !== null && m.age !== undefined).sort((a, b) => a.age - b.age);
    if (cumMort.length) {
        let prev = 0;
        const daily = [];
        for (const m of cumMort) {
            const d = m.v - prev;
            if (d < 0) r.issues.push(`النافق التراكمي نزل في ${refsSummary([m.ref])} (قراءة أقل من اللي قبلها)، فاستبعدت الفرق ده`);
            else daily.push({ ...m, v: d, cum: false });
            prev = Math.max(prev, m.v);
        }
        fl.mort = fl.mort.filter((m) => !m.cum).concat(daily);
        r.issues.push('النافق اتقرا تراكمي، والنافق اليومي هنا هو الفرق بين قراءتين متتاليتين (أول قراءة محسوبة من صفر)');
    }
    // النافق بالأسبوع (اليوم 0 = يوم الدخول، الأسبوع = ⌊العمر ÷ 7⌋ + 1)
    const mortKnown = fl.mort.filter((m) => m.age !== null && m.age !== undefined);
    if (fl.mort.length === 0) r.missing.push('سجل النافق');
    else {
        const weeks = new Map();
        for (const m of mortKnown) {
            const w = Math.floor(m.age / 7) + 1;
            const e = weeks.get(w) || { week: w, dead: 0, refs: [] };
            e.dead += m.v;
            e.refs.push(m.ref);
            weeks.set(w, e);
        }
        r.metrics.mortalityByWeek = [...weeks.values()]
            .sort((a, b) => a.week - b.week)
            .map((e) => ({ week: e.week, dead: e.dead, pct: placed ? (e.dead / placed) * 100 : null, source: refsSummary(e.refs) }));
        // الإجمالي من كل صفوف النافق، سواء عمرها معروف أو لأ. التقسيم الأسبوعي بس اللي محتاج عمر.
        const totalDead = fl.mort.reduce((s, m) => s + m.v, 0);
        r.metrics.totalDead = { value: totalDead, source: refsSummary(fl.mort.map((m) => m.ref)) };
        if (mortKnown.length === 0) r.missing.push('عمود عمر أو تاريخ دخول (التقسيم الأسبوعي محتاجه)');
        else if (mortKnown.length !== fl.mort.length) r.issues.push(`الإجمالي محسوب من ${fl.mort.length} صف، بس ${fl.mort.length - mortKnown.length} منهم من غير عمر، فالتقسيم الأسبوعي ناقص`);
        r.metrics.totalMortalityPct = placed ? { value: (totalDead / placed) * 100, source: `${r.metrics.totalDead.source} ÷ ${refsSummary(placedRefs)}` } : null;
    }

    // الأوزان: متوسط وCV% لكل عمر
    const byAge = new Map();
    for (const w of fl.weights) {
        if (w.age === null || w.age === undefined) continue;
        const e = byAge.get(w.age) || { age: w.age, vals: [], refs: [], units: new Set() };
        e.vals.push(w.w);
        e.refs.push(w.ref);
        e.units.add(w.unit || 'غير معروفة');
        if (w.unitInferred) e.inferred = true;
        byAge.set(w.age, e);
    }
    if (fl.weights.length === 0) r.missing.push('عينات الأوزان');
    const weightRows = [...byAge.values()]
        .sort((a, b) => a.age - b.age)
        .map((e) => {
            const n = e.vals.length;
            const mean = e.vals.reduce((s, v) => s + v, 0) / n;
            let cv = null;
            let sd = null;
            if (n >= 2) {
                sd = Math.sqrt(e.vals.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1));
                cv = mean > 0 ? (sd / mean) * 100 : null;
            }
            const unit = e.units.size === 1 ? [...e.units][0] : 'مختلطة';
            return { age: e.age, n, mean, sd, cvPct: cv, unit: unit === 'غير معروفة' ? null : unit, unitInferred: !!e.inferred, unitMixed: unit === 'مختلطة', source: refsSummary(e.refs) };
        });
    r.metrics.weights = weightRows;
    for (const w of weightRows) {
        if (w.unitMixed) r.issues.push(`وحدات وزن مختلطة في عمر ${w.age}`);
        else if (!w.unit) r.issues.push(`وحدة الوزن (جم/كجم) مش مكتوبة في عنوان العمود، فمفيش مقارنة ولا FCR عن عمر ${w.age}`);
    }

    const latest = [...weightRows].reverse().find((w) => w.unit);
    // FCR وتكلفة الكيلو الحي عند آخر عمر فيه وزن بوحدة معروفة
    if (latest) {
        const kgMean = latest.unit === 'g' ? latest.mean / 1000 : latest.mean;
        const deadBy = mortKnown.filter((m) => m.age <= latest.age);
        let alive = null;
        if (placed !== null && fl.mort.length > 0 && mortKnown.length === fl.mort.length) alive = placed - deadBy.reduce((s, m) => s + m.v, 0);
        if (placed !== null && fl.mort.length > 0 && mortKnown.length !== fl.mort.length) r.issues.push('فيه نافق من غير عمر، فمش هحسب عدد الطيور الحية');
        if (alive === null) {
            if (placed === null) r.missing.push('الطيور الحية (محتاجة عدد المدخل)');
            else if (fl.mort.length === 0) r.missing.push('الطيور الحية (محتاجة سجل النافق)');
        }
        const liveKg = alive !== null ? kgMean * alive : null;
        if (liveKg !== null) {
            r.metrics.liveKg = {
                age: latest.age,
                value: liveKg,
                inputs: `متوسط وزن عمر ${latest.age} = ${f(kgMean, 3)} كجم (${latest.source}) × ${alive} طائر حي (${f(placed, 0)} مدخل − النافق حتى العمر ده)`
            };
        }
        // FCR
        if (fl.feed.length === 0) r.missing.push('سجل العلف');
        else if (liveKg !== null) {
            const feedUnknown = fl.feed.filter((x) => x.age === null || x.age === undefined);
            if (feedUnknown.length) r.issues.push(`${feedUnknown.length} صف علف من غير عمر، فمفيش FCR (مش هخمّن أنهي عمر)`);
            else {
                const cumFeed = fl.feed.filter((x) => x.cum);
                if (cumFeed.length && cumFeed.length !== fl.feed.length) r.issues.push('العلف فيه قراءات تراكمية ويومية مخلوطة، فاستخدمت التراكمي بس');
                let inRange;
                let kg;
                if (cumFeed.length) {
                    const upto = cumFeed.filter((x) => x.age <= latest.age).sort((a, b) => a.age - b.age);
                    inRange = upto.length ? [upto[upto.length - 1]] : [];
                    kg = inRange.length ? inRange[0].v : null;
                    if (kg === null) r.issues.push(`مفيش قراءة علف تراكمي حتى عمر ${latest.age}`);
                } else {
                    inRange = fl.feed.filter((x) => x.age <= latest.age);
                    kg = inRange.reduce((s, x) => s + x.v, 0);
                }
                if (kg !== null)
                r.metrics.fcr = {
                    age: latest.age,
                    value: kg / liveKg,
                    inputs: `${cumFeed.length ? 'علف تراكمي (آخر قراءة حتى العمر ده)' : 'علف مسجّل حتى عمر ' + latest.age}: ${f(kg, 1)} كجم (${refsSummary(inRange.map((x) => x.ref))}) ÷ ${f(liveKg, 1)} كجم وزن حي. العلف هنا هو المسجّل في الملف، مش بالضرورة المستهلك فعلًا، ومش بيشمل وزن الكتكوت عند الدخول`
                };
            }
        }
        // تكلفة الكيلو الحي
        if (fl.costs.length === 0) r.missing.push('التكاليف');
        else if (liveKg !== null) {
            const total = fl.costs.reduce((s, c) => s + c.v, 0);
            const cats = [...new Set(fl.costs.map((c) => c.cat))];
            r.metrics.costPerKg = {
                age: latest.age,
                value: total / liveKg,
                inputs: `${f(total, 2)} (${refsSummary(fl.costs.map((c) => c.ref))}) ÷ ${f(liveKg, 1)} كجم حي. التكاليف المحسوبة بس: ${cats.join('، ')}، وأي بند مش مسجّل في الملف مش داخل`
            };
        }
    } else if (weightRows.length) r.missing.push('وزن بوحدة معروفة لحساب FCR وتكلفة الكيلو');

    // الفرق عن المعيار
    if (!standard) r.metrics.standardGap = 'unavailable';
    else {
        r.metrics.standardGap = [];
        for (const w of weightRows) {
            if (!w.unit) continue;
            const s = standard.weights.get(w.age);
            if (!s) {
                r.metrics.standardGap.push({ age: w.age, missing: true });
                continue;
            }
            if (!standard.unit) {
                r.metrics.standardGap.push({ age: w.age, unitMissing: true });
                continue;
            }
            const toG = (v, u) => (u === 'kg' ? v * 1000 : v);
            const actual = toG(w.mean, w.unit);
            const std = toG(s.w, standard.unit);
            r.metrics.standardGap.push({ age: w.age, actualG: actual, standardG: std, diffG: actual - std, diffPct: ((actual - std) / std) * 100, source: `${w.source} مقابل ${refsSummary([s.ref])}` });
        }
    }
    r.metrics.medicationRecords = fl.med.length ? { count: fl.med.length, source: refsSummary(fl.med.map((m) => m.ref)) } : null;
    return r;
}

export function renderReport(a) {
    const L = [];
    L.push(`تقرير دورة الدواجن، من الفولدر: ${a.folder}`);
    L.push(`الملفات اللي لقيتها: ${a.files.length}. اللي استخدمتها: ${a.used.length}.`);
    if (a.skipped.length) L.push(`ملفات مقدرتش أقراها: ${a.skipped.map((s) => `${s.file} (${s.reason})`).join('، ')}`);
    if (a.unclassified.length) L.push(`ملفات مش متعرّف عليها كبيانات دورة: ${a.unclassified.join('، ')}`);
    if (a.ambiguousPrice.length) L.push(`أعمدة «سعر» ملتبسة (سعر وحدة ولا إجمالي؟) ومش داخلة في أي حساب: ${a.ambiguousPrice.join('، ')}`);
    if (a.readings && a.readings.length) {
        L.push('قراءات استنتجتها من القيم (مش من العناوين)، وتقدر تصحّح أي واحدة بـ«العمود C في ملف كذا هو الوزن»:');
        for (const x of a.readings) L.push('  • ' + x);
    }
    if (a.unresolvedCols && a.unresolvedCols.length) {
        L.push('أعمدة القيم لوحدها ماحسمتهاش (مش داخلة في أي حساب لحد ما تقول هي إيه):');
        for (const x of a.unresolvedCols) L.push('  • ' + x);
    }
    L.push(a.standard ? `ملف المعيار: ${a.standard.file}${a.standard.unit ? '' : ' (وحدة الوزن مش مكتوبة، فمفيش مقارنة)'}` : 'المعيار (هبرد) مش موجود في التطبيق ولا في الفولدر، فمفيش مقارنة. حط ملف باسم فيه "معيار" أو "hubbard" بعمود عمر وعمود وزن بالجم أو الكجم.');
    L.push('الحسابات: اليوم 0 = يوم الدخول، الأسبوع = ⌊العمر ÷ 7⌋ + 1. CV% = الانحراف المعياري للعينة (n−1) ÷ المتوسط. مفيش توقعات في النسخة دي.');
    for (const fl of a.flocks) {
        L.push('');
        L.push(`== القطيع: ${fl.id} ==`);
        const m = fl.metrics;
        if (m.placed) L.push(`المدخل: ${f(m.placed.value, 0)} (${m.placed.source})`);
        if (m.totalMortalityPct) L.push(`إجمالي النافق: ${f(m.totalDead.value, 0)} = ${f(m.totalMortalityPct.value)}% (${m.totalMortalityPct.source})`);
        else if (m.totalDead) L.push(`إجمالي النافق: ${f(m.totalDead.value, 0)} (${m.totalDead.source}). النسبة مش محسوبة لأن عدد المدخل ناقص.`);
        for (const w of m.mortalityByWeek || []) L.push(`  أسبوع ${w.week}: نافق ${f(w.dead, 0)}${w.pct === null ? '' : ` (${f(w.pct)}%)`} (${w.source})`);
        for (const w of m.weights || []) {
            L.push(`وزن عمر ${w.age}: متوسط ${f(w.mean)} ${w.unit === 'g' ? 'جم' : w.unit === 'kg' ? 'كجم' : '(وحدة مجهولة)'}${w.unitInferred ? ' (وحدة مستنتجة من حجم القيم)' : ''}، n=${w.n}، CV% ${w.cvPct === null ? 'مش محسوب (عينة أقل من 2)' : f(w.cvPct)} (${w.source})`);
        }
        if (m.liveKg) L.push(`الوزن الحي عند عمر ${m.liveKg.age}: ${f(m.liveKg.value, 1)} كجم. ${m.liveKg.inputs}`);
        if (m.fcr) L.push(`FCR عند عمر ${m.fcr.age}: ${f(m.fcr.value, 3)}. ${m.fcr.inputs}`);
        if (m.costPerKg) L.push(`تكلفة الكيلو الحي: ${f(m.costPerKg.value, 2)}. ${m.costPerKg.inputs}`);
        if (m.medicationRecords) L.push(`سجلات أدوية وتحصينات: ${m.medicationRecords.count} (${m.medicationRecords.source}). متقرّاش محتواها بالتحليل.`);
        if (m.standardGap === 'unavailable') L.push('الفرق عن المعيار: مش متاح (مفيش ملف معيار).');
        else if (Array.isArray(m.standardGap)) {
            for (const g of m.standardGap) {
                if (g.missing) L.push(`الفرق عن المعيار عمر ${g.age}: المعيار مفيهوش القيمة دي، فمفيش مقارنة.`);
                else if (g.unitMissing) L.push(`الفرق عن المعيار عمر ${g.age}: وحدة المعيار مجهولة.`);
                else L.push(`الفرق عن المعيار عمر ${g.age}: فعلي ${f(g.actualG, 1)} جم مقابل معيار ${f(g.standardG, 1)} جم = ${g.diffG >= 0 ? '+' : ''}${f(g.diffG, 1)} جم (${g.diffPct >= 0 ? '+' : ''}${f(g.diffPct)}%) (${g.source})`);
            }
        }
        if (fl.missing.length) L.push(`ناقص ومش مفترض: ${[...new Set(fl.missing)].join('، ')}`);
        for (const i of fl.issues) L.push(`تنبيه: ${i}`);
    }
    return L.join('\n');
}
