// صورة الدورة: ملخص بيتجدد بعد كل تسجيل. كل رقم جوه بيرجّع لخليته، ومفيش رقم بيتخترع.
import { analyzeFolder } from './analyst.mjs';
import { basename } from 'node:path';

const fmt = (v, d = 0) => (v === null || v === undefined || Number.isNaN(v) ? '—' : Number(v).toFixed(d).replace(/\.0+$/, ''));
const clock = (iso) => new Date(iso).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', hour12: true });

function pickWeight(w) {
    if (!w) return null;
    const unit = w.unit === 'g' ? 'جم' : w.unit === 'kg' ? 'كجم' : '(وحدة مجهولة)';
    return { age: w.age, mean: w.mean, unit, unitInferred: !!w.unitInferred, n: w.n, cvPct: w.cvPct, source: w.source };
}

function compactFolder(a, folder) {
    return {
        folder,
        files: a.files.length,
        used: a.used.length,
        skipped: a.skipped.map((s) => `${s.file} (${s.reason})`),
        unclassified: a.unclassified || [],
        standard: a.standard ? { file: a.standard.file, unit: a.standard.unit || null } : null,
        flocks: (a.flocks || []).map((fl) => {
            const m = fl.metrics || {};
            const weights = (m.weights || []).map(pickWeight).sort((x, y) => x.age - y.age);
            return {
                id: String(fl.id),
                placed: m.placed ? { value: m.placed.value, source: m.placed.source } : null,
                dead: m.totalDead && m.totalDead.value ? { value: m.totalDead.value, source: m.totalDead.source } : null,
                deadPct: m.totalMortalityPct ? { value: m.totalMortalityPct.value, source: m.totalMortalityPct.source } : null,
                feed: null,
                weights,
                latestWeight: weights.length ? weights[weights.length - 1] : null,
                liveKg: m.liveKg ? { age: m.liveKg.age, value: m.liveKg.value, inputs: m.liveKg.inputs } : null,
                fcr: m.fcr ? { age: m.fcr.age, value: m.fcr.value, inputs: m.fcr.inputs } : null,
                costPerKg: m.costPerKg ? { value: m.costPerKg.value, inputs: m.costPerKg.inputs } : null,
                missing: [...new Set(fl.missing || [])],
                issues: fl.issues || []
            };
        })
    };
}

// بيقرا الفولدرات ويطلّع صورة مختصرة. مفيش تخزين مؤقت هنا؛ اللي بينده هو اللي بيقرر.
export async function buildCycle(folders, { overrides = {} } = {}) {
    const out = { at: new Date().toISOString(), folders: [], flocks: 0, warnings: [] };
    for (const folder of folders) {
        try {
            const a = await analyzeFolder(folder, { overrides });
            const c = compactFolder(a, basename(folder) || folder);
            out.folders.push(c);
            out.flocks += c.flocks.length;
            for (const s of c.skipped) out.warnings.push(`${c.folder}: ${s}`);
        } catch (e) {
            out.warnings.push(`${basename(folder) || folder}: مقدرتش أقراها (${e.message || e})`);
        }
    }
    return out;
}

export function renderCycle(cycle, { maxFlocks = 5 } = {}) {
    if (!cycle || !cycle.folders.length) return 'صورة الدورة: مفيش فولدرات مسموحة لسه. ضيف فولدر من أول شاشة.';
    const lines = [`صورة الدورة (آخر تحديث ${clock(cycle.at)})`];
    const multi = cycle.folders.length > 1;
    const all = [];
    for (const f of cycle.folders) for (const fl of f.flocks) all.push({ ...fl, folder: f.folder });
    if (!all.length) lines.push('مفيش صفوف دورة اتقرت من الملفات.');
    for (const fl of all.slice(0, maxFlocks)) {
        const bits = [];
        bits.push(multi ? `${fl.folder} / عنبر ${fl.id}` : `عنبر ${fl.id}`);
        if (fl.placed) bits.push(`مدخل ${fmt(fl.placed.value)}`);
        else bits.push('مدخل مش مسجّل');
        if (fl.dead) bits.push(`نافق ${fmt(fl.dead.value)}${fl.deadPct ? ` (${fmt(fl.deadPct.value, 2)}%)` : ' (النسبة محتاجة عدد المدخل)'}`);
        if (fl.latestWeight) bits.push(`آخر وزن عمر ${fl.latestWeight.age} يوم: ${fmt(fl.latestWeight.mean, 1)} ${fl.latestWeight.unit} (n=${fl.latestWeight.n}${fl.latestWeight.cvPct === null ? '' : `، CV ${fmt(fl.latestWeight.cvPct, 1)}%`})`);
        if (fl.fcr) bits.push(`FCR ${fmt(fl.fcr.value, 3)} عند عمر ${fl.fcr.age}`);
        if (fl.costPerKg) bits.push(`تكلفة الكيلو الحي ${fmt(fl.costPerKg.value, 2)}`);
        lines.push('• ' + bits.join('، '));
    }
    if (all.length > maxFlocks) lines.push(`و ${all.length - maxFlocks} عنبر تاني في الملفات.`);
    const missing = [...new Set(all.flatMap((fl) => fl.missing))];
    if (missing.length) lines.push('ناقص: ' + missing.join('، ') + '.');
    const issues = all.flatMap((fl) => fl.issues.map((i) => (multi ? `${fl.folder} / عنبر ${fl.id}: ${i}` : `عنبر ${fl.id}: ${i}`)));
    if (issues.length) lines.push('تنبيهات: ' + issues.slice(0, 3).join(' | '));
    return lines.join('\n');
}

// الفرق بين صورتين: بيتقال بعد كل تسجيل عشان يبان أثر اللي اتكتب
export function cycleDelta(before, after) {
    if (!before || !after) return [];
    const key = (c) => {
        const m = new Map();
        for (const f of c.folders) for (const fl of f.flocks) m.set(`${f.folder}|${fl.id}`, fl);
        return m;
    };
    const a = key(before);
    const b = key(after);
    const out = [];
    for (const [k, fl] of b) {
        const old = a.get(k);
        const [folder, id] = k.split('|');
        const label = after.folders.length > 1 ? `${folder} / عنبر ${id}` : `عنبر ${id}`;
        if (!old) {
            out.push(`عنبر جديد ظهر في القراءة: ${label}`);
            continue;
        }
        const dOld = old.dead ? old.dead.value : 0;
        const dNew = fl.dead ? fl.dead.value : 0;
        if (dNew !== dOld) out.push(`${label}: إجمالي النافق ${fmt(dOld)} ← ${fmt(dNew)}${fl.deadPct ? ` (${fmt(fl.deadPct.value, 2)}%)` : ''}`);
        const wOld = old.latestWeight ? `${old.latestWeight.age}` : '—';
        const wNew = fl.latestWeight ? `${fl.latestWeight.age}` : '—';
        if (wNew !== wOld) out.push(`${label}: آخر وزن بقى عمر ${wNew} يوم${fl.latestWeight ? ` (${fmt(fl.latestWeight.mean, 1)} ${fl.latestWeight.unit})` : ''}`);
        const pOld = old.placed ? old.placed.value : null;
        const pNew = fl.placed ? fl.placed.value : null;
        if (pNew !== null && pNew !== pOld) out.push(`${label}: عدد المدخل بقى ${fmt(pNew)}`);
    }
    return out;
}
