// جو: تطبيق التليفون. الكلام بيتفهم على الجهاز (Nawah)، والفهم والردود على موديل مستضاف،
// والمحلي احتياطي. أي كتابة في ملف بتستنى تأكيد صريح.
import { loadNawah } from './stt-nawah.js';
import { understand, askWithSources, localUnderstand, PROVIDERS } from './llm.mjs';
import { readSpreadsheet } from './sheet/index.js';

const $ = (s) => document.querySelector(s);
const store = {
    get(k, d) { try { const v = localStorage.getItem('jaw.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('jaw.' + k, JSON.stringify(v)); } catch {} }
};
const state = {
    settings: store.get('settings', { provider: 'gemini', model: PROVIDERS.gemini.defaultModel, key: '' }),
    sheet: null,
    rows: store.get('rows', []),
    profile: store.get('profile', {}),
    recorder: null,
    chunks: [],
    stt: null,
    busy: false
};

function status(t, isErr) {
    $('#status').textContent = t || '';
    $('#status').className = isErr ? 'err' : 'hint';
}
function bubble(text, cls = 'card') {
    const d = document.createElement('div');
    d.className = cls;
    d.textContent = text;
    $('#log').appendChild(d);
    $('#log').scrollTop = $('#log').scrollHeight;
    return d;
}
function sourcesBlock(sources) {
    if (!sources || !sources.length) return;
    const d = document.createElement('div');
    d.className = 'src card';
    d.textContent = 'المصادر:';
    for (const s of sources) {
        const a = document.createElement('a');
        a.href = s.uri;
        a.target = '_blank';
        a.rel = 'noopener';
        a.textContent = s.title || s.uri;
        d.appendChild(document.createElement('br'));
        d.appendChild(a);
    }
    $('#log').appendChild(d);
}

// ---------- التسجيل: PCM خام ثم WAV 16 كيلو هرتز أحادي ----------
function toWav(samples, rate) {
    const n = samples.length;
    const buf = new ArrayBuffer(44 + n * 2);
    const v = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE');
    str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) {
        const s = Math.max(-1, Math.min(1, samples[i]));
        v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return new Uint8Array(buf);
}
function resample(input, from, to) {
    if (from === to) return input;
    const ratio = from / to;
    const out = new Float32Array(Math.floor(input.length / ratio));
    for (let i = 0; i < out.length; i++) {
        const pos = i * ratio;
        const i0 = Math.floor(pos);
        const i1 = Math.min(i0 + 1, input.length - 1);
        out[i] = input[i0] + (input[i1] - input[i0]) * (pos - i0);
    }
    return out;
}
async function startRec() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    const ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    state.chunks = [];
    proc.onaudioprocess = (e) => state.chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    src.connect(proc);
    proc.connect(ctx.destination);
    state.recorder = { stream, ctx, proc, src, rate: ctx.sampleRate };
    $('#mic').classList.add('rec');
    status('بسجل… اضغط تاني لما تخلص.');
}
async function stopRec() {
    const r = state.recorder;
    if (!r) return null;
    $('#mic').classList.remove('rec');
    r.proc.disconnect(); r.src.disconnect();
    r.stream.getTracks().forEach((t) => t.stop());
    await r.ctx.close();
    state.recorder = null;
    const total = state.chunks.reduce((s, c) => s + c.length, 0);
    const all = new Float32Array(total);
    let off = 0;
    for (const c of state.chunks) { all.set(c, off); off += c.length; }
    const pcm = resample(all, r.rate, 16000);
    return pcm;
}

async function ensureStt() {
    if (state.stt) return state.stt;
    status('بحمّل نموذج الكلام (مرة واحدة، حوالي 69 ميجا)…');
    const ort = await import('https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.2/dist/ort.min.mjs');
    ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.2/dist/';
    ort.env.wasm.numThreads = 1;
    const base = new URLSearchParams(location.search).get('model') || 'https://huggingface.co/oddadmix/Nawah-ASR-60M-Max-Arabic-ONNX/resolve/main/';
    state.stt = await loadNawah({ ort, baseUrl: base });
    return state.stt;
}

// ---------- صورة الدورة من سجل التطبيق + الملف اللي اتقرا ----------
// ملخص اللي التطبيق اتعلمه عن المستخدم وملفاته. مفيش أي افتراض مسبق عن شغله.
function cycleText() {
    const byField = new Map();
    for (const r of state.rows) {
        const k = r.field + (r.house ? ' / ' + r.house : '');
        byField.set(k, (byField.get(k) || 0) + Number(r.amount || 0));
    }
    const parts = [];
    const p = state.profile || {};
    if (p.name || p.work) parts.push('المستخدم: ' + [p.name, p.work].filter(Boolean).join(' — '));
    if (state.sheet) parts.push(`آخر ملف اتقرا: ${state.sheet.name} — ${state.sheet.rows} صف، الأعمدة: ${state.sheet.headers.join('، ')}`);
    if (byField.size) parts.push('اللي اتسجل من التطبيق:\n' + [...byField.entries()].map(([k, v]) => `• ${k}: ${v}`).join('\n'));
    else parts.push('مفيش تسجيلات في التطبيق لسه.');
    return parts.join('\n\n');
}

// ---------- المسار الأساسي ----------
async function handleText(text, { spoke = false } = {}) {
    if (!text || state.busy) return;
    state.busy = true;
    bubble(text, 'card me');
    const thinking = bubble('بفكر…');
    try {
        const named = /(?:اسمي|انا اسمي|أنا اسمي)\s+([^\n]{2,40})/.exec(text);
        if (named) {
            state.profile = { ...state.profile, name: named[1].trim() };
            store.set('profile', state.profile);
        }
        const res = await understand({
            text,
            provider: state.settings.provider,
            model: state.settings.model || PROVIDERS[state.settings.provider].defaultModel,
            apiKey: state.settings.key,
            context: cycleText()
        });
        thinking.remove();
        if (res.profile && Object.keys(res.profile).length) {
            state.profile = { ...state.profile, ...res.profile };
            store.set('profile', state.profile);
        }
        if (res.intent === 'log') {
            const v = res.values;
            const card = bubble(`${res.reply}\n\nهسجل: ${v.field === 'dead' ? 'نافق' : v.field === 'feed' ? 'علف' : v.field === 'weight' ? 'وزن' : 'دواء'} ${v.amount}${v.house ? ' في عنبر ' + v.house : ''}.\nمش هكتب حاجة غير لما تأكد.`);
            const row = document.createElement('div');
            row.className = 'row';
            const ok = document.createElement('button');
            ok.className = 'act';
            ok.textContent = 'أكد التسجيل';
            const no = document.createElement('button');
            no.className = 'alt';
            no.textContent = 'ألغِ';
            ok.onclick = () => {
                state.rows.push({ ...v, at: new Date().toISOString(), source: res.source });
                store.set('rows', state.rows);
                card.textContent = `اتسجل في سجل التطبيق: ${v.field} ${v.amount}${v.house ? ' عنبر ' + v.house : ''}.\n\n${cycleText()}`;
                row.remove();
            };
            no.onclick = () => { card.textContent = 'تمام، مفيش حاجة اتسجلت.'; row.remove(); };
            row.append(ok, no);
            $('#log').appendChild(row);
        } else if (res.intent === 'ask_cycle') {
            bubble(cycleText());
        } else {
            bubble(res.reply || 'مش فاهم الطلب. جرّب: «عنبر 1 نافق 7».');
            if (res.source === 'local') status('الرد ده من الفهم المحلي' + (res.reason ? ' (' + res.reason + ')' : ''));
            const ask = document.createElement('button');
            ask.className = 'act';
            ask.textContent = 'دوّر على النت';
            ask.style.marginTop = '6px';
            ask.onclick = async () => {
                ask.disabled = true;
                status('بدور…');
                try {
                    const g = await askWithSources({
                        question: text,
                        provider: state.settings.provider,
                        model: state.settings.model || PROVIDERS[state.settings.provider].defaultModel,
                        apiKey: state.settings.key,
                        context: cycleText()
                    });
                    bubble(g.text || 'مالقيتش معلومة محدثة.');
                    sourcesBlock(g.sources);
                    status(g.sources.length ? '' : 'الإجابة دي من غير مصادر — خد بالك.');
                } catch (e) {
                    status(e.message || 'البحث مش راضي يشتغل.', true);
                }
                ask.disabled = false;
            };
            $('#log').appendChild(ask);
        }
    } catch (e) {
        thinking.remove();
        bubble('حصل خطأ: ' + (e.message || e), 'card err');
    }
    state.busy = false;
}

$('#mic').onclick = async () => {
    if (state.busy) return;
    try {
        if (state.recorder) {
            const pcm = await stopRec();
            if (!pcm || pcm.length < 4000) return status('التسجيل قصير جدًا.', true);
            status('بفرّغ الكلام…');
            const stt = await ensureStt();
            const r = await stt.transcribe(pcm);
            if (!r.text) return status('مفهمتش كلام. جرّب تاني أو اكتب.', true);
            status('');
            await handleText(r.text, { spoke: true });
        } else {
            await startRec();
        }
    } catch (e) {
        status(e.message || 'الميكروفون مش راضي يفتح.', true);
        if (state.recorder) await stopRec().catch(() => {});
    }
};
$('#send').onclick = () => {
    const t = $('#type').value.trim();
    if (!t) return;
    $('#type').value = '';
    handleText(t);
};

// ---------- الإعدادات ----------
const sel = $('#provider');
for (const [k, v] of Object.entries(PROVIDERS)) {
    const o = document.createElement('option');
    o.value = k;
    o.textContent = v.label;
    sel.appendChild(o);
}
function paintSettings() {
    sel.value = state.settings.provider;
    $('#model').value = state.settings.model || PROVIDERS[state.settings.provider].defaultModel;
    $('#key').value = state.settings.key || '';
    const p = PROVIDERS[state.settings.provider];
    $('#keyhelp').textContent = p.notes + (p.keyUrl ? ' — المفتاح من: ' + p.keyUrl : '');
}
sel.onchange = () => { state.settings.provider = sel.value; state.settings.model = PROVIDERS[sel.value].defaultModel; paintSettings(); };
$('#gear').onclick = () => { paintSettings(); $('#settings').hidden = false; };
$('#close').onclick = () => { $('#settings').hidden = true; };
$('#save').onclick = () => {
    state.settings = { provider: sel.value, model: $('#model').value.trim(), key: $('#key').value.trim() };
    store.set('settings', state.settings);
    $('#settings').hidden = true;
    status('اتحفظ على التليفون.');
};
$('#sheet').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
        $('#sheetinfo').textContent = 'بقرا الملف…';
        const bytes = new Uint8Array(await file.arrayBuffer());
        const res = await readSpreadsheet({ name: file.name, bytes });
        const t = res.tables[0];
        state.sheet = { name: file.name, rows: t.rows.length, headers: t.headers, sheet: t.name };
        $('#sheetinfo').textContent = `${file.name}: ورقة «${t.name}»، ${t.rows.length} صف، ${t.headers.length} عمود.`;
    } catch (err) {
        $('#sheetinfo').textContent = 'مقدرتش أقرا الملف: ' + (err.message || err);
    }
};

if (!state.settings.key) {
    status('مفيش مفتاح لسه. افتح الإعدادات والصق مفتاح Gemini المجاني.');
}
paintSettings();
window.__jaw = { handleText, state, cycleText };
