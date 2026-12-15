// التسجيل بالتعليمات: بيفهم جملة زي «عنبر 1 نافق 7» ويضيف صف في الملف الصح.
// قواعد مطلقة: إضافة بس، مفيش تعديل لأي خلية موجودة، نسخة احتياطية قبل أي كتابة،
// والتحقق بعد الكتابة (وبيرجّع النسخة لو الأصل اتغيّر). لو مش متأكد من الملف أو الورقة أو العمود: بيسأل.
import { copyFile, mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
import { readSpreadsheet } from './lib/sheet/index.js';
import { normalizeDigits } from './lib/sheet/analyze.js';
import { detectDelimiter, stripBom } from './lib/sheet/csv.js';
import { roleOf, unitOf, parseDate, colLetter } from './analyst.mjs';
import { appendRowXlsx, AppendRefused } from './xlsxAppend.mjs';
import { assertAllowed, isInside } from './config.mjs';

const TODAY = /(اليوم|النهارده|النهاردة|today)/i;
const YESTERDAY = /(امبارح|أمس|امس|yesterday)/i;
const FLOCK_RE = /(?:عنبر|قطيع|دفعه|دفعة|barn|house|flock)\s*([A-Za-z0-9\u0600-\u06ff]+)/i;

function clean(text) {
    return normalizeDigits(String(text)).replace(/[\u064b-\u0652]/g, '').trim();
}

export function isoOf(d) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function parseLogInstruction(raw, now = new Date()) {
    const text = clean(raw);
    const kinds = [];
    let value = null;
    let unit = null;
    let product = null;
    let m;
    if ((m = /(?:نافق|نافقه|نفوق|وفيات|موت|mortality|dead)\s*(?:اليوم|النهارده|النهاردة|today|امبارح|أمس|امس|yesterday)?\s*[:=]?\s*(\d+)/i.exec(text)) || (m = /(\d+)\s*(?:نافق|وفيات|dead)/i.exec(text))) {
        kinds.push('mortality');
        value = Number(m[1]);
    }
    if ((m = /(?:ال)?(?:علف|feed)\s*(?:اليوم|النهارده|النهاردة|today|امبارح|أمس|امس|yesterday)?\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(كجم|كيلو|kg|طن|ton)?/i.exec(text))) {
        kinds.push('feed');
        value = Number(m[1]);
        unit = m[2] ? (/طن|ton/i.test(m[2]) ? 'ton' : 'kg') : null;
    }
    const medM = /(فيتامين|دواء|مضاد حيوي|مضاد|لقاح|تحصين|vitamin)\s*(.*)$/i.exec(text);
    if (medM) {
        let p = (medM[1] + ' ' + medM[2]).replace(FLOCK_RE, '').replace(TODAY, '').replace(YESTERDAY, '').replace(/\s+/g, ' ').trim();
        p = p.replace(/\s*(?:خد|اخد|اتدى|اتعطى|اديت|اديناه|اديناهم)\s*$/i, '').trim();
        if (p) {
            kinds.push('medication');
            product = p;
        }
    }
    if (kinds.length !== 1) return { ok: false, reason: kinds.length === 0 ? 'none' : 'multiple', kinds };
    const kind = kinds[0];
    if (kind === 'mortality' && (!Number.isInteger(value) || value < 0)) return { ok: false, reason: 'bad-value', kinds };
    if (kind === 'feed' && !(value > 0)) return { ok: false, reason: 'bad-value', kinds };
    const fm = FLOCK_RE.exec(text);
    let dateISO = null;
    let dateDefaulted = false;
    const iso = /(\d{4}-\d{2}-\d{2})/.exec(text);
    if (iso) dateISO = iso[1];
    else if (YESTERDAY.test(text)) dateISO = isoOf(new Date(now.getTime() - 86400000));
    else if (TODAY.test(text)) dateISO = isoOf(now);
    else {
        dateISO = isoOf(now);
        dateDefaulted = true;
    }
    const am = /(?:عمر|يوم)\s*(\d+)/.exec(text);
    return { ok: true, kind, value, unit, product, flockText: fm ? fm[1] : null, dateISO, dateDefaulted, age: am ? Number(am[1]) : null, original: String(raw).trim() };
}

const normFlock = (s) => clean(s).toLowerCase().replace(/^(?:عنبر|قطيع|دفعه|دفعة|barn|house|flock)\s*/i, '').replace(/\s+/g, '');

async function walk(dir, out, depth = 0) {
    if (depth > 6 || out.length > 300) return;
    for (const e of await readdir(dir, { withFileTypes: true })) {
        const full = join(dir, e.name);
        if (e.isDirectory()) {
            if (!['node_modules', '_backup', 'profile', 'runs', '.git'].includes(e.name)) await walk(full, out, depth + 1);
        } else if (/\.(csv|xlsx)$/i.test(e.name) && !e.name.startsWith('~$') && !/(standard|معيار|hubbard|هبرد)/i.test(e.name)) out.push(full);
    }
}

export async function findCandidates(folders, kind) {
    const wanted = kind === 'mortality' ? 'dead' : kind === 'feed' ? 'feed' : 'med';
    const out = [];
    for (const root of folders) {
        const files = [];
        await walk(root, files);
        for (const file of files) {
            let result;
            try {
                result = await readSpreadsheet({ name: basename(file), bytes: new Uint8Array(await readFile(file)) });
            } catch {
                continue;
            }
            for (const table of result.tables) {
                const roles = {};
                table.headers.forEach((h, i) => {
                    const r = roleOf(h);
                    if (r && roles[r] === undefined) roles[r] = i;
                });
                if (roles[wanted] === undefined) continue;
                if (roles.date === undefined && roles.age === undefined) continue;
                const flockValues = roles.flock === undefined ? [] : [...new Set(table.rows.map((r) => (r[roles.flock] ? String(r[roles.flock].text).trim() : '')).filter(Boolean))];
                out.push({ root, file, rel: relative(root, file), ext: /\.xlsx$/i.test(file) ? 'xlsx' : 'csv', sheet: table.name, headers: table.headers, roles, flockValues, table });
            }
        }
    }
    return out;
}

const label = (c) => `${c.rel}${c.ext === 'xlsx' ? ' / ورقة ' + c.sheet : ''}`;

// بيرجّع { status:'ready', plan } أو { status:'ask', question, options? }
export async function planLog(folders, intent) {
    let cands = await findCandidates(folders, intent.kind);
    const colName = { mortality: 'النافق', feed: 'العلف', medication: 'الدواء/التحصين' }[intent.kind];
    if (cands.length === 0) return { status: 'ask', question: `مالقيتش في الفولدرات المسموحة جدول فيه عمود «${colName}» وعمود تاريخ أو عمر. حدد الملف بإضافة فولدره، أو قولّي أعمل ملف جديد؟ (مش هعمل ملف جديد من نفسي)` };
    let weak = false;
    if (intent.flockText) {
        const want = normFlock(intent.flockText);
        const strong = cands.filter((c) => c.roles.flock !== undefined && c.flockValues.some((v) => normFlock(v) === want));
        if (strong.length) cands = strong;
        else {
            const noFlockCol = cands.filter((c) => c.roles.flock === undefined);
            if (noFlockCol.length && noFlockCol.length === cands.length) weak = true;
            else {
                const known = [...new Set(cands.flatMap((c) => c.flockValues))];
                return { status: 'ask', question: `مالقيتش عنبر/قطيع اسمه «${intent.flockText}» في الجداول دي. الموجود: ${known.join('، ') || 'مفيش'}. قصدك أنهي واحد؟ (مش هضيف اسم جديد من نفسي)` };
            }
        }
    }
    if (cands.length > 1) {
        return { status: 'ask', question: 'فيه أكتر من جدول ينفع، أكتب في أنهي؟ رد برقم الاختيار.', options: cands.map((c, i) => ({ n: i + 1, label: label(c), candidateIndex: i })), candidates: cands };
    }
    return await planForCandidate(cands[0], intent, weak);
}

export async function planForCandidate(c, intent, weak = false) {
    let flockValue = null;
    if (c.roles.flock !== undefined) {
        if (intent.flockText) flockValue = c.flockValues.find((v) => normFlock(v) === normFlock(intent.flockText));
        else if (c.flockValues.length === 1) flockValue = c.flockValues[0];
        else if (c.flockValues.length > 1) return { status: 'ask', question: `الجدول فيه أكتر من عنبر (${c.flockValues.join('، ')}). أكتب في أنهي؟`, };
    }
    const cells = [];
    const notes = [];
    const t = c.table;
    const lastNonBlank = (idx) => {
        for (let i = t.rows.length - 1; i >= 0; i--) {
            const cell = t.rows[i][idx];
            if (cell && cell.kind !== 'blank' && String(cell.text).trim() !== '') return cell;
        }
        return null;
    };
    if (c.roles.flock !== undefined && flockValue) cells.push({ col: c.roles.flock, kind: 'text', value: flockValue });
    else if (weak) notes.push(`الجدول مفيهوش عمود عنبر، فاسم «${intent.flockText}» مش متسجّل في الصف.`);
    if (c.roles.date !== undefined) {
        const prev = lastNonBlank(c.roles.date);
        if (prev && prev.kind === 'date') cells.push({ col: c.roles.date, kind: 'date', value: intent.dateISO });
        else if (c.ext === 'csv' || (prev && /^\d{4}-\d{2}-\d{2}/.test(prev.text))) {
            const all = t.rows.map((r) => r[c.roles.date]).filter((x) => x && String(x.text).trim());
            if (all.length && !all.every((x) => /^\d{4}-\d{2}-\d{2}$/.test(String(x.text).trim()))) {
                return { status: 'ask', question: `عمود التاريخ في ${label(c)} مش بصيغة YYYY-MM-DD، ومش هخمّن صيغته. اكتب تاريخ بنفس شكل الأعمدة اللي فيه، أو غيّر الصيغة.` };
            }
            cells.push({ col: c.roles.date, kind: 'text', value: intent.dateISO });
        } else return { status: 'ask', question: `مش قادر أحدد تنسيق عمود التاريخ في ${label(c)} (مفيش خلية سابقة أقلّدها).` };
    } else {
        if (intent.age === null) return { status: 'ask', question: `الجدول ${label(c)} بيستخدم عمر مش تاريخ. قولّي العمر (مثلًا «عمر 21»).` };
        cells.push({ col: c.roles.age, kind: 'number', value: intent.age });
    }
    if (intent.kind === 'mortality') cells.push({ col: c.roles.dead, kind: 'number', value: intent.value });
    if (intent.kind === 'feed') {
        const hu = unitOf(c.headers[c.roles.feed]);
        let v = intent.value;
        if (intent.unit && hu && intent.unit !== hu && !(intent.unit === 'ton' && hu === 'kg')) {
            return { status: 'ask', question: `وحدة العلف اللي قلتها مختلفة عن وحدة عمود «${c.headers[c.roles.feed]}». أكتب الرقم بوحدة العمود.` };
        }
        if (intent.unit === 'ton' && hu === 'kg') v = intent.value * 1000;
        if (!intent.unit && !hu) return { status: 'ask', question: `وحدة العلف مش واضحة (لا في كلامك ولا في عنوان العمود «${c.headers[c.roles.feed]}»). كجم؟` };
        if (!intent.unit && hu) notes.push(`وحدة العلف أخدتها من عنوان العمود: ${hu === 'kg' ? 'كجم' : hu}.`);
        cells.push({ col: c.roles.feed, kind: 'number', value: v });
    }
    if (intent.kind === 'medication') cells.push({ col: c.roles.med, kind: 'text', value: intent.product });
    if (intent.dateDefaulted && c.roles.date !== undefined) notes.push(`ما قلتش التاريخ، فكتبت تاريخ النهارده ${intent.dateISO}.`);
    // منع التكرار: نفس التاريخ ونفس العنبر ونفس النوع
    const colOf = { mortality: c.roles.dead, feed: c.roles.feed, medication: c.roles.med }[intent.kind];
    const dup = t.rows.findIndex((r) => {
        const sameFlock = c.roles.flock === undefined || !flockValue || (r[c.roles.flock] && String(r[c.roles.flock].text).trim() === flockValue);
        const sameDate = c.roles.date !== undefined ? r[c.roles.date] && String(r[c.roles.date].text).slice(0, 10) === intent.dateISO : c.roles.age !== undefined && r[c.roles.age] && Number(r[c.roles.age].text) === intent.age;
        const hasVal = r[colOf] && String(r[colOf].text).trim() !== '';
        return sameFlock && sameDate && hasVal;
    });
    return { status: 'ready', plan: { candidate: c, cells, notes, intent, duplicateRow: dup >= 0 ? dup + (t.rowOffset ?? 1) + 1 : null } };
}

function stampNow() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function csvField(v, delim) {
    const s = String(v);
    return /["\n\r]/.test(s) || s.includes(delim) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function executeLog(folders, plan) {
    const c = plan.candidate;
    const real = await assertAllowed(folders, c.file);
    const root = folders.find((f) => isInside(f, real));
    const before = new Uint8Array(await readFile(real));
    const beforeRead = await readSpreadsheet({ name: basename(real), bytes: before });
    const beforeTable = beforeRead.tables.find((x) => x.name === c.sheet);
    if (!beforeTable) throw new Error('الورقة اختفت من الملف');
    const width = c.headers.length;

    // نسخة احتياطية قبل أي كتابة
    const bdir = join(root, '_backup');
    await mkdir(bdir, { recursive: true });
    const backup = join(bdir, `${basename(real)}.${stampNow()}.bak`);
    await copyFile(real, backup);
    const bk = new Uint8Array(await readFile(backup));
    if (bk.length !== before.length || Buffer.compare(Buffer.from(bk), Buffer.from(before)) !== 0) throw new Error('النسخة الاحتياطية مش مطابقة، مفيش كتابة.');

    let newBytes;
    let rowNumber;
    try {
        if (c.ext === 'xlsx') {
            const r = appendRowXlsx(before, c.sheet, plan.cells);
            newBytes = r.bytes;
            rowNumber = r.row;
        } else {
            let text = new TextDecoder('utf-8').decode(before);
            if (/\n[ \t\r]*\n[ \t\r]*$/.test(text)) throw new AppendRefused('الملف بينتهي بأسطر فاضية، مش هكتب فيه');
            const delim = detectDelimiter(stripBom(text));
            const eol = text.includes('\r\n') ? '\r\n' : '\n';
            const vals = new Array(width).fill('');
            for (const cell of plan.cells) vals[cell.col] = String(cell.value);
            const line = vals.map((v) => csvField(v, delim)).join(delim);
            const needEol = !(text.endsWith('\n') || text.endsWith('\r'));
            const out = text + (needEol ? eol : '') + line + eol;
            newBytes = new TextEncoder().encode(out);
            rowNumber = beforeTable.rows.length + (beforeTable.rowOffset ?? 1) + 1;
        }
    } catch (e) {
        if (e instanceof AppendRefused) return { ok: false, refused: e.message, backup: null };
        throw e;
    }

    const tmp = join(dirname(real), `.tmp-${process.pid}-${Date.now()}`);
    try {
        await writeFile(tmp, newBytes);
        await rename(tmp, real);
    } catch (e) {
        await unlink(tmp).catch(() => {});
        return { ok: false, refused: 'مقدرتش أكتب في الملف (ممكن يكون مفتوح في برنامج تاني). الملف الأصلي ما اتغيّرش. ' + (e.message || ''), backup };
    }

    // تحقق: الخلايا القديمة كلها زي ما هي، والصف الجديد زي المتوقع
    const verify = async () => {
        const after = await readSpreadsheet({ name: basename(real), bytes: new Uint8Array(await readFile(real)) });
        const t = after.tables.find((x) => x.name === c.sheet);
        if (!t || t.headers.join('\u0001') !== beforeTable.headers.join('\u0001')) return 'العناوين اتغيّرت';
        if (t.rows.length !== beforeTable.rows.length + 1) return 'عدد الصفوف مش زي المتوقع';
        for (let i = 0; i < beforeTable.rows.length; i++) {
            for (let j = 0; j < width; j++) {
                const a = beforeTable.rows[i][j];
                const b = t.rows[i][j];
                if ((a ? a.kind : 'blank') !== (b ? b.kind : 'blank') || (a ? a.text : '') !== (b ? b.text : '')) return `خلية موجودة اتغيّرت (${colLetter(j)}${i + (beforeTable.rowOffset ?? 1) + 1})`;
            }
        }
        const nr = t.rows[t.rows.length - 1];
        for (const cell of plan.cells) {
            const got = nr[cell.col] ? nr[cell.col].text : '';
            const want = cell.kind === 'number' ? Number(cell.value) : String(cell.value);
            const ok = cell.kind === 'number' ? Number(got) === want : got === want;
            if (!ok) return `الصف الجديد مش مطابق في ${colLetter(cell.col)}: كتبت ${cell.value} وقريت ${got}`;
        }
        return null;
    };
    let problem = null;
    try {
        problem = await verify();
    } catch (e) {
        problem = 'الملف الجديد مش بيتقرا: ' + (e.message || e);
    }
    if (problem) {
        await copyFile(backup, real);
        return { ok: false, refused: `التحقق بعد الكتابة فشل (${problem}). رجّعت الملف زي ما كان من النسخة الاحتياطية.`, backup };
    }
    return {
        ok: true,
        file: real,
        sheet: c.sheet,
        ext: c.ext,
        row: rowNumber,
        cells: plan.cells.map((cell) => ({ ref: `${colLetter(cell.col)}${rowNumber}`, header: c.headers[cell.col], value: cell.value })),
        backup,
        notes: plan.notes
    };
}
