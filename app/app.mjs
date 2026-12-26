// كلهم: تطبيق التليفون. الكلام بيتفهم على الجهاز (Nawah)، والفهم والردود على موديل مستضاف،
// والمحلي احتياطي. أي كتابة في ملف بتستنى تأكيد صريح.
import { loadNawah, modelSize, isModelCached } from './stt-nawah.js?v=110';
import { understand, askWithSources, webAnswer, chatReply, chatReplyStream, callReply, callReplyStream, localUnderstand, complete, VISION_PROMPT, PROVIDERS } from './llm.mjs?v=119';
import { extractWav, transcribeWav, fmtTime } from './audio.mjs?v=110';
import { readSpreadsheet } from './sheet/index.js?v=110';
import { buildXlsx } from './sheet/write.js?v=110';

const $ = (s) => document.querySelector(s);
const store = {
    get(k, d) { try { const v = localStorage.getItem('jaw.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('jaw.' + k, JSON.stringify(v)); } catch {} }
};
// ---------- القفل: كود ٦ أرقام على الجهاز، والسيرفر بيحفظ الهاش بس ----------
const WORKER_BASE = 'https://kolahm.mohamed18mansour1998.workers.dev';
const rawFetch = window.fetch.bind(window);
function lockDevice() {
    let d = store.get('lockDevice', '');
    if (!d || String(d).length < 16) {
        const rnd = (crypto.getRandomValues(new Uint8Array(24)) || []).reduce(function (a, b) { return a + b.toString(16).padStart(2, '0'); }, '');
        d = rnd;
        store.set('lockDevice', d);
    }
    return String(d);
}
// كل طلب رايح للسيرفر بياخد الكود معاه، والكود نفسه في المتصفح بس
window.fetch = function (u, o) {
    const url = typeof u === 'string' ? u : ((u && u.url) || '');
    if (url.indexOf(WORKER_BASE) === 0) {
        const code = store.get('lockCode', '');
        const opts = Object.assign({}, o || {});
        const h = Object.assign({}, (o && o.headers) || {});
        if (code) h['x-kolahm-code'] = String(code);
        opts.headers = h;
        return rawFetch(u, opts);
    }
    return rawFetch(u, o);
};
async function lockApi(act, extra) {
    const res = await rawFetch(WORKER_BASE + '/lock', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(Object.assign({ act: act, device: lockDevice() }, extra || {}))
    });
    let j = {};
    try { j = await res.json(); } catch (e) {}
    return Object.assign({ status: res.status }, j);
}
let lockOpen = true;
function lockShow(on) {
    lockOpen = !!on;
    const el = $('#lock');
    if (el) el.hidden = !on;
}
function lockError(t) { const e = $('#lockErr'); if (e) e.textContent = t || ''; }
function lockSetupMode(on) {
    $('#lockCode2').hidden = !on;
    $('#lockForgot').hidden = on;
    $('#lockTitle').textContent = on ? 'اقفل التطبيق بكود' : 'كلهم مقفول';
    $('#lockMsg').textContent = on
        ? 'اكتب كود من ٦ أرقام مرتين. الكود بيفضل على الجهاز ده، والسيرفر بيحفظ شكله المشفّر بس.'
        : 'اكتب الكود اللي عملته عشان تفتح التطبيق.';
    $('#lockGo').textContent = on ? 'احفظ الكود' : 'افتح';
}
let lockMode = 'unlock';
async function lockBoot() {
    let st = {};
    try { st = await lockApi('state'); } catch (e) { st = {}; }
    if (st.locked === false || st.status === 428) { lockMode = 'setup'; lockSetupMode(true); lockShow(true); return; }
    if (st.locked === true) {
        const local = store.get('lockCode', '');
        if (local) {
            const v = await lockApi('verify', { code: local }).catch(function () { return {}; });
            if (v && v.ok) { lockShow(false); loadOwnerProfile(); return; }
            store.set('lockCode', '');
        }
        lockMode = 'unlock';
        lockSetupMode(false);
        lockShow(true);
        return;
    }
    // السيرفر مش راضي يرد: الباب بيفضل مقفول، ومفيش رسالة بتتبعت قبل ما نعرف الحالة
    lockMode = 'unlock';
    lockSetupMode(false);
    lockError('مش قادر أوصل للسيرفر دلوقتي. جرّب تاني.');
    lockShow(true);
}
async function lockSubmit() {
    const a = String($('#lockCode').value || '').trim();
    lockError('');
    if (!/^[0-9]{6}$/.test(a)) { lockError('الكود ٦ أرقام بالظبط.'); return; }
    if (lockMode === 'setup') {
        const b = String($('#lockCode2').value || '').trim();
        if (a !== b) { lockError('الكودين مش زي بعض.'); return; }
        const r = await lockApi('setup', { code: a });
        if (r.ok) { store.set('lockCode', a); lockShow(false); loadOwnerProfile(); return; }
        if (r.error === 'exists') { lockMode = 'unlock'; lockSetupMode(false); lockError('فيه كود متسجل بالفعل. اكتبه.'); return; }
        lockError('مش عارف أحفظ الكود دلوقتي. جرّب تاني.');
        return;
    }
    if (lockMode === 'change') {
        const nb = String($('#lockCode2').value || '').trim();
        if (!/^[0-9]{6}$/.test(nb)) { lockError('الكود الجديد ٦ أرقام.'); return; }
        const rc = await lockApi('change', { code: a, newCode: nb });
        if (rc.ok) { store.set('lockCode', nb); lockShow(false); status('اتغير الكود.'); return; }
        lockError('الكود القديم مش صح.');
        return;
    }
    const v = await lockApi('verify', { code: a }).catch(function () { return {}; });
    if (v.ok) { store.set('lockCode', a); lockShow(false); loadOwnerProfile(); return; }
    if (!v.status) { lockBoot(); return; }
    lockError('الكود مش صح.');
}
async function lockForgot() {
    const r = await lockApi('reset');
    if (r.ok) { lockMode = 'setup'; lockSetupMode(true); lockError('اتفتح. اكتب كود جديد.'); }
    else lockError('الاسترجاع ده بيشتغل من الجهاز اللي عمل الكود بس.');
}
const state = {
    settings: store.get('settings', { provider: 'kolahm', model: PROVIDERS.kolahm.defaultModel, key: '', baseUrl: '' }),
    deviceId: store.get('deviceId', ''),
    sheet: null,
    sheetTable: null,
    sheetDirty: false,
    rows: store.get('rows', []),
    profile: store.get('profile', {}),
    persona: store.get('persona', { name: 'كلهم', avatar: '' }),
    voice: store.get('voice', true),
    voiceName: store.get('voiceName', ''),
    speech: { phase: 'idle', pct: 0, sizeMB: 0 },
    memories: store.get('memories', []),
    history: store.get('history', []),
    heard: store.get('heard', []),
    lastFallback: '',
    reminders: [],
    lastDone: '',
    recorder: null,
    chunks: [],
    stt: null,
    busy: false
};
// ترحيل: إعدادات قديمة بمزوّد محتاج مفتاح ومفيش مفتاح → نرجع للمجاني بدل ما التطبيق يفضل ساكت
(function migrateSettings() {
    const s = state.settings || {};
    const spec = PROVIDERS[s.provider];
    if (spec && !spec.keyless && !s.key) {
        state.settings = { ...s, provider: 'kolahm', model: PROVIDERS.kolahm.defaultModel, key: '', baseUrl: '' };
        store.set('settings', state.settings);
    }
    if (s.provider === 'keyless' || s.provider === 'pollinations') {
        state.settings = { ...s, provider: 'kolahm', model: PROVIDERS.kolahm.defaultModel };
        store.set('settings', state.settings);
    }
})();


// ---------- الكلام بصوت عالي: أي رد بيتقرا، عشان اللي مبيقراش يستخدمه ----------
let arVoice = null;
function allVoices() {
    if (typeof speechSynthesis === 'undefined') return [];
    return speechSynthesis.getVoices() || [];
}
function pickVoice() {
    const voices = allVoices();
    if (state.voiceName) {
        const chosen = voices.find((v) => v.name === state.voiceName);
        if (chosen) { arVoice = chosen; return arVoice; }
    }
    const ar = voices.filter((v) => /^ar/i.test(v.lang || ''));
    // العربي المصري الأول، وبعده أي عربي. لو مفيش عربي خالص منختارش صوت بلغة تانية
    const eg = ar.filter((v) => /ar[-_]EG/i.test(v.lang || ''));
    arVoice = eg[0] || ar[0] || null;
    return arVoice;
}
// اسم الصوت بيظهر بالعربي: اللهجة على الجهاز، من غير كود لغة ولا اسم إنجليزي
const LANG_AR = { eg: 'مصري', sa: 'سعودي', ae: 'إماراتي', ma: 'مغربي', dz: 'جزائري', tn: 'تونسي', jo: 'أردني', lb: 'لبناني', iq: 'عراقي', kw: 'كويتي', qa: 'قطري', bh: 'بحريني', om: 'عماني', sy: 'سوري', ye: 'يمني', ps: 'فلسطيني', sd: 'سوداني', ly: 'ليبي' };
function voiceLabel(v, seen, isArabic) {
    const parts = String(v.lang || '').toLowerCase().split(/[-_]/);
    const base = isArabic ? (LANG_AR[parts[1] || ''] || 'عربي') : 'صوت';
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    const online = v.localService === false ? ' (أونلاين)' : '';
    return n === 1 ? `${base}${online}` : `${base} ${n}${online}`;
}
function paintVoicePicker() {
    const sel = $('#voicePick');
    if (!sel) return;
    const voices = allVoices();
    const ar = voices.filter((v) => /^ar/i.test(v.lang || ''));
    sel.innerHTML = '';
    const auto = document.createElement('option');
    auto.value = '';
    auto.textContent = ar.length ? 'تلقائي (أحسن عربي على الجهاز)' : 'تلقائي';
    sel.appendChild(auto);
    const sorted = ar.slice().sort(function (a, b) { return (/ar[-_]EG/i.test(a.lang || '') ? 0 : 1) - (/ar[-_]EG/i.test(b.lang || '') ? 0 : 1); });
    const list = ar.length ? sorted : voices;
    const seen = new Map();
    for (const v of list) {
        const o = document.createElement('option');
        o.value = v.name;
        o.textContent = voiceLabel(v, seen, ar.length > 0);
        sel.appendChild(o);
    }
    sel.value = state.voiceName || '';
    const help = $('#voiceHelp');
    if (help) {
        help.textContent = ar.length
            ? `${ar.length} صوت عربي متاح على الجهاز. لو الصوت مش حلو: من إعدادات الأندرويد ← النطق وتحويل النص لكلام ← نزّل حزمة الصوت العربي، وارجع هنا.`
            : 'مفيش صوت عربي على الجهاز. من إعدادات الأندرويد نزّل حزمة الصوت العربي، وبعدها هيظهر هنا.';
    }
}
if (typeof speechSynthesis !== 'undefined') {
    pickVoice();
    speechSynthesis.onvoiceschanged = () => { pickVoice(); paintVoicePicker(); };
}
function speakable(text) {
    return String(text || '')
        .replace(/https?:\/\/\S+/g, '')
        .replace(/^\s*[•\-*]\s*/gm, '')
        .replace(/[*_`#]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 600);
}
// ---------- الصوت: صوت طبيعي من السيرفر الأول، وصوت الجهاز احتياطي ----------
const cloudVoice = { queue: Promise.resolve(), audio: null, dead: 0 };
function stopCloudVoice() {
    if (cloudVoice.audio) { try { cloudVoice.audio.pause(); } catch (e) {} cloudVoice.audio = null; }
}
function sayCloud(text) {
    const run = cloudVoice.queue.then(function () {
        return new Promise(function (resolve) {
            if (cloudVoice.dead && Date.now() < cloudVoice.dead) { resolve(false); return; }
            fetch(WORKER_BASE + '/tts', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ text: String(text).slice(0, 800) })
            }).then(function (r) {
                if (!r.ok) { cloudVoice.dead = Date.now() + 45000; resolve(false); return null; }
                return r.blob();
            }).then(function (b) {
                if (!b || !b.size) { resolve(false); return; }
                const a = new Audio(URL.createObjectURL(b));
                cloudVoice.audio = a;
                const fin = function () { cloudVoice.audio = null; resolve(true); };
                a.onended = fin; a.onerror = fin;
                a.play().catch(function () { fin(); });
            }).catch(function () { resolve(false); });
        });
    });
    cloudVoice.queue = run.then(function () {}, function () {});
    return run;
}
function speak(text, { onend = null, append = false } = {}) {
    if (!state.voice) { if (onend) onend(); return; }
    const clean = speakable(text);
    if (!clean) { if (onend) onend(); return; }
    if (!append) stopCloudVoice();
    sayCloud(clean).then(function (ok) {
        if (ok) { if (onend) onend(); return; }
        deviceSpeak(clean, { onend: onend, append: append });
    });
}
function deviceSpeak(clean, { onend = null, append = false } = {}) {
    if (typeof speechSynthesis === 'undefined') { if (onend) onend(); return; }
    try {
        if (!append) speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(clean);
        const v = arVoice || pickVoice();
        if (v) u.voice = v;
        u.lang = v ? v.lang : 'ar-EG';
        u.rate = 0.98;
        u.pitch = 1;
        if (onend) u.onend = onend;
        speechSynthesis.speak(u);
    } catch {}
}

// ---------- لحظة قابلة للمشاركة: اللي المساعد عمله، بضغطة واحدة ----------
const SHARE_LINK = 'https://mohamedmansour1998.github.io/jaw/app/';
function rememberDone(text) {
    state.lastDone = String(text || '').trim().slice(0, 300);
    $('#share').hidden = !state.lastDone;
}
async function shareLast() {
    if (!state.lastDone) return;
    const text = `${state.lastDone}\n\nجرّب كلهم (مجاني): ${SHARE_LINK}`;
    try {
        if (navigator.share) {
            await navigator.share({ title: 'كلهم', text });
            status('اتشاركت.');
            return;
        }
        await navigator.clipboard.writeText(text);
        status('اتنسخ. الصقه في أي مكان.');
        speak('اتنسخ. الصقه في أي مكان.');
    } catch (e) {
        if (e && e.name === 'AbortError') return;
        status('مقدرتش أفتح المشاركة. جرّب تاني.', true);
    }
}

function status(t, isErr) {
    $('#status').textContent = t || '';
    $('#status').className = isErr ? 'err' : 'hint';
}
function stamp() {
    const d = new Date();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
}
function bubble(text, cls = 'card') {
    const d = document.createElement('div');
    d.className = cls;
    const body = document.createElement('span');
    body.textContent = text;
    const t = document.createElement('span');
    t.className = 't';
    t.textContent = stamp();
    d.append(body, t);
    $('#log').appendChild(d);
    $('#log').scrollTop = $('#log').scrollHeight;
    if (!/\bme\b/.test(cls)) speak(text);
    return d;
}
function streamBubble() {
    const d = document.createElement('div');
    d.className = 'card';
    const body = document.createElement('span');
    const t = document.createElement('span');
    t.className = 't';
    t.textContent = stamp();
    d.append(body, t);
    $('#log').appendChild(d);
    let shown = '';
    return {
        el: d,
        set: function (txt) {
            shown = String(txt || '');
            body.textContent = shown;
            $('#log').scrollTop = $('#log').scrollHeight;
        },
        finish: function (txt) {
            const fin = String(txt || shown || '').trim();
            if (fin) body.textContent = fin;
            $('#log').scrollTop = $('#log').scrollHeight;
            if (fin) speak(fin);
            return fin;
        }
    };
}
function imageCard(url) {
    const d = document.createElement('div');
    d.className = 'card imgcard';
    const im = document.createElement('img');
    im.src = url;
    im.alt = 'صورة';
    im.style.maxWidth = '100%';
    im.style.borderRadius = '12px';
    im.style.display = 'block';
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    a.setAttribute('download', 'kolahm.jpg');
    a.textContent = 'نزّل الصورة';
    a.style.display = 'inline-block';
    a.style.marginTop = '8px';
    a.style.fontSize = '14px';
    d.append(im, a);
    $('#log').appendChild(d);
    $('#log').scrollTop = $('#log').scrollHeight;
    return { card: d, img: im };
}
let lastImageAt = 0;
async function fetchImageBlob(url) {
    let res;
    try { res = await fetch(url, { cache: 'no-store' }); } catch (e) { return { ok: false, why: 'net' }; }
    const ct = res.headers.get('content-type') || '';
    if (res.ok && ct.indexOf('image/') === 0) {
        try { const blob = await res.blob(); if (blob && blob.size > 2000) return { ok: true, blob: blob }; } catch (e) {}
        return { ok: false, why: 'blob' };
    }
    const ra = parseInt(res.headers.get('retry-after') || '0', 10);
    return { ok: false, why: 'http' + res.status, retryAfter: isNaN(ra) ? 0 : ra };
}
// الصورة من سيرفر كلهم نفسه (Workers AI): من غير مفتاح ولا حد 45 ثانية
const IMAGE_WORKER = 'https://kolahm.mohamed18mansour1998.workers.dev/image';
async function fetchWorkerImage(prompt) {
    const url = (state.settings.baseUrl || '').replace(/\/+$/, '') || IMAGE_WORKER.replace('/image', '');
    let res;
    try {
        res = await fetch(url.replace(/\/+$/, '') + '/image', {
            method: 'POST',
            cache: 'no-store',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ prompt: String(prompt || '').slice(0, 400), steps: 4 })
        });
    } catch (e) { return { ok: false, why: 'net' }; }
    const ct = res.headers.get('content-type') || '';
    if (res.ok && ct.indexOf('image/') === 0) {
        try { const blob = await res.blob(); if (blob && blob.size > 2000) return { ok: true, blob: blob }; } catch (e) {}
        return { ok: false, why: 'blob' };
    }
    let why = 'http' + res.status;
    try {
        const j = await res.json();
        if (j && /neuron/i.test(String(j.msg || ''))) why = 'quota';
        else if (j && j.error) why = String(j.error);
    } catch (e) {}
    return { ok: false, why: why };
}
async function imageAnswer(text) {
    const stop = function () {};
    let en = '';
    try {
        en = await chatReply({
            text: 'حوّل طلب الصورة ده لوصف انجليزي قصير للرسم (سطر واحد، أقل من 200 حرف، وصف بصري بس من غير أي كلام تاني):\n' + text,
            history: [], memories: [], facts: 'ردّ بس بوصف انجليزي واحد. ممنوع أي شرح أو ترجمة أو علامات تنصيص.',
            baseUrl: state.settings.baseUrl, timeoutMs: 12000
        });
    } catch (e) { en = ''; }
    en = String(en || '').replace(/^["'`]+|["'`]+$/g, '').replace(/\s+/g, ' ').trim();
    if (!en) en = text;
    // الأول سيرفر كلهم (Workers AI): صور ورا بعض من غير استنى
    let got = await fetchWorkerImage(en.slice(0, 300));
    const firstWhy = got.why || '';
    if (!got.ok) got = await fetchWorkerImage(en.slice(0, 300));
    if (!got.ok) {
        // الاحتياطي: بوليناشنز، بفاصل 20 ثانية، وبنجرب تاني لو قال استنى أو الخدمة مشغولة
        const base = 'https://image.pollinations.ai/prompt/' + encodeURIComponent(en.slice(0, 300)) + '?width=1024&height=1024&nologo=true&seed=' + Math.floor(Math.random() * 1000000);
        const gap = 20000 - (Date.now() - lastImageAt);
        if (gap > 0 && gap < 20000) await new Promise(function (r) { setTimeout(r, gap); });
        lastImageAt = Date.now();
        got = await fetchImageBlob(base);
        for (let tryNo = 0; tryNo < 2 && !got.ok; tryNo++) {
            const w = got.retryAfter && got.retryAfter <= 40 ? got.retryAfter * 1000 : 10000;
            await new Promise(function (r) { setTimeout(r, w); });
            lastImageAt = Date.now();
            got = await fetchImageBlob(base);
        }
    }
    stop();
    if (!got.ok) {
        if (firstWhy === 'quota') bubble('الصور بتاعت النهاردة خلصت (الحد اليومي). بترجع تاني بعد نص الليل.');
        else bubble('الصورة ما طلعتش، الخدمة مشغولة دلوقتي. تحب أجرّب تاني؟');
        rememberTurn(text, 'الصورة ما طلعتش');
        return;
    }
    const objUrl = URL.createObjectURL(got.blob);
    const made = imageCard(objUrl);
    made.img.onerror = function () { try { made.card.remove(); } catch (e) {} bubble('الصورة ما طلعتش. تحب أجرّب تاني؟'); };
    rememberTurn(text, 'صورة');
    return;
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

// ---------- اتصال بحساب Kado بضغطة: OAuth PKCE، من غير أي مفتاح يتنسخ ----------
const KADO_CLIENT_ID = 'app_EPlVzbLEn8XctY3c4AtGkQ';
const KADO_REDIRECT = 'https://mohamedmansour1998.github.io/jaw/app/';
function b64url(bytes) {
    let s = '';
    for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function startKadoConnect() {
    const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
    localStorage.setItem('kolahm.pkce', JSON.stringify({ verifier, state, at: Date.now() }));
    const u = new URL('https://kado.so/oauth/authorize');
    u.searchParams.set('response_type', 'code');
    u.searchParams.set('client_id', KADO_CLIENT_ID);
    u.searchParams.set('redirect_uri', KADO_REDIRECT);
    u.searchParams.set('code_challenge', b64url(digest));
    u.searchParams.set('code_challenge_method', 'S256');
    u.searchParams.set('scope', 'llm:inference');
    u.searchParams.set('state', state);
    location.href = u.toString();
}
// الرجوع من Kado: بنبدّل الكود بتوكن، والتوكن بيتخزن على الجهاز
async function finishKadoConnect() {
    const q = new URLSearchParams(location.search);
    const code = q.get('code');
    const stateParam = q.get('state');
    if (!code) {
        if (q.get('error')) { status('الاتصال بالحساب ما تمّش. جرّب تاني.', true); return true; }
        return false;
    }
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem('kolahm.pkce') || '{}'); } catch {}
    localStorage.removeItem('kolahm.pkce');
    const fresh = saved && saved.at && Date.now() - saved.at < 10 * 60 * 1000;
    history.replaceState(null, '', location.pathname);
    if (!stateParam || !fresh || stateParam !== saved.state) {
        connectMsg('الرجوع من الحساب مش مظبوط. جرّب الاتصال تاني.');
        return true;
    }
    try {
        const res = await fetch('https://api.kado.so/oauth/token', {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                grant_type: 'authorization_code',
                client_id: KADO_CLIENT_ID,
                code,
                redirect_uri: KADO_REDIRECT,
                code_verifier: saved.verifier
            })
        });
        const raw = await res.text();
        let j = {};
        try { j = JSON.parse(raw); } catch {}
        if (!res.ok || !j.access_token) {
            const why = j.error_description || j.error || j.message || raw.slice(0, 160) || 'مفيش توكن';
            throw new Error('(' + res.status + ') ' + why);
        }
        state.settings = { ...state.settings, provider: 'kado', model: PROVIDERS.kado.defaultModel, key: j.access_token };
        store.set('settings', state.settings);
        paintSettings();
        status('اتوصل بالحساب. جاهز.');
        speak('اتوصلت بحسابك. جاهز.');
    } catch (e) {
        connectMsg('الاتصال مش راضي يخلص. جرّب تاني بعد شوية.');
    }
    return true;
}

// ---------- وضع المكالمة: يسمع باستمرار، يرد بصوت، ويقف لو المستخدم قاطعه ----------
const call = { stream: null, ctx: null, node: null, listening: false, speaking: false, buf: [], quietMs: 0, voicedMs: 0, busy: false };

function callState(text) { const el = $('#callState'); if (el) el.textContent = text; }

async function startCall() {
    $('#call').hidden = false;
    callState('');
    try {
        call.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        call.ctx = new (window.AudioContext || window.webkitAudioContext)();
        const src = call.ctx.createMediaStreamSource(call.stream);
        call.node = call.ctx.createScriptProcessor(4096, 1, 1);
        call.node.onaudioprocess = onCallAudio;
        src.connect(call.node);
        call.node.connect(call.ctx.destination);
        call.listening = true;
        $('#call').classList.add('listening');
    } catch (e) {
        callState('الميكروفون مش راضي يفتح');
        speak('الميكروفون مش راضي يفتح.');
    }
}

function stopCall() {
    call.listening = false;
    $('#call').classList.remove('listening');
    try { if (call.node) call.node.disconnect(); } catch {}
    try { if (call.ctx) call.ctx.close(); } catch {}
    try { if (call.stream) call.stream.getTracks().forEach((t) => t.stop()); } catch {}
    call.node = call.ctx = call.stream = null;
    call.buf = [];
    stopCloudVoice();
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    $('#call').hidden = true;
    const sb = $('#callSay');
    if (sb) sb.textContent = '';
    callState('');
}

function rmsOf(block) {
    let s = 0;
    for (let i = 0; i < block.length; i++) s += block[i] * block[i];
    return Math.sqrt(s / block.length);
}

function onCallAudio(ev) {
    if (!call.listening) return;
    const block = ev.inputBuffer.getChannelData(0);
    const rms = rmsOf(block);
    const now = performance.now();
    // لو بيتكلم وهو بيرد: نسكت ونسمعه
    if (rms > 0.03 && call.speaking) {
        try { speechSynthesis.cancel(); } catch {}
        stopCloudVoice();
        call.speaking = false;
        callState('');
    }
    if (rms > 0.02) {
        call.voicedMs += 85;
        call.quietMs = 0;
        call.buf.push(new Float32Array(block));
        callState('');
    } else if (call.buf.length) {
        call.quietMs += 85;
        call.buf.push(new Float32Array(block));
        if (call.quietMs > 450 && !call.busy) {
            const pcm = concatAndResample(call.buf, call.ctx.sampleRate);
            call.buf = [];
            call.quietMs = 0;
            if (pcm.length > 8000) runCallTurn(pcm);
        }
    }
    if (call.buf.length > 800) { call.buf.shift(); }
}

// الصوت بيروح للسيرفر يتحول كلام في أقل من نص ثانية، وموديل الجهاز بقى احتياطي
function pcmToWav(pcm, rate) {
    const n = pcm.length;
    const buf = new ArrayBuffer(44 + n * 2);
    const v = new DataView(buf);
    const wr = function (o, s) { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    wr(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); wr(8, 'WAVE'); wr(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    wr(36, 'data'); v.setUint32(40, n * 2, true);
    let o = 44;
    for (let i = 0; i < n; i++) {
        const s = Math.max(-1, Math.min(1, pcm[i]));
        v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
        o += 2;
    }
    return new Blob([buf], { type: 'audio/wav' });
}
async function transcribeServer(pcm) {
    try {
        const r = await fetch(WORKER_BASE + '/transcribe', {
            method: 'POST',
            headers: { 'content-type': 'audio/wav' },
            body: pcmToWav(pcm, 16000)
        });
        if (!r.ok) return '';
        const j = await r.json().catch(function () { return {}; });
        return String((j && j.text) || '').trim();
    } catch (e) { return ''; }
}

function concatAndResample(blocks, rate) {
    let total = 0;
    for (const b of blocks) total += b.length;
    const all = new Float32Array(total);
    let off = 0;
    for (const b of blocks) { all.set(b, off); off += b.length; }
    return rate === 16000 ? all : resample(all, rate, 16000);
}

async function runCallTurn(pcm) {
    call.busy = true;
    try {
        callState('');
        let said = await transcribeServer(pcm);
        if (!said && state.stt) {
            try { const r = await state.stt.transcribe(pcm); said = String((r && r.text) || '').trim(); } catch (e) {}
        }
        if (!said) { call.busy = false; callState('مسمعتش حاجة، قول تاني'); return; }
        bubble(said, 'card me');
        const sayBox = $('#callSay');
        if (sayBox) sayBox.textContent = '';
        callState('');
        let open = 0;
        let said0 = false;
        const say = (s) => {
            if (!s) return;
            const box = $('#callSay');
            if (box) box.textContent = (box.textContent ? box.textContent + ' ' : '') + String(s).trim();
            open++;
            const appending = said0;
            if (!said0) { said0 = true; call.speaking = true; }
            speak(s, { append: appending, onend: () => { open--; if (open <= 0) { call.speaking = false; callState(''); } } });
        };
        const streamed = await callReplyStream({
            text: said,
            memories: state.memories,
            onSentence: say
        }).catch(function () { return ''; });
        if (!streamed) {
            const answer = await answerForCall(said);
            if (!said0) { call.speaking = true; callState('برد…'); }
            say(answer);
        }
    } catch (e) {
        callState('حصلت مشكلة، جرّب تاني');
    }
    call.busy = false;
}

async function answerForCall(text) {
    // في المكالمة بنسأل الموديل سؤال عادي (أسرع بكتير من JSON)، والتذكير بنلقطه بالكلام نفسه
    const rem = String(text || '').match(/فكرني بعد\s*(\d{1,3})\s*(دقيق|دقيقة|ساعة|ساعات|يوم|أيام)/);
    if (rem) {
        const n = parseInt(rem[1], 10);
        const unit = rem[2];
        const minutes = /دقيق/.test(unit) ? n : /ساع/.test(unit) ? n * 60 : n * 1440;
        const r = setReminder({ text: String(text || '').slice(0, 120), minutes: minutes });
        return `تمام، هفكرك بعد ${minutes} دقيقة. التذكير بيشتغل والتطبيق مفتوح.`;
    }
    const fast = await callReply({
        text,
        memories: state.memories,
        baseUrl: state.settings.baseUrl,
        timeoutMs: 12000
    }).catch(function () { return ''; });
    if (fast) return fast;
    const res = await understand({
        text,
        provider: state.settings.provider,
        model: state.settings.model || PROVIDERS[state.settings.provider].defaultModel,
        apiKey: state.settings.key,
        baseUrl: state.settings.baseUrl,
        safetyId: state.deviceId,
        context: cycleText(),
        memories: state.memories,
        timeoutMs: 16000
    });
    if (res.memories && res.memories.length) addMemories(res.memories);
    if (res.intent === 'remind') {
        const r = setReminder(res.values);
        return `تمام، هفكرك بعد ${res.values.minutes} دقيقة: ${r.text}\n(التذكير بيشتغل والتطبيق مفتوح.)`;
    }
    if (res.profile && Object.keys(res.profile).length) {
        state.profile = { ...state.profile, ...res.profile };
        store.set('profile', state.profile);
    }
    if (res.intent === 'log') {
        const v = res.values;
        // في المكالمة بنسأل بصوت، والكتابة بتحصل بس لما يأكد
        const card = bubble(`هسجل ${v.amount} ${fieldPhrase(v.field, v.house)}. قول «أكد» أو اضغط الزرار.`);
        const row = document.createElement('div');
        row.className = 'row';
        const ok = document.createElement('button');
        ok.className = 'act';
        ok.textContent = 'أكد التسجيل';
        ok.onclick = () => {
            state.rows.push({ ...v, at: new Date().toISOString(), source: res.source });
            store.set('rows', state.rows);
            card.textContent = `اتسجل ${v.amount} ${fieldPhrase(v.field, v.house)}.`;
            row.remove();
        };
        row.appendChild(ok);
        $('#log').appendChild(row);
        return `هسجل ${fieldLabel(v.field)} ${v.amount}. لما تأكد اضغط الزرار.`;
    }
    if (res.intent === 'ask_cycle') return cycleText().slice(0, 300);
    if (res.source === 'local') {
        const why = res.reason || '';
        if (why === 'no-key') return 'الخدمة المجانية مش راضية ترد دلوقتي. هرد من اللي فاهمه على الجهاز، وجرّب تاني بعد شوية.';
        if (why === 'rate') return 'الخدمة المجانية واقفة دلوقتي. جرّب بعد دقيقة.';
        if (why === 'timeout') return 'الخدمة مش بترد في الوقت. جرّب تاني.';
        return 'مش قادر أوصل للخدمة دلوقتي. اتأكد من النت.';
    }
    return res.reply || 'مش متأكد إني فهمت. قول تاني.';
}


// ---------- شخصية المساعد: اسم وصورة، محفوظة على الجهاز ----------
function paintPersona() {
    const { name, avatar } = state.persona;
    document.title = name || 'كلهم';
    $('#botname').textContent = name || 'كلهم';
    if (avatar) { $('#avatar').src = avatar; $('#avatar').hidden = false; }
    const ca = $('#callAvatar');
    if (ca && avatar) ca.src = avatar;
    const cn = $('#callName');
    if (cn) cn.textContent = name || 'كلهم';
    else { $('#avatar').hidden = true; }
    $('#pickAvatar').src = avatar || '';
    $('#pickAvatar').hidden = !avatar;
    $('#botNameInput').value = name || '';
    const hello = $('#hello');
    const ht = hello && hello.querySelector('.t');
    if (ht && !ht.textContent) ht.textContent = stamp();
    if (hello) {
        let known = '';
        for (const m of (state.memories || [])) {
            const mm = String(m).match(/^اسمه\s+(.+)$/);
            if (mm) { known = mm[1].trim(); break; }
        }
        hello.innerHTML = '';
        const sp = document.createElement('span');
        sp.textContent = known
            ? 'أهلًا يا ' + known + '. أنا ' + (name || 'كلهم') + '. اضغط الزرار الكبير واتكلم بالمصري.'
            : 'أهلًا. أنا ' + (name || 'كلهم') + '. اضغط الزرار الكبير واتكلم بالمصري. أول مرة قولّي اسمك وبتشتغل في إيه، وهفتكرهم بعد كده.';
        const tt = document.createElement('span');
        tt.className = 't';
        tt.textContent = stamp();
        hello.append(sp, tt);
    }
}

// اقتراحات البداية: بتختفي أول ما المستخدم يكتب أو يتكلم
const STARTERS = ['فكرني بعد ساعة', 'اكتب رسالة إني هتأخر نص ساعة', 'اعمل خطة لمشوار بكرة'];
function paintStarters() {
    const box = $('#chips');
    if (!box) return;
    box.innerHTML = '';
    const onlyHello = document.querySelectorAll('#log .card').length <= 1;
    if (!onlyHello) { box.hidden = true; return; }
    box.hidden = false;
    for (const s of STARTERS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = s;
        b.onclick = () => { box.hidden = true; handleText(s); };
        box.appendChild(b);
    }
}

// بتصغّر الصورة قبل التخزين: 256 بكسل وJPEG، عشان تفضل سريعة على تليفون متوسط
async function shrinkImage(file, size = 256) {
    const bitmap = await createImageBitmap(file);
    const side = Math.min(bitmap.width, bitmap.height);
    const sx = (bitmap.width - side) / 2;
    const sy = (bitmap.height - side) / 2;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, size, size);
    return canvas.toDataURL('image/jpeg', 0.82);
}

// صورة الكاميرا: بنصغّرها قبل ما تتبعت، عشان تطلع سريعة وخفيفة على النت الضعيف
async function cameraJpeg(file, max = 1024) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    return { data: dataUrl.split(',')[1], mime: 'image/jpeg', preview: dataUrl };
}

async function lookAtPhoto(file) {
    if (state.busy) return;
    // مفيش أي مفتاح بييجي من الرابط: المفاتيح بتتكتب في الإعدادات بس، ومفيش أسرار في أي URL

// لو الجهاز عليه إعدادات قديمة بمزوّد محتاج مفتاح ومفيش مفتاح، نرجع للمزوّد اللي بلا مفتاح
(function migrateSettings() {
    const p = state.settings.provider;
    const spec = PROVIDERS[p];
    if (!spec || (!spec.keyless && !state.settings.key)) {
        state.settings = { ...state.settings, provider: 'pollinations', model: PROVIDERS.pollinations.defaultModel, key: '' };
        store.set('settings', state.settings);
    }
})();

if (!state.deviceId) {
    state.deviceId = 'jaw-' + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
    store.set('deviceId', state.deviceId);
}
if (!state.settings.key) {
        status('محتاج مفتاح الأول عشان أشوف الصورة.', true);
        speak('محتاج مفتاح الأول عشان أشوف الصورة. افتح الإعدادات.');
        paintSettings();
        $('#settings').hidden = false;
        return;
    }
    state.busy = true;
    status('ببص على الصورة…');
    try {
        const img = await cameraJpeg(file);
        const shot = document.createElement('img');
        shot.src = img.preview;
        shot.alt = 'الصورة اللي بعتها';
        shot.className = 'card me';
        shot.style.padding = '4px';
        shot.style.maxWidth = '60%';
        $('#log').appendChild(shot);
        $('#log').scrollTop = $('#log').scrollHeight;
        const res = await complete({
            provider: state.settings.provider,
            model: state.settings.model || PROVIDERS[state.settings.provider].defaultModel,
            apiKey: state.settings.key,
            baseUrl: state.settings.baseUrl,
            safetyId: state.deviceId,
            timeoutMs: 20000,
            system: VISION_PROMPT,
            messages: [{ role: 'user', content: 'بص على الصورة وقولّي اللي فيها.' }],
            images: [{ mime: img.mime, data: img.data }]
        });
        bubble(res.text.trim());
        rememberDone(`كلهم بص على صورة وقال: ${res.text.trim().slice(0, 160)}`);
        status('');
    } catch (e) {
        const msg = e && e.kind === 'no-key' ? 'محتاج مفتاح.' : 'مقدرتش أشوف الصورة. جرّب صورة تانية.';
        status(msg, true);
        speak('مقدرتش أشوف الصورة. ' + msg);
    }
    state.busy = false;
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

// ---------- حالة نموذج السمع: بيتنزّل في الخلفية، والشات شغال من أول ثانية ----------
function metered() {
    const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!c) return false;
    if (c.saveData) return true;
    return /(^|-)2g$|(^|-)3g$/.test(String(c.effectiveType || ''));
}
function paintSpeech() {
    const s = state.speech;
    const mic = $('#mic');
    const note = $('#note');
    if (!mic || !note) return;
    mic.classList.toggle('busy', s.phase === 'downloading' || s.phase === 'preparing');
    if (s.phase === 'downloading') {
        note.textContent = `بجهّز السمع في الخلفية… ${ltr(s.pct + '%')} — اكتب أو اتكلم في أي وقت.`;
    } else if (s.phase === 'preparing') {
        note.textContent = 'بجهّز السمع في الخلفية…';
    } else if (s.phase === 'waiting-wifi') {
        note.textContent = `السمع محتاج ينزّل ${Math.round(s.sizeMB)} ميجا. هستنى واي فاي — اضغط الميكروفون لو عايز تنزّله دلوقتي.`;
    } else if (s.phase === 'failed') {
        note.textContent = 'السمع مش راضي ينزّل. ممكن تكتب بدل ما تتكلم.';
    } else if (s.phase === 'ready') {
        note.textContent = '';
    } else {
        note.textContent = '';
    }
}

// بنجهّز السمع في الخلفية. مفيش حاجة بتستنى ده عشان الشات يشتغل.
async function prepareSpeech({ force = false } = {}) {
    if (state.stt || state.speech.phase === 'downloading' || state.speech.phase === 'preparing') return;
    const base = new URLSearchParams(location.search).get('model') || 'https://huggingface.co/oddadmix/Nawah-ASR-60M-Max-Arabic-ONNX/resolve/main/';
    try {
        const cached = await isModelCached(base);
        if (!cached) {
            const bytes = await modelSize(base);
            state.speech.sizeMB = Math.round((bytes / (1024 * 1024)) * 10) / 10;
            paintSpeech();
            if (!force && metered()) {
                state.speech.phase = 'waiting-wifi';
                paintSpeech();
                return;
            }
        }
        state.speech.phase = 'preparing';
        paintSpeech();
        await ensureStt();
    } catch (e) {
        state.speech.phase = 'failed';
        paintSpeech();
    }
}

async function ensureStt() {
    if (state.stt) return state.stt;
    state.speech.phase = 'downloading';
    paintSpeech();
    const ort = await import('https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.2/dist/ort.min.mjs');
    ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.2/dist/';
    ort.env.wasm.numThreads = 1;
    const base = new URLSearchParams(location.search).get('model') || 'https://huggingface.co/oddadmix/Nawah-ASR-60M-Max-Arabic-ONNX/resolve/main/';
    const totals = {};
    const paint = () => {
        const labels = Object.keys(totals);
        const got = labels.reduce((a, k) => a + totals[k].got, 0);
        const total = labels.reduce((a, k) => a + totals[k].total, 0);
        const pct = total ? Math.min(99, Math.round((got / total) * 100)) : null;
        state.speech.phase = 'downloading';
        state.speech.pct = pct === null ? 0 : pct;
        paintSpeech();
    };
    state.stt = await loadNawah({
        ort,
        baseUrl: base,
        onProgress: (e) => {
            totals[e.label] = { got: e.got, total: e.total };
            paint();
        }
    });
    state.speech.phase = 'ready';
    paintSpeech();
    status('');
    return state.stt;
}

// ---------- صورة الدورة من سجل التطبيق + الملف اللي اتقرا ----------
// ملخص اللي التطبيق اتعلمه عن المستخدم وملفاته. مفيش أي افتراض مسبق عن شغله.
function factsBlock() {
    const lines = [];
    if (state.memories && state.memories.length) lines.push('حاجات قالها عن نفسه: ' + state.memories.slice(-12).join(' | '));
    const heard = (state.heard || []).slice(-10);
    if (heard.length) lines.push('أرقام قالها في المحادثة (لسه ما اتسجلتش في ملف): ' + heard.map((h) => `${h.when}: ${h.what}`).join(' | '));
    const logged = (state.rows || []).slice(-10);
    if (logged.length) lines.push('اللي اتسجل فعلاً: ' + logged.map((r) => `${fieldPhrase(r.field, r.house)} = ${r.amount}`).join(' | '));
    return lines.join('\n');
}
// الحروف اللي بتتشكّل بتخلي المطابقة تفوت: نشيل التشكيل قبل أي مقارنة
function bare(s) {
    return String(s || '').replace(/[\u064B-\u0652\u0670\u0640]/g, '');
}
const FIELD_FROM_WORD = { 'نافق': 'dead', 'نفوق': 'dead', 'نفق': 'dead', 'موت': 'dead', 'مات': 'dead', 'علف': 'feed', 'وزن': 'weight', 'دواء': 'med' };
const WORD_FROM_FIELD = { dead: 'نافق', feed: 'علف', weight: 'وزن', med: 'دواء' };
// «النهاردة في عنبر 1 كان نافق 6، علف 95 كيلو»: التسجيل من كلامه نفسه، مش من تخمين موديل
function parseLogRecord(text) {
    const t = bare(text);
    if (/[؟?]/.test(t)) return null;
    if (/(رايك|رأيك|ايه راي|إيه رأي|ليه|هل |كام المفروض|يعني ايه)/.test(t)) return null;
    const when = /(امبارح|أمس)/.test(t) ? 'امبارح' : 'النهاردة';
    const pairs = [];
    const re = /(نافق|نفوق|نفق|موت|مات|علف|وزن|دواء)\s*(?:كان|حوالي|تقريبا|وصل)?\s*(\d+(?:[.,]\d+)?)/g;
    let m;
    while ((m = re.exec(t))) pairs.push({ field: FIELD_FROM_WORD[m[1]], amount: Number(String(m[2]).replace(',', '.')) });
    if (!pairs.length) {
        const re2 = /(\d+(?:[.,]\d+)?)\s*(?:كيلو|كجم|كيلوجرام)?\s*(نافق|نفوق|نفق|موت|مات|علف|وزن|دواء)/g;
        while ((m = re2.exec(t))) pairs.push({ field: FIELD_FROM_WORD[m[2]], amount: Number(String(m[1]).replace(',', '.')) });
    }
    if (!pairs.length) return null;
    const barn = /عنبر\s*(\d+)/.exec(t);
    const house = barn ? barn[1] : '';
    const made = pairs.filter((x) => x.amount > 0 && x.field).map((x) => ({ amount: x.amount, field: x.field, house: house, when: when }));
    if (!made.length) return null;
    return { values: made[0], extras: made.slice(1).map((x) => ({ when: when, what: `${x.amount} ${fieldPhrase(x.field, x.house)}` })) };
}
// «رأيك ايه في الرقم ده»: الاتجاه من السجل، والنافق الزيادة فيه مش تحسن
function opinionFromRecords(text) {
    const t = bare(text);
    // لازم يكون بيسأل عن رقم أو عن حاجة اتسجلت، مش أي سؤال رأي
    if (!/(رايك|رأيك|ايه راي|إيه رأي)/.test(t)) return '';
    if (!/(الرقم|النافق|النفوق|العلف|الوزن|الدواء|ده|دا|كده|المعدل)/.test(t)) return '';
    const recs = [];
    for (const h of (state.heard || [])) {
        const m = /(\d+(?:[.,]\d+)?)\s*(نافق|نفوق|نفق|موت|مات|علف|وزن|دواء)/.exec(bare(h.what));
        if (m) recs.push({ n: Number(String(m[1]).replace(',', '.')), f: FIELD_FROM_WORD[m[2]], when: h.when });
    }
    for (const r of (state.rows || [])) recs.push({ n: Number(r.amount || 0), f: r.field, when: 'اتسجل' });
    if (!recs.length) return '';
    const dayRank = (w) => (w === 'امبارح' ? 0 : 1);
    recs.sort((a, b) => dayRank(a.when) - dayRank(b.when));
    const badUp = (f) => f === 'dead';
    const last = recs[recs.length - 1];
    const prev = recs.find((x) => x !== last && x.f === last.f && x.when !== last.when);
    const label = WORD_FROM_FIELD[last.f] || 'الرقم';
    if (prev) {
        const up = last.n > prev.n;
        const verdict = badUp(last.f)
            ? (up ? 'والنافق أكتر معناه خسارة أكتر مش تحسن' : 'والنافق أقل معناه أحسن')
            : (up ? 'وده أحسن' : 'وده أقل من قبل');
        return `${prev.when} ${prev.n} ${label}، و${last.when} ${last.n} ${label}. الرقم ${up ? 'زاد' : 'قل'}، ${verdict}. يستاهل تبص على السبب: تهوية، علف، أو تحصين.`;
    }
    return `معايا ${last.n} ${label} (${last.when}). ${badUp(last.f) ? 'النافق أكتر معناه خسارة أكتر مش تحسن' : 'الرقم لوحده مش كفاية'}. قارنه بالأيام اللي قبله، وقولّي أقارن.`;
}
// «لخصلي يوم عنبر 1»: الجواب من السجل اللي في التطبيق نفسه، من غير ما نسأل موديل
// عشان الملخص ما يبقاش فيه حاجة الشخص ما قالهاش
function summaryFromRecords(text) {
    if (!/(لخص|ملخص|تلخيص|اخر يوم|آخر يوم)/.test(text)) return '';
    const barn = /عنبر\s*(\d+)/.exec(text);
    const barnNo = barn ? barn[1] : '';
    const rows = (state.rows || []).map((r) => ({ when: 'اتسجل', what: `${r.amount} ${fieldPhrase(r.field, r.house)}`, house: String(r.house || '') }));
    const heard = (state.heard || []).map((h) => ({ when: h.when, what: h.what, house: (/عنبر\s*(\d+)/.exec(String(h.what || '')) || [])[1] || '' }));
    let all = rows.concat(heard);
    if (barnNo) all = all.filter((x) => !x.house || x.house === barnNo || String(x.what).indexOf('عنبر ' + barnNo) >= 0);
    if (!all.length) return barnNo ? `معنديش حاجة متسجلة لعنبر ${barnNo} في التطبيق.` : 'معنديش حاجة متسجلة في التطبيق لسه.';
    const seen = new Set();
    const lines = [];
    for (const x of all) {
        const k = x.when + '|' + x.what;
        if (seen.has(k)) continue;
        seen.add(k);
        lines.push(`• ${x.when}: ${x.what}`);
    }
    return 'اللي في سجلي:\n' + lines.join('\n');
}
// مسودة الرسالة ما يبقاش فيها أرقام المزرعة: الرسالة لبني آدم، مش تقرير
function cleanDraft(t) {
    const marked = String(t || '').replace(/([.!؟])\s+/g, '$1|');
    const keep = marked.split('|').filter((s) => !(/(نافق|نفوق|علف|وزن|دواء)/.test(s) && /\d/.test(s)));
    return keep.join(' ').replace(/\s+/g, ' ').trim();
}
function cycleText() {
    const byField = new Map();
    for (const r of state.rows) {
        const k = fieldPhrase(r.field, r.house);
        byField.set(k, (byField.get(k) || 0) + Number(r.amount || 0));
    }
    const parts = [];
    const p = state.profile || {};
    if (p.name || p.work) parts.push('المستخدم: ' + [p.name, p.work].filter(Boolean).join(' — '));
    if (state.sheet) parts.push(`آخر ملف اتقرا: «${ltr(state.sheet.name)}»، ورقة «${state.sheet.sheet || ''}»، فيه ${ltr(state.sheet.rows)} صف، والأعمدة: ${state.sheet.headers.join('، ')}`);
    if (byField.size) parts.push('اللي اتسجل من التطبيق:\n' + [...byField.entries()].map(([k, v]) => `• ${v} ${k}`).join('\n'));
    else parts.push('مفيش تسجيلات في التطبيق لسه.');
    const facts = factsBlock();
    if (facts) parts.unshift(facts);
    return parts.join('\n\n');
}

// اسم الحاجة زي ما المستخدم بيقولها، من غير ما نفترض مجال شغل
const FIELD_LABEL = { dead: 'نافق', feed: 'علف', weight: 'وزن', med: 'دواء' };
const REASON_AR = { 'no-key': 'من غير مفتاح', rate: 'حد الاستخدام', timeout: 'الخدمة بطيئة', network: 'النت', http: 'الخدمة', 'bad-json': 'رد غير مفهوم', 'bad-key': 'المفتاح' };

// سبب الفشل بجملة عربية قصيرة، وفيها الحقيقة: كود الرفض أو نوع الخطأ
function failureLine(diag) {
    const d = diag || [];
    const refused = d.find((x) => x.status);
    const slow = d.find((x) => x.kind === 'timeout');
    const net = d.find((x) => x.kind === 'network');
    const garbage = d.find((x) => x.kind === 'bad-json' || x.err);
    const busy = d.find((x) => x.status === 402 || x.status === 429);
    if (busy) return `مش قادر أرد دلوقتي: الخدمة مشغولة (${busy.status}).`;
    if (refused) return `مش قادر أرد دلوقتي: الخدمة رفضت الطلب (${refused.status}).`;
    if (slow) return 'مش قادر أرد دلوقتي: الخدمة مردتش في الوقت.';
    if (net) return 'مش قادر أرد دلوقتي: مفيش اتصال بالسيرفر.';
    if (garbage) return 'مش قادر أرد دلوقتي: الخدمة ردت برد مش مفهوم.';
    return 'مش قادر أرد دلوقتي: الخدمة مردتش.';
}
// سجل مضغوط يتنسخ بضغطة، من غير أي تفاصيل داخلية
function diagText(diag) {
    const lines = ['كلهم v' + BUILD];
    (diag || []).forEach((d, i) => {
        const host = (d.url || '').replace(/^https?:\/\//, '').split('/')[0];
        const why = d.status ? 'HTTP ' + d.status
            : d.kind === 'timeout' ? 'مفيش رد في 7 ثانية'
            : d.kind === 'network' ? 'فشل الاتصال'
            : (d.err || 'فشل');
        lines.push(`${i + 1}) ${host} ${why} ${d.ms}ms`);
    });
    return lines.join('\n');
}
function fieldLabel(f) { return FIELD_LABEL[f] || String(f || ''); }
// الحاجة والعنبر في جملة عربية، من غير شرطة مائلة ولا اسم إنجليزي
function fieldPhrase(f, house) { const l = fieldLabel(f); return house ? `${l} في عنبر ${house}` : l; }
const ltr = (x) => '\u2066' + String(x) + '\u2069';

// ---------- خطة بعدة خطوات: بتتعرض الأول، وكل خطوة بتبان، وفيه زرار وقف ----------
async function runPlan(steps) {
    const planId = 'plan' + Date.now();
    const box = document.createElement('div');
    box.className = 'card bot';
    box.dataset.plan = planId;
    const title = document.createElement('div');
    title.textContent = 'الخطة (مش هبدأ غير لما توافق):';
    title.style.fontWeight = '700';
    title.style.marginBottom = '6px';
    box.appendChild(title);
    const rows = steps.map((s, i) => {
        const r = document.createElement('div');
        r.style.cssText = 'display:flex;gap:8px;align-items:flex-start;padding:4px 0';
        const mark = document.createElement('span');
        mark.textContent = '•';
        const label = document.createElement('span');
        label.textContent = `${i + 1}. ${s.do === 'search' ? 'أدوّر' : s.do === 'draft' ? 'أكتب مسودة' : s.do === 'remind' ? 'أفكّرك' : 'أجاوب'}: ${s.text}`;
        const state = document.createElement('span');
        state.style.cssText = 'margin-inline-start:auto;color:#667781;font-size:13px';
        state.textContent = 'لسه';
        r.append(mark, label, state);
        box.appendChild(r);
        return state;
    });
    const controls = document.createElement('div');
    controls.className = 'row';
    controls.style.marginTop = '8px';
    const go = document.createElement('button');
    go.className = 'act';
    go.textContent = 'ابدأ';
    const stop = document.createElement('button');
    stop.className = 'alt';
    stop.textContent = 'وقّف';
    stop.disabled = true;
    controls.append(go, stop);
    box.appendChild(controls);
    $('#log').appendChild(box);
    speak('عندي خطة من ' + steps.length + ' خطوات. اضغط ابدأ لما توافق.');

    let cancelled = false;
    stop.onclick = () => { cancelled = true; stop.disabled = true; status('وقفت.'); speak('وقفت.'); };

    go.onclick = async () => {
        go.disabled = true;
        stop.disabled = false;
        for (let i = 0; i < steps.length; i++) {
            if (cancelled) { rows[i].textContent = 'اتلغت'; continue; }
            rows[i].textContent = 'بشتغل…';
            const s = steps[i];
            try {
                if (s.do === 'search') {
                    const g = await askWithSources({
                        question: s.text,
                        provider: state.settings.provider,
                        model: state.settings.model || PROVIDERS[state.settings.provider].defaultModel,
                        apiKey: state.settings.key,
                        baseUrl: state.settings.baseUrl,
                        safetyId: state.deviceId,
                        timeoutMs: 15000,
                        context: cycleText()
                    });
                    bubble(g.text || 'مالقيتش معلومة محدثة.');
                    sourcesBlock(g.sources || []);
                    rows[i].textContent = 'خلص';
                } else if (s.do === 'draft') {
                    // المسودة بتتكتب فعلاً من الموديل، مش بنعيد نفس الجملة اللي المستخدم قالها
                    rows[i].textContent = 'بكتب…';
                    let body = s.text;
                    try {
                        const d = await understand({
                            text: s.text,
                            provider: state.settings.provider,
                            model: state.settings.model || PROVIDERS[state.settings.provider].defaultModel,
                            apiKey: state.settings.key,
                            baseUrl: state.settings.baseUrl,
                            safetyId: state.deviceId,
                            memories: state.memories,
                            timeoutMs: 14000
                        });
                        const got = (d.values && d.values.text) || d.reply || '';
                        if (got && got.trim().length > 4) body = got.trim();
                    } catch {}
                    const card = bubble(`مسودة رسالة:\n\n${body}\n\nمفيش حاجة هتطلع غير لما تضغط «ابعت».`);
                    rememberTurn(text, 'مسودة رسالة: ' + body);
                    const r2 = document.createElement('div');
                    r2.className = 'row';
                    const sendB = document.createElement('button');
                    sendB.className = 'act';
                    sendB.textContent = 'ابعت';
                    sendB.onclick = async () => {
                        try {
                            if (navigator.share) await navigator.share({ text: body });
                            else await navigator.clipboard.writeText(body);
                            card.textContent = 'اتفتح اختيار التطبيق اللي هيتبعت منه.';
                            r2.remove();
                        } catch (e) { if (e && e.name !== 'AbortError') status('مقدرتش أفتح المشاركة.', true); }
                    };
                    r2.appendChild(sendB);
                    $('#log').appendChild(r2);
                    rows[i].textContent = 'مستنية موافقتك';
                } else if (s.do === 'remind') {
                    setReminder({ text: s.text, minutes: s.minutes || 30 });
                    bubble(`هفكّرك: ${s.text} (بعد ${s.minutes || 30} دقيقة)`);
                    rows[i].textContent = 'اتظبط';
                } else {
                    bubble(s.text);
                    rows[i].textContent = 'خلص';
                }
            } catch (e) {
                rows[i].textContent = 'فشلت';
                bubble('الخطوة دي مش راضية تخلص. ممكن تكملها بنفسك أو تقول وقّف.');
            }
        }
        stop.disabled = true;
        status(cancelled ? 'الخطة اتوقفت.' : 'الخطة خلصت.');
    };
}

// ---------- الكتابة في الملف: معاينة، تأكيد، وبعدها تنزيل ----------
const COLUMN_WORDS = {
    'التاريخ': ['تاريخ', 'التاريخ', 'date'],
    'العنبر': ['عنبر', 'العنبر', 'بيت', 'house'],
    'النافق': ['نافق', 'نفوق', 'dead', 'mortality'],
    'العلف': ['علف', 'feed'],
    'الوزن': ['وزن', 'weight'],
    'المصروف': ['مصروف', 'مصاريف', 'expense', 'cost']
};
function findColumn(headers, wanted) {
    const f = String(wanted || '').toLowerCase().trim();
    if (!f) return -1;
    let best = -1;
    let bestScore = 0;
    headers.forEach((h, i) => {
        const key = String(h || '');
        const words = (COLUMN_WORDS[key] || [key]).map((w) => String(w).toLowerCase());
        let score = 0;
        for (const w of words) {
            if (!w) continue;
            if (f === w) score = Math.max(score, 3);
            else if (f.includes(w) || w.includes(f)) score = Math.max(score, 2);
        }
        if (score > bestScore) { bestScore = score; best = i; }
    });
    return bestScore > 0 ? best : -1;
}
function buildRowPreview(v) {
    const table = state.sheetTable;
    if (!table) return null;
    const values = [];
    const dateIdx = table.headers.findIndex((h) => /تاريخ|date/i.test(String(h)));
    const houseIdx = v.house ? findColumn(table.headers, 'عنبر') : -1;
    const fieldIdx = findColumn(table.headers, fieldLabel(v.field));
    const row = new Array(table.headers.length).fill('');
    if (dateIdx >= 0) {
        const d = new Date();
        const two = (n) => String(n).padStart(2, '0');
        row[dateIdx] = `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`;
    }
    if (houseIdx >= 0 && v.house) row[houseIdx] = String(v.house);
    if (fieldIdx >= 0) row[fieldIdx] = String(v.amount);
    for (let i = 0; i < table.headers.length; i++) values.push(`${table.headers[i] || 'عمود ' + (i + 1)} = ${row[i] === '' ? '—' : row[i]}`);
    return { row, values, mapped: fieldIdx >= 0, fieldIdx };
}
function commitSheetRow(row) {
    if (!state.sheetTable) return false;
    state.sheetTable.rows.push(row);
    state.sheetDirty = true;
    const btn = $('#sheetDownload');
    if (btn) btn.hidden = false;
    return true;
}
function downloadSheetCsv() {
    if (!state.sheetTable) return;
    const cellText = (x) => (x && typeof x === 'object' ? (x.text ?? x.value ?? '') : (x ?? ''));
    const esc = (x) => {
        const s = String(cellText(x));
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const rows = [state.sheetTable.headers].concat(state.sheetTable.rows.map((r) => r.map(cellText)));
    let blob;
    let fileName;
    try {
        const bytes = buildXlsx({ sheetName: state.sheetTable.sheet || 'ورقة', rows });
        blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        fileName = (state.sheetTable.name || 'ملف').replace(/\.(xlsx|xlsm|xls)$/i, '') + '.xlsx';
    } catch {
        const lines = [state.sheetTable.headers.map(esc).join(',')].concat(state.sheetTable.rows.map((r) => r.map(esc).join(',')));
        blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
        fileName = (state.sheetTable.name || 'ملف').replace(/\.(xlsx|xlsm|csv)$/i, '') + '.csv';
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// ---------- الذكريات: بتفضل بعد ما يقفل التطبيق، وبيشوفها ويمسحها ----------
// الأساس اللي بيفضل: خبرته وشروطه في الشغل — مرة واحدة، وبيظهر في الإعدادات وبيتقدر يتمسح
// ذاكرته الخاصة بتيجي من السيرفر بعد ما يتأكد إن الجهاز ده هو جهاز صاحبه.
// مفيش أي معلومة شخصية عنه مكتوبة في الملفات العمومية دي.
const OWNER_LINE_RE = /^(اسمه |مهندس دواجن|أدار مزارع|وحالياً بيدير|شروطه في الشغل|بيدور على شغل)/;
async function loadOwnerProfile() {
    let res = null;
    try {
        const r = await fetch(WORKER_BASE + '/profile', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ device: lockDevice() })
        });
        if (r.ok) res = await r.json();
    } catch (e) {}
    const list = res && res.owner && Array.isArray(res.memories) ? res.memories : [];
    store.set('ownerAsked', true);
    store.set('owner', !!(res && res.owner));
    store.set('seeded', true);
    if (!list.length) return;
    state.memories = (state.memories || []).filter(function (m) { return !OWNER_LINE_RE.test(String(m)); });
    for (const line of list) if (!state.memories.includes(line)) state.memories.push(line);
    store.set('memories', state.memories);
    try { paintMemories(); } catch (e) {}
    try { paintPersona(); } catch (e) {}
}
function addMemories(list) {
    if (!Array.isArray(list) || !list.length) return 0;
    let added = 0;
    for (const m of list) {
        const clean = String(m || '').trim();
        if (clean.length < 3) continue;
        if (state.memories.includes(clean)) continue;
        state.memories.push(clean);
        added++;
    }
    if (added) store.set('memories', state.memories);
    paintMemories();
    return added;
}
function forgetMemory(i) {
    const gone = state.memories[i];
    const slots = store.get('memSlots', {}) || {};
    for (const k of Object.keys(slots)) { if (slots[k] === gone) delete slots[k]; }
    store.set('memSlots', slots);
    state.memories.splice(i, 1);
    store.set('memories', state.memories);
    paintMemories();
}
function paintMemories() {
    const box = $('#memList');
    if (!box) return;
    box.innerHTML = '';
    if (!state.memories.length) {
        box.textContent = 'لسه مفيش حاجة. لما تقول اسمك أو شغلك أو حاجة تحب أفتكرها، هتظهر هنا.';
        return;
    }
    state.memories.forEach((m, i) => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;gap:8px;align-items:center;justify-content:space-between;padding:6px 0;border-bottom:1px solid #eee';
        const span = document.createElement('span');
        span.textContent = m;
        span.style.cssText = 'font-size:15px;color:#111b21';
        const del = document.createElement('button');
        del.textContent = 'امسح';
        del.style.cssText = 'border:1px solid #e3d9cf;background:#fff;border-radius:10px;padding:6px 10px;font-size:14px';
        del.onclick = () => forgetMemory(i);
        row.append(span, del);
        box.appendChild(row);
    });
}

// ---------- التذكير: بيشتغل والتطبيق مفتوح، وبيقوله الحقيقة ----------
function setReminder({ text, minutes }) {
    const ms = minutes * 60 * 1000;
    const at = Date.now() + ms;
    const r = { text, at, id: 'r' + at };
    state.reminders.push(r);
    setTimeout(() => fireReminder(r), ms);
    return r;
}
function fireReminder(r) {
    state.reminders = state.reminders.filter((x) => x.id !== r.id);
    bubble(`فكرة: ${r.text}`);
    speak(`تذكير: ${r.text}`);
    try {
        if (window.Notification && Notification.permission === 'granted') new Notification('كلهم', { body: r.text });
    } catch {}
}

// ---------- حارس الحقائق: مفيش رقم ولا معلومة عن الشغل مش من كلامه ----------
// أي رد فيه رقم مش من كلامه أو من اللي التطبيق سجله، أو معلومة عن العنبر/الفراخ
// ما قالهاش، بيتمنع وبينزل مكانه سطر واحد صادق.
const FARM_WORDS = /(نافق|نفوق|نفق|موت|مات|علف|وزن|دواء|عنبر|دواجن|فراخ|كتاكيت|بيض|مزرعة|تحصين|تهوية|نفوق)/;
function factGuard(userText, reply) {
    const u = bare(userText);
    const r = bare(reply);
    const allowed = new Set();
    const collect = (x) => {
        const m = String(x || '').match(/\d+(?:[.,]\d+)?/g) || [];
        for (const n of m) allowed.add(n.replace(',', '.'));
    };
    collect(u);
    for (const h of (state.heard || [])) collect(h.what);
    for (const row of (state.rows || [])) collect(String(row.amount == null ? '' : row.amount));
    for (const mem of (state.memories || [])) collect(mem);
    for (const t of (state.history || [])) if (t && t.role === 'user') collect(t.content);
    const said = (r.match(/\d+(?:[.,]\d+)?/g) || []).map((x) => x.replace(',', '.'));
    const farmContext = FARM_WORDS.test(u) || FARM_WORDS.test(r);
    if (farmContext && said.some((n) => !allowed.has(n))) {
        return 'blocked-number';
    }
    // الرد لو بيحكي عن العنبر أو الفراخ، الكلام ده لازم يبقى من كلامه أو من اللي التطبيق سجله
    const known = bare(u) + ' ' + bare(factsBlock());
    const fresh = (r.match(new RegExp(FARM_WORDS.source, 'g')) || []).find((w) => known.indexOf(w) < 0);
    if (fresh && !FARM_WORDS.test(u)) {
        return 'blocked-fact';
    }
    // الرد اللي بيرمي بلوك الحقايق زي ما هو مش كلام، ده تسريب
    if (/(حاجات قالها عن نفسه|ارقام قالها في المحادثة|أرقام قالها في المحادثة|اللي اتسجل فعلا|اللي اتسجل فعلاً|مفيش تسجيلات في التطبيق)/.test(r)) {
        return 'blocked-echo';
    }
    // الهزار مايبقاش على حساب أرقام شغله
    if (/(ضحك|نكتة|نكته|هزار|فرفش)/.test(u) && FARM_WORDS.test(r)) {
        return 'blocked-joke';
    }
    if (/(فين|مكان|محل|مورد|مين يبيع|اسأل مين)/.test(u) && /(اسمه|محل|مخزن|شركة|المعدات|قريب من|شارع|سوق|منطقة|مول|عنوان|فرع)/.test(r)) {
        return 'معنديش مكان مضمون أقولك عليه. أقدر أدور على النت لو تحب، أو تقولي انت عارف فين وأنا أساعدك في الباقي.';
    }
    return '';
}

// ---------- سؤال عن المساعد نفسه: ما يتجاوبش بأرقام شغله ----------
function selfAnswer(text) {
    const t = bare(text);
    if (!/(انت مين|مين انت|انت ايه|بتشتغل على ايه|بتعمل ايه|تقدر تعمل ايه|بتعرف تعمل ايه|اسمك ايه|انت مين بالظبط|هتعمل ايه ليا)/.test(t)) return '';
    return 'أنا كلهم، مساعدك على تليفونك. بكتب رسايل، بفكرك بمواعيدك، باسجل أرقامك وبالخصلك يومك. أنا على التليفون بس، مش بشتغل في العنبر.';
}
// ترقيم الخطة يبقى 1،2،3 مهما كتب الموديل
function tidyNumbers(t) {
    let i = 0;
    return String(t || '').replace(/(^|[\s\n])(\d{1,2})([.)-])\s+/g, (m, pre, n, dot) => pre + (++i) + dot + ' ');
}
// رقم اتسجل عندنا مايتحولش لأمر تنفيذي في خطة
function noRecordAsOrder(t) {
    const nums = new Set();
    for (const h of (state.heard || [])) for (const m of String(h.what || '').match(/\d+/g) || []) nums.add(m);
    for (const r of (state.rows || [])) nums.add(String(r.amount));
    const out = String(t || '').split(/(?<=[.!؟])\s+/).map((one) => {
        const m = /(ظبط|اضبط|خلي|حدد|نزل|خفض|زود|كبر|ارفع)\D{0,25}(\d+)/.exec(one);
        if (!m || !nums.has(m[2])) return one;
        const word = (one.match(/(علف|نافق|نفوق|وزن|دواء)/) || [])[1] || 'الرقم';
        return `راجع ${word} اللي اتسجل (${m[2]}) وشوف لو محتاج تعديل.`;
    });
    return out.join(' ');
}

// ---------- مسودة الرسالة: بتفضل مسودة لحد ما هو يبعت ----------
function showDraftCard(v0) {
    const v = { ...v0, text: cleanDraft(v0 && v0.text) };
    if (!v.text) {
        bubble('مش واضح نص الرسالة. قولّي أكتب إيه بالظبط؟');
        return false;
    }
    const card = bubble(`مسودة رسالة${v.to ? ' لـ' + v.to : ''}:\n\n${v.text}\n\nمفيش حاجة هتطلع من التليفون غير لما تضغط «ابعت».`);
    const row = document.createElement('div');
    row.className = 'row';
    const send = document.createElement('button');
    send.className = 'act';
    send.textContent = 'ابعت';
    const copy = document.createElement('button');
    copy.className = 'alt';
    copy.textContent = 'انسخ';
    const cancel = document.createElement('button');
    cancel.className = 'alt';
    cancel.textContent = 'ألغِ';
    send.onclick = async () => {
        try {
            if (navigator.share) {
                await navigator.share({ text: v.text });
                card.textContent = 'اتفتح اختيار التطبيق اللي هيتبعت منه.';
            } else {
                await navigator.clipboard.writeText(v.text);
                card.textContent = 'اتنسخت. الصقها في واتساب أو أي تطبيق.';
            }
            state.pendingDraft = '';
            row.remove();
        } catch (e) {
            if (e && e.name !== 'AbortError') status('مقدرتش أفتح المشاركة. جرّب تاني.', true);
        }
    };
    copy.onclick = async () => {
        try { await navigator.clipboard.writeText(v.text); card.textContent = 'اتنسخت.'; state.pendingDraft = ''; row.remove(); }
        catch { status('النسخ مش راضي يشتغل.', true); }
    };
    cancel.onclick = () => { card.textContent = 'تمام، مفيش حاجة اتبعتت.'; state.pendingDraft = ''; row.remove(); };
    row.append(send, copy, cancel);
    $('#log').appendChild(row);
    state.pendingDraft = v.text;
    state.history.push({ role: 'assistant', content: 'مسودة رسالة جاهزة: ' + v.text });
    if (state.history.length > 28) state.history = state.history.slice(-28);
    store.set('history', state.history);
    return true;
}

// ---------- المسار الأساسي ----------
async function handleText(text, { spoke = false } = {}) {
    if (!text || state.busy) return;
    if (lockOpen) { lockShow(true); return; }
    // المسودة اللي على الشاشة بتتعدّل في الدور اللي بعده بس
    const draftPending = !!state.pendingDraft;
    const prevDraft = state.pendingDraft || '';
    state.pendingDraft = '';
    state.busy = true;
    bubble(text, 'card me');
    // فقاعة نقط تلاتة بس، من غير كلام ومن غير عداد
    const stopThinking = () => {};
    try {
        const named = /(?:اسمي|انا اسمي|أنا اسمي)\s+([^\n،,.؟!]{2,40})/.exec(text);
        if (named) {
            // «اسمي سامي وبشتغل في محل» → الاسم «سامي» بس
            const name = named[1].split(/\s+(?:و|وب|وع)/)[0].split(/\s+/).slice(0, 3).join(' ').trim();
            state.profile = { ...state.profile, name: name || named[1].trim() };
            store.set('profile', state.profile);
        }
        // «اعملي ريكورد» / «سجل صوتي»: بنفتح المكالمة اللي بتسجل وبتسمع
        if (/(ريكورد|ريكورد|تسجيل صوتي|سجل صوتي|سجّل صوتي|سجلني|سجل لى صوت|اسجل صوتي)/.test(bare(text))) {
            stopThinking();
            state.busy = false;
            bubble('تمام، بسمعك دلوقتي. اتكلم عادي وأنا هرد عليك.');
            setTimeout(function () { try { $('#mic').click(); } catch (e) {} }, 300);
            paintStarters();
            return;
        }
        // «فاكرني؟» بنجاوب من الذاكرة على طول، من غير موديل
        if (/(فاكرني|فاكرنى|فاكر عني|فاكر عنى|انت فاكر|إنت فاكر|افتكرني|بتفكرني)/.test(bare(text))) {
            stopThinking();
            const known = (state.memories || []).slice(-10);
            const toYou = function (m) {
                return String(m)
                    .replace(/^اسمه\s+/, 'إنك ')
                    .replace(/^بيشتغل\s+/, 'وبتشتغل ')
                    .replace(/^ساكن في\s+/, 'وساكن في ')
                    .replace(/^بيحاول يبطل\s+/, 'وبتحاول تبطل ')
                    .replace(/^بيكتب\s+/, 'وبتكتب ');
            };
            const seenBefore = store.get('seen', false);
            const body = known.length
                ? 'فاكر طبعاً ' + known.map(toYou).join('، ') + '.'
                : (seenBefore
                    ? 'ذاكرتي على الجهاز ده اتسمحت، فمش فاكر حاجة عنك دلوقتي ومش هخترع. قولّي اسمك وبتشتغل في إيه وأنا هحفظهم تاني.'
                    : 'لسه مفيش حاجة عنك. قولّي اسمك وبتشتغل في إيه وأنا هفتكرها.');
            bubble(body);
            rememberTurn(text, body);
            state.busy = false;
            paintStarters();
            return;
        }
        // لينك: بنفتحه ونقراه ونرد منه
        const urlM = /(https?:\/\/[^\s<>"']+)/.exec(text);
        if (urlM) {
            stopThinking();
            await linkAnswer(text, urlM[1]);
            state.busy = false;
            paintStarters();
            return;
        }
        // عدّ: بنعد بنفسنا على طول
        const countM = /(?:تعد|اعد|عدّ|عد)\s*(?:لحد|ل|حتى)\s*(\d+|[٠-٩]+|كام|كم)/.exec(bare(text));
        if (countM && /(تعد|اعد|عدّ)/.test(bare(text))) {
            stopThinking();
            const words = ['واحد', 'اتنين', 'تلاتة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'تمانية', 'تسعة', 'عشرة'];
            let n = 10;
            const raw = countM[1];
            if (/^\d+$/.test(raw)) n = Math.min(50, Math.max(1, parseInt(raw, 10)));
            else if (/^[٠-٩]+$/.test(raw)) n = Math.min(50, Math.max(1, parseInt(raw.replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); }), 10)));
            const out = [];
            for (let i = 1; i <= n; i++) out.push(i <= 10 ? words[i - 1] : String(i));
            const body = 'أعدّ عادي: ' + out.join('، ') + (n === 10 ? '. وتقدر تقولي لحد كام بالظبط.' : '.');
            bubble(body);
            rememberTurn(text, body);
            state.busy = false;
            paintStarters();
            return;
        }
        // سؤال محتاج الدنيا برة: بندور فعلاً، ولو البحث فشل بنقول كده وما بنخترعش
        const webWanted = /(دور|ابحث|بحث|اخبار|أخبار|اخر حاجة|آخر حاجة|احدث|أحدث|اسعار|أسعار|سعر|في العالم|السوق|2026|2027|2028|2029|2030|2031|2032|2033|2034|2035|رشحلي|رشح لى|ترشحلي|ترشح لى|تنصحني|انصحني|أنصحني|افضل|أفضل|احسن|أحسن|مقارنة|قارنلي)/.test(bare(text));
        const earlyBt = bare(text);
        const earlyFollow = earlyBt.split(/\s+/).length <= 3 || /^(ايوه|أيوه|ايوة|تمام|طيب|كم|ليه|ازاي|إزاي|امتى|فين|مين|وبعدين|كمل|احسن|أحسن|ايه|إيه|و|طب)/.test(earlyBt);
        const earlySearch = /(دور|ابحث|بحث|اخبار|أخبار|اسعار|أسعار|سعر|بكام|احدث|أحدث|اخر حاجة|آخر حاجة)/.test(earlyBt);
        if (webWanted && (!earlyFollow || earlySearch) && !/^(ازيك|عامل ايه|صباح|مساء)/.test(earlyBt)) {
            const prevU = state.history.slice().reverse().find(function (m) { return m.role === 'user' && String(m.content || '').length > 12 && m.content !== text; });
            const wq = (prevU && (earlyFollow || earlyBt.length < 28)) ? (String(prevU.content).slice(0, 160) + ' — ' + text) : text;
            // البحث له سقف وقت صلب: لو اتأخر، بنرد من الموديل نفسه بدل ما نفضل واقفين
            const w = await Promise.race([
                webAnswer({ question: wq, baseUrl: state.settings.baseUrl, timeoutMs: 22000 }),
                new Promise(function (r) { setTimeout(function () { r({ ok: false, reason: 'slow' }); }, 20000); })
            ]);
            if (w.ok) {
                stopThinking();
                bubble(w.answer);
                if (w.sources && w.sources.length) sourcesBlock(w.sources);
                rememberTurn(text, w.answer);
            } else {
                const fb = await chatReply({ text: text, history: state.history, memories: state.memories, facts: factsBlock(), baseUrl: state.settings.baseUrl, timeoutMs: 14000 }).catch(function () { return ''; });
                stopThinking();
                const line = 'دورت على النت ومفيش حاجة أقدر أستند عليها. ';
                bubble(fb ? line + String(fb).trim() : line + 'قولّي السؤال بطريقة تانية.');
                rememberTurn(text, 'مفيش نتيجة بحث.');
            }
            state.busy = false;
            paintStarters();
            return;
        }
        // رد قصير بيكمل الكلام: بيتفسّر على آخر حاجة اتقالت، مش على إنه سؤال جديد
        if (earlyFollow && !earlySearch) {
            const lastBot = state.history.slice().reverse().find(function (m) { return m.role === 'assistant' && String(m.content || '').length > 15; });
            const ask = lastBot ? ('ده تكملة لكلامنا. آخر حاجة قلتها له: «' + String(lastBot.content).slice(0, 220) + '». سؤاله دلوقتي: ' + text) : text;
            const ans = await chatReply({ text: ask, history: state.history, memories: state.memories, facts: factsBlock(), baseUrl: state.settings.baseUrl, timeoutMs: 14000 }).catch(function () { return ''; });
            stopThinking();
            const line = ans || 'مش فهمت قصدك، وضّحلي أكتر؟';
            bubble(line);
            rememberTurn(text, line);
            state.busy = false;
            paintStarters();
            return;
        }
        // طلب خطة: من السجل اللي عندنا وبسأله هو، من غير ما الموديل يخترع خطوات
        if (/(خطة|خطه|خطط|نظملي|نظم لى)/.test(bare(text)) && !/[؟?]/.test(text)) {
            stopThinking();
            const have = summaryFromRecords('ملخص');
            const body = have
                ? `عايز خطة. اللي في سجلي: ${have.replace('اللي في سجلي:', '').trim()} قولّي إيه اللي تحب يبقى في الخطة وأنا أرتبه.`
                : 'عايز خطة. قولّي إيه اللي لازم يتعمل وأنا أرتبه.';
            bubble(body);
            rememberTurn(text, body);
            state.busy = false;
            paintStarters();
            return;
        }
        const me = selfAnswer(text);
        if (me) {
            stopThinking();
            bubble(me);
            rememberTurn(text, me);
            state.busy = false;
            paintStarters();
            return;
        }
        const op = opinionFromRecords(text);
        if (op) {
            stopThinking();
            bubble(op);
            rememberTurn(text, op);
            state.busy = false;
            paintStarters();
            return;
        }
        const summ = summaryFromRecords(text);
        if (summ) {
            stopThinking();
            bubble(summ);
            rememberTurn(text, summ);
            state.busy = false;
            paintStarters();
            return;
        }
        const rec = parseLogRecord(text);
        if (rec) {
            if (rec.extras.length) {
                state.heard = (state.heard || []).concat(rec.extras).slice(-12);
                store.set('heard', state.heard);
            }
        }
        const wantsImage = /(اعملي صورة|اعمل صورة|اعمل لي صورة|اعمليلى صورة|ارسملي|ارسم لى|ارسم لي|ارسم|لوجو|لوغو|ديزاين|صورة ل|صوّر|صور لي|عايز صورة|عاوز صورة)/.test(bare(text));
        if (wantsImage) {
            stopThinking();
            await imageAnswer(text);
            state.busy = false;
            paintStarters();
            return;
        }
        const structured = /(فكرني|فكرنى|ذكرني|ذكرنى|نبهني|نبهنى|اكتب رسالة|اكتب رساله|ابعت|سجل|سجللي|لخصلي|لخص لى|اللي اتسجل|سجلي|اعمل خطة|اعمل خطه|نظملي|نظم لى)/.test(bare(text));
        if (!structured) {
            const bt = bare(text);
            const followUp = bt.split(/\s+/).length <= 3 || /^(ايوه|أيوه|ايوة|تمام|طيب|كم|ليه|ازاي|إزاي|امتى|فين|مين|وبعدين|كمل|احسن|أحسن|ايه|إيه|و|طب)/.test(bt);
            const explicitSearch = /(دور|ابحث|بحث|اخبار|أخبار|اسعار|أسعار|سعر|بكام|احدث|أحدث|اخر حاجة|آخر حاجة)/.test(bt);
            const webNeeded = (!followUp || explicitSearch) && /(دور|ابحث|بحث|اخبار|أخبار|اخر حاجة|آخر حاجة|احدث|أحدث|اسعار|أسعار|سعر|في العالم|السوق|2026|2027|2028|2029|2030|2031|2032|2033|2034|2035|رشحلي|رشح لى|ترشحلي|ترشح لى|تنصحني|انصحني|أنصحني|افضل|أفضل|احسن|أحسن|مقارنة|قارنلي|تكلفني|بكام)/.test(bt);
            let searchQ = text;
            if (webNeeded) {
                const prevUser = state.history.slice().reverse().find(function (m) { return m.role === 'user' && String(m.content || '').length > 12 && m.content !== text; });
                if (prevUser && (followUp || bt.length < 28)) searchQ = String(prevUser.content).slice(0, 160) + ' — ' + text;
            }
            const deflectRe = /(بره ملعبي|بره مجالي|مش من ايدي|مش من إيدي|خارج تخصصي|مش تخصصي|خد بالك من نفسك، ولو تحب نحكي|مش هقول حاجة مش من كلامك|أنا كمبيوتر|انا كمبيوتر|مساعد نصي|كل كلامنا كتابة|شغال لوحدي|معذرة|ما أقدرش|ما اقدرش|نموذج لغوي|أنا برنامج)/;
            let outText = '';
            let searchCtx = '';
            if (webNeeded) {
                const w = await webAnswer({ question: searchQ, baseUrl: state.settings.baseUrl, timeoutMs: 22000 });
                if (w.ok) {
                    // نشيل جمل «المصادر مش محددة» من نص البحث نفسه قبل ما نغذيه للموديل
                    searchCtx = String(w.answer || '').split(/(?<=[.!؟])\s+/).filter(function (one) { return !/(المصادر|النتائج|البحث|المصدر)[^.؟]{0,40}(لا تحدد|مش محددة|مش بتحدد|لا تذكر|مذكرتش|مفيش)/.test(one); }).join(' ').trim();
                    if (!searchCtx) searchCtx = String(w.answer || '').trim();
                    state.lastSources = w.sources || [];
                }
            }
            const searchRules = '\n\nقواعد الرد لما تكون دي نتيجة البحث:\n- ابدأ بالترشيح أو الإجابة نفسها من أول كلمة. ممنوع تبدأ بجملة عن المصادر أو عن اللي المصادر قالته أو ماقالتهوش.\n- لو البحث فيه كذا موديل أو كذا اختيار، اختار واحد بالاسم وقول ليه في سطر، وبعدين اذكر التانيين في سطر واحد.\n- استخدم الأرقام والأسعار اللي في البحث زي ما هي، ومتخمنش رقم من عندك.\n- خلي الرد قصير: 3 جمل، ولو فيه تفصيل 4 جمل بالكتير.';
            const factsForChat = factsBlock() + (searchCtx ? '\n\nنتيجة البحث:\n' + searchCtx + searchRules : '\n\nخلي الرد قصير: من جملتين لأربع. لو وصفة أو خطوات، 4 خطوات بالكتير.');
            let askText = text;
            if (followUp) {
                const lastBot = state.history.slice().reverse().find(function (m) { return m.role === 'assistant' && String(m.content || '').length > 15; });
                if (lastBot) askText = 'ده تكملة لكلامنا. آخر حاجة قلتها له: «' + String(lastBot.content).slice(0, 220) + '». سؤاله دلوقتي: ' + text;
            }
            if (/^(كم|كام|بكام|بكم|بكام ده|السعر|سعره|سعرها)\s*[؟?!.]*$/.test(bare(text))) {
                askText = 'سؤاله دلوقتي عن السعر بالظبط: «' + text + '». يعني عايز يعرف بكام. رد بالسعر من غير ما تفترض إنه بيسأل عن حاجة تانية زي الكاميرا. ' + askText;
            }
            const live = streamBubble();
            try { outText = await chatReplyStream({ text: askText, history: state.history, memories: state.memories, facts: factsForChat, baseUrl: state.settings.baseUrl, timeoutMs: 18000, onDelta: function (t) { live.set(t); } }); } catch (e) { outText = ''; }
            if (!outText) {
                try { outText = await chatReply({ text: askText, history: state.history, memories: state.memories, facts: factsForChat, baseUrl: state.settings.baseUrl, timeoutMs: 18000 }); } catch (e) { outText = ''; }
            }
            if (!outText && searchCtx) outText = searchCtx;
            if (outText && /^(المصادر|المصدر|sources?)\s*:/.test(String(outText).trim())) outText = '';
            // لو الرد بيقول «المصادر مش محددة» بدل ما يختار، نخليه يختار
            if (outText && /(المصادر لا تحدد|المصادر لا تذكر|المصادر مش محددة|لا تحدد إصدار|المصادر مذكرتش)/.test(outText)) {
                const pick = await chatReply({ text: text + '\n\nدي نتيجة البحث:\n' + outText + '\n(اختار إجابة واحدة محددة من دول، قول اسمها صريح وبرّرها في جملتين. ممنوع تقول إن المصادر مش محددة أو إن مفيش ترشيح.)', history: [], memories: state.memories, facts: '', baseUrl: state.settings.baseUrl, timeoutMs: 16000 }).catch(function () { return ''; });
                if (pick) {
                    const cleaned = String(pick).split(/(?<=[.!؟])\s+/).filter(function (one) { return !/(المصادر لا تحدد|المصادر لا تذكر|المصادر مش محددة|لا تحدد إصدار|مفيش ترشيح)/.test(one); }).join(' ').trim();
                    if (cleaned) outText = cleaned;
                }
            }
            if (outText && deflectRe.test(bare(outText))) {
                const again = await chatReply({ text: text + '\n(جاوب على السؤال ده نفسه بمعلومة حقيقية، من غير أي تهرب.)', history: state.history, memories: state.memories, facts: factsBlock(), baseUrl: state.settings.baseUrl, timeoutMs: 18000 }).catch(function () { return ''; });
                if (again && !deflectRe.test(bare(again))) outText = again;
            }
            if (searchCtx && outText) {
                const sents = String(outText).split(/(?<=[.!؟])\s+/).filter(Boolean);
                while (sents.length > 1 && /(المصادر|النتائج|البحث)[^.؟]{0,60}(لا تحدد|مش محددة|مش بتحدد|لا تذكر|مذكرتش|مفيش|مش محددانلي|محدد)/.test(sents[0])) sents.shift();
                outText = sents.join(' ').trim();
            }
            const blockedChat = outText ? factGuard(text, outText) : '';
            if (blockedChat) {
                const parts2 = String(outText).split(/(?<=[.!؟])\s+/).filter(Boolean);
                const kept2 = parts2.filter(function (one) { return !factGuard(text, one); });
                outText = kept2.length ? kept2.join(' ').trim() : '';
            }
            // كلام عن نفسها كجهاز أو إنها مش قادرة مبيوصلش للمستخدم
            if (outText) {
                const metaRe = /(أنا كمبيوتر|انا كمبيوتر|مساعد نصي|كل كلامنا كتابة|شغال لوحدي|نموذج لغوي|أنا برنامج|معذرة|محتاج تفاصيل أكتر|محتاج تفاصيل اكتر)/;
                const parts3 = String(outText).split(/(?<=[.!؟])\s+/).filter(Boolean);
                const kept3 = parts3.filter(function (one) { return !metaRe.test(one); });
                if (kept3.length) outText = kept3.join(' ').trim();
            }
            stopThinking();
            if (!outText) outText = 'مش قادر أجيب إجابة على السؤال ده دلوقتي. جرّب تسألني تاني بعد شوية.';
            live.finish(outText);
            if (state.lastSources && state.lastSources.length) { sourcesBlock(state.lastSources); state.lastSources = []; }
            rememberTurn(text, outText);
            state.busy = false;
            paintStarters();
            return;
        }
        const askOpts = {
            text,
            provider: state.settings.provider,
            model: state.settings.model || PROVIDERS[state.settings.provider].defaultModel,
            apiKey: state.settings.key,
            baseUrl: state.settings.baseUrl,
            safetyId: state.deviceId,
            context: cycleText(),
            memories: state.memories,
            history: state.history,
            facts: factsBlock(),
            timeoutMs: 16000
        };
        const failed = (r) => !!(r && r.source === 'local' && /timeout|all-failed|network|error|http/.test(String(r.reason || '')));
        let res;
        if (rec) res = { intent: 'log', values: rec.values, source: 'local', reply: '' };
        else {
            res = await understand(askOpts);
            // محاولة تانية قبل ما يقول «مش قادر» — البطء مرة واحدة مش عطل
            if (failed(res)) {
                const again = await understand(askOpts);
                if (!failed(again)) res = again;
            }
        }
        stopThinking();
        if (res.profile && Object.keys(res.profile).length) {
            state.profile = { ...state.profile, ...res.profile };
            store.set('profile', state.profile);
        }
        if (res.memories && res.memories.length) addMemories(res.memories);
        if (res.intent === 'log') {
            const v = res.values;
            const preview = buildRowPreview(v);
            let head = `هسجل ${v.amount} ${fieldPhrase(v.field, v.house)}.`;
            if (preview) {
                const ltr = (x) => '\u2066' + String(x) + '\u2069';
                head += `\n\nفي ملف «${ltr(state.sheetTable.name)}» ورقة «${state.sheetTable.sheet}»:\n` + preview.values.join('\n');
                if (!preview.mapped) head += '\n\n(مفيش عمود واضح للحاجة دي — راجع الصف قبل التأكيد)';
            } else {
                head += '\n\nمفيش ملف مفتوح. لو عايز التسجيل ينزل في ملف إكسل، افتح ملفك من الزرار اللي تحت.';
            }
            state.heard = (state.heard || []).concat([{ when: v.when || 'النهاردة', what: `${v.amount} ${fieldPhrase(v.field, v.house)}` }]).slice(-12);
            store.set('heard', state.heard);
            const card = bubble(head + '\n\nمش هكتب حاجة غير لما تأكد.');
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
                const wrote = preview ? commitSheetRow(preview.row) : false;
                card.textContent = `اتسجل ${v.amount} ${fieldPhrase(v.field, v.house)}.`
                    + (wrote ? `\nواتضاف صف في «${ltr(state.sheetTable.name)}». اضغط «نزّل الملف بعد التسجيل» وهتنزل نسخة من ملفك فيها الصف الجديد.` : '\nمفيش ملف مفتوح، فالتسجيل في سجل التطبيق بس.');
                rememberDone(`كلهم سجّل معايا ${v.amount} ${fieldPhrase(v.field, v.house)}.`);
                rememberTurn(text, `اتسجل ${v.amount} ${fieldPhrase(v.field, v.house)}.`);
                row.remove();
            };
            no.onclick = () => { card.textContent = 'تمام، مفيش حاجة اتسجلت.'; row.remove(); };
            if (!preview) {
                const open = document.createElement('button');
                open.className = 'alt';
                open.textContent = 'افتح ملف إكسل';
                open.onclick = () => {
                    openSettings();
                    const box = $('#sheetBox');
                    if (box) { box.scrollIntoView({ block: 'center' }); box.style.outline = '3px solid #128c7e'; setTimeout(() => { box.style.outline = ''; }, 2500); }
                };
                row.append(ok, no, open);
            } else {
                row.append(ok, no);
            }
            $('#log').appendChild(row);
        } else if (res.intent === 'plan') {
            // الخطة كمان: مفيش رقم ولا معلومة عن الشغل مش من كلامه
            const steps = (res.values && res.values.steps) || [];
            const stepText = steps.map((x) => (typeof x === 'string' ? x : (x && (x.text || x.title)) || '')).join(' | ');
            const cleanSteps = steps.filter((x) => { const one = (typeof x === 'string' ? x : (x && (x.text || x.title)) || ''); return !factGuard(text, one); });
            if (cleanSteps.length) await runPlan(cleanSteps);
            else bubble('الخطة من غير أرقام من عندي: قولّي إيه اللي عايز تعمله وأنا أرتبه.');
        } else if (res.intent === 'draft') {
            if (!showDraftCard(res.values)) {
                state.busy = false;
                paintStarters();
                return;
            }
        } else if (res.intent === 'remind') {
            const r = setReminder(res.values);
            const mins = res.values.minutes;
            const when = mins >= 60 ? `${Math.round(mins / 60)} ساعة` : `${mins} دقيقة`;
            bubble(`تمام، هفكرك بعد ${when}: ${r.text}\n(التذكير بيشتغل والتطبيق مفتوح.)`);
        } else if (res.intent === 'ask_cycle') {
            // بلوك الأرقام بيتعرض لما هو يسأل عن سجله، مش أي سؤال تاني
            if (/(سجل|سجلي|ارقامي|أرقامي|النهاردة عملت|عندي كام|قولي عملت|اللي اتسجل|الملخص|ملخص اليوم)/.test(text)) bubble(cycleText());
            else bubble('مش فاهم قصدك بالظبط. قولّي تاني؟');
        } else {
            const intro = res.source === 'local' && state.profile.name && /(?:اسمي|انا اسمي|أنا اسمي|بشتغل|شغلي)/.test(text);
            // لو المستخدم طلب كتابة رسالة والموديل رد بنص الرسالة، نعرضها مسودة تستنى موافقته
            const askedToWrite = /(\u0627\u0643\u062a\u0628|\u0628\u0639\u062a|\u0642\u0648\u0644|\u0631\u062f)\s*.{0,12}(\u0631\u0633\u0627\u0644\u0629|\u0645\u064a\u0633\u062f\u062c|\u0648\u0627\u062a\u0633)/.test(text);
            const quoted = /[\"\u201c\u00ab]([^\"\u201d\u00bb]{6,400})[\"\u201d\u00bb]/.exec(res.reply || '');
            if (res.intent === 'chat' && askedToWrite && quoted) {
                res.intent = 'draft';
                res.values = { to: '', text: quoted[1].trim() };
            }
            // الرد لازم يبقى نص: بعض الموديلات بترجع جوه الرد حاجة متداخلة
            const asText = (x) => (typeof x === 'string' ? x : (x && typeof x.text === 'string' ? x.text : (x && typeof x.reply === 'string' ? x.reply : '')));
            let outText = asText(res.reply) || asText(res.values && res.values.text) || 'مش فاهم الطلب.';
            outText = tidyNumbers(noRecordAsOrder(outText));
            // ممنوع يتهرب من سؤال عام: لو رد بجملة «بره مجالي» نسأله تاني بصراحة
            const deflect = /(بره ملعبي|بره مجالي|مش من ايدي|مش من إيدي|ده خارج تخصصي|مش تخصصي|احب اساعدك في ايه من شغلك|أحب أساعدك في إيه من شغلك|خد بالك من نفسك، ولو تحب نحكي في حاجة تانية|مش هقول حاجة مش من كلامك|قولي احب اساعدك في ايه)/.test(bare(outText));
            if (deflect && !/(شغل|أرقام|ارقام|عنبر|دواجن|فراخ)/.test(bare(text))) {
                // مش رد: بندور على السؤال نفسه، وبعدين نسأل الموديل تاني بصراحة
                    const w2 = await webAnswer({ question: text, baseUrl: state.settings.baseUrl, timeoutMs: 22000 });
                stopThinking();
                if (w2.ok) {
                    outText = w2.answer;
                    bubble(outText);
                    if (w2.sources && w2.sources.length) sourcesBlock(w2.sources);
                    rememberTurn(text, outText);
                    state.busy = false;
                    paintStarters();
                    return;
                }
                const again = await understand({ ...askOpts, text: text + '\n(جاوب على السؤال ده نفسه بإجابة فيها معلومة، ومتقولش إنه بره مجالك ومتقولش كلام عام.)' });
                const t2 = again && (again.reply || (again.values && again.values.text));
                if (t2 && !/(بره ملعبي|بره مجالي|مش من ايدي|مش من إيدي|خد بالك من نفسك)/.test(bare(String(t2)))) outText = String(t2);
            }
            const blocked = factGuard(text, outText);
            if (blocked) {
                // نشيل الجملة اللي فيها الحاجة الغلط ونسيب الباقي، عشان يفضل يرد على اللي قاله
                const parts = String(outText).split(/(?<=[.!؟])\s+/).filter(Boolean);
                const kept = parts.filter((one) => !factGuard(text, one));
                if (kept.length) outText = kept.join(' ').trim();
                else if (/(خطة|خطه|خطط|نظملي|نظم لى)/.test(text)) {
                    const retryP = await understand({ ...askOpts, text: text + '\n(اكتب الخطة من كلامه بس، من غير أي رقم أو اسم مش موجود.)' });
                    const rp = retryP && (retryP.reply || (retryP.values && retryP.values.text));
                    outText = (rp && !factGuard(text, String(rp))) ? String(rp) : 'الخطة من غير أرقام من عندي: قولّي إيه اللي عايز تعمله وأنا أرتبه.';
                }
                else if (/(فين|مكان|محل|مورد|مين يبيع)/.test(text)) outText = 'معنديش مكان مضمون أقولك عليه. أقدر أدور على النت لو تحب، أو تقولي انت عارف فين وأنا أساعدك في الباقي.';
                else {
                    // مفيش سطر جاهز: نسأل الموديل تاني من غير أي رقم
                    const retry = await understand({ ...askOpts, text: text + '\n(جاوب على السؤال ده نفسه من غير أي رقم مش من كلامه.)' });
                    const rt = retry && (retry.reply || (retry.values && retry.values.text));
                    const rtOk = rt && !factGuard(text, String(rt));
                    outText = rtOk ? String(rt) : 'مش هقول رقم مش متأكد منه. لو الرقم عندك قولهولي وأنا أشتغل عليه.';
                }
            }
            // ممنوع يوعد بحاجة حصلت: مفيش كتابة قبل التأكيد
            // النافق لما يزيد مش «تحسن»: لو الموديل قال العكس، الجملة بتتصحح
            const bOut = bare(outText);
            const deadWord = /(نافق|نفوق|نفق|موت|مات|فاقد)/.test(bOut);
            const praise = /(كويس|تحسن|احسن|إيجابي|ايجابي|مبشر|انتاجية كويسة|انتاجيه كويسه)/.test(bOut);
            const wentDown = /(قل|اقل|انخفض|نزل|وطي)/.test(bOut);
            if (/(نضيف|نزود|نرفع|زياده|زيادة)/.test(bOut) && /(نافق|نفوق|موت)/.test(bOut) && /(خطة|خطه|خطط|نظملي|نظم لى|اعمل ايه|نعمل ايه)/.test(bare(text))) {
                outText = 'مش هخطط لزيادة النافق. النافق بيتقلل بالتهوية والعلف والتحصين. تحب أراجع معاك أرقام اليوم؟';
            }
            const hasNumber = /\d/.test(bOut);
            // الجملة دي بترد على سؤال عن رقم، مش على أي كلام فيه نافق
            const asksAboutNumber = /(الرقم|كام|قد ايه|قد إيه|رايك|رأيك|ده كويس|كده كويس|تحسن)/.test(bare(text));
            if (deadWord && praise && hasNumber && asksAboutNumber && !wentDown) {
                outText = 'الرقم زاد، ونافق أكتر معناه خسارة أكتر مش تحسن. يستاهل تبص على السبب — تهوية، علف، أو تحصين.';
            }
            if (/^\s*مش عارف[.\s]*$/.test(outText)) outText = 'مش معايا المعلومة دي، قولّي أكتر؟';
            outText = outText.replace(/(مش عارف[،.\s]*){2,}/g, 'مش عارف، ');
            if (/\b(سجلت|حفظت|اتسجل)\b/.test(outText) && res.intent !== 'log') {
                outText = outText.replace(/\bسجلت\b/g, 'هسجل').replace(/\bحفظت\b/g, 'هفتكر').replace(/\bاتسجل\b/g, 'هيتسجل');
            }
            if (!intro && res.source === 'local') {
                const why = res.reason || '';
                if (why === 'no-key') outText = 'الخدمة المجانية مش راضية ترد دلوقتي. الشبكة عندك شغالة والتطبيق شغال، بس الخدمة نفسها مش بترد؛ هرد من اللي فاهمه على الجهاز، وجرّب تاني بعد شوية.';
                else if (why === 'rate') outText = 'الخدمة المجانية واقفة دلوقتي (حد الاستخدام). جرّب بعد دقيقة، أو اتوصل بحسابك من الإعدادات.';
                else if (why === 'timeout') outText = 'الخدمة مش بترد في الوقت. جرّب تاني بعد لحظات.';
                else if (why === 'network' || why === 'error' || why === 'http') outText = 'الخدمة اللي على النت مش راضية ترد دلوقتي. أنا شغال من غيرها، فاسألني تاني بعد شوية أو قولّي حاجة أقدر أعملها على الجهاز.';
                else if (why === 'bad-json') outText = 'الخدمة ردت برد مش مفهوم. جرّب صياغة تانية.';
                else if (why === 'all-failed') outText = failureLine(res.diag) + ' جرّب تاني بعد شوية.';
            }
            if (outText === state.lastFallback) {
                outText = 'لسه مش قادر أرد دلوقتي. جرّب تاني بعد لحظات.';
            }
            state.lastFallback = outText;
            const wantsReminder = /(فكرني|فكرنى|ذكرني|ذكرنى|نبهني|نبهنى)/.test(text);
            const editOfDraft = draftPending && !wantsReminder && /(بكره|بكرة|مش النهاردة|خليها|غير|بلاش|لا |مش كده|تعديل)/.test(text);
            if (!intro && (askedToWrite || editOfDraft)) {
                let draftBody = outText;
                if (editOfDraft) {
                    const day = /(بكره|بكرة)/.test(text) ? 'بكرة' : (/النهاردة/.test(text) ? 'النهاردة' : '');
                    if (day && draftBody.indexOf(day) < 0) {
                        const base = String(prevDraft || '').replace(/(النهاردة|دلوقتي|بكره|بكرة)/g, '').replace(/\s+/g, ' ').replace(/[.،]\s*$/, '').trim();
                        draftBody = base ? base + ' ' + day + '.' : draftBody;
                    }
                }
                if (showDraftCard({ to: '', text: draftBody })) {
                    rememberTurn(text, 'مسودة رسالة جاهزة، مستنية موافقته.');
                    state.busy = false;
                    paintStarters();
                    return;
                }
            }
            bubble(intro ? `تمام يا ${state.profile.name}، سمعت اسمك وهفتكره.` : outText);
            rememberTurn(text, intro ? `تمام يا ${state.profile.name}، سمعت اسمك وهفتكره.` : outText);
            if (res.source === 'local') status('الرد ده من الفهم اللي على الجهاز، من غير ما يوصل لخدمة.');
            const ask = (intro || res.source !== 'local') ? null : document.createElement('button');
            if (ask) {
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
                        baseUrl: state.settings.baseUrl,
                        safetyId: state.deviceId,
                        timeoutMs: 15000,
                        context: cycleText()
                    });
                    bubble(g.text || 'مالقيتش معلومة محدثة.');
                    sourcesBlock(g.sources);
                    status(g.sources.length ? '' : 'الإجابة دي من غير مصادر — خد بالك.');
                } catch (e) {
                    status('البحث مش راضي يشتغل دلوقتي. جرّب تاني.', true);
                }
                ask.disabled = false;
            };
            if (ask) $('#log').appendChild(ask);
            // زرار واحد ينسخ سبب الفشل، عشان يبعته لمحمد في ضغطة
            if (res.source === 'local' && res.diag && res.diag.length) {
                const whyBtn = document.createElement('button');
                whyBtn.className = 'act';
                whyBtn.textContent = 'ابعتلي السبب';
                whyBtn.style.marginTop = '6px';
                whyBtn.onclick = async () => {
                    try {
                        await navigator.clipboard.writeText(diagText(res.diag));
                        whyBtn.textContent = 'اتنسخ — ابعته لمحمد';
                    } catch { whyBtn.textContent = 'النسخ مش راضي يشتغل'; }
                };
                $('#log').appendChild(whyBtn);
            }
            }
        }
    } catch (e) {
        stopThinking();
        try { console.error('kolahm-turn', (e && (e.stack || e.message)) || String(e)); } catch (x) {}
        bubble('حصلت مشكلة. جرّب تاني.', 'card err');
    }
    state.busy = false;
    paintStarters();
}

// ذاكرة المحادثة: آخر الأدوار، عشان يفتكر من غير ما يعيد السؤال، وتفضل بعد إعادة التحميل
// حقائق شخصية واضحة بتتحول لذكرى دايمة، عشان تفضل حتى لو المحادثة طالت
// ---------- الذاكرة: بنستخرج من كلامه هو بس، سطر قصير لكل حاجة، ومفيش اختراع ----------
const MEM_SLOTS = {
    name: { re: /(?:اسمي|انا اسمي|أنا اسمي)\s+([^\n،,.؟!]{2,30})/, label: 'اسمه' },
    work: { re: /(?:بشتغل|أشتغل|اشتغل|شغال)\s*(?:في|ب|ك)?\s*([^\n،,.؟!]{3,40})/, label: 'بيشتغل' },
    city: { re: /(?:ساكن|عايش|مقيم)\s+(?:في|ف)?\s*([\u0600-\u06FF ]{3,25})/, label: 'ساكن في' },
    habit: { re: /(?:بحاول\s*(?:أ|ا)?بطل|بحاول\s+ابطل|بطّلت|بطلت)\s+([^\n،,.؟!]{2,30})/, label: 'بيحاول يبطل' },
    writing: { re: /(?:بكتب|أكتب|اكتب|بألف|بتألف|شغال على|بعمل)\s+([^\n،,.؟!]{3,40})/, label: 'بيكتب', need: /(رواية|روايه|كتاب|قصة|قصه|مشروع|بحث|فيديو|مقال|سكريبت)/ }
};
function normAr(t) { return String(t || '').replace(/[\u064B-\u0652]/g, '').replace(/\s+/g, ' ').trim(); }
function extractMemorySlots(text) {
    const t = normAr(text);
    const out = [];
    for (const key of Object.keys(MEM_SLOTS)) {
        const slot = MEM_SLOTS[key];
        const m = slot.re.exec(t);
        if (!m) continue;
        let v = String(m[1] || '').trim();
        v = v.split(/\s+(?:وب|وع|و)(?=[\u0600-\u06FF])/)[0].split(/\s+/).slice(0, 5).join(' ').trim();
        if (v.length < 2) continue;
        if (slot.need && !slot.need.test(v)) continue;
        out.push({ key: key, line: slot.label + ' ' + v });
    }
    return out;
}
function rememberFacts(userText) {
    const t = String(userText || '');
    // أقارب: «اخويا اسمه …»
    const rel = /(اخويا|أخويا|ابويا|أبويا|امى|أمي|مراتى|مراتي|صاحبى|صاحبي|ابنى|ابني|ابنتى|ابنتي)\s+(?:اسمه|اسمها)\s+([^\s،,.؟!]{2,20})/.exec(normAr(t));
    if (rel) addMemories([`${rel[1]} اسمه ${rel[2]}`]);
    const found = extractMemorySlots(t);
    if (!found.length) return;
    const slots = store.get('memSlots', {}) || {};
    for (const f of found) {
        if (slots[f.key] === f.line) continue;
        const old = slots[f.key];
        if (old) {
            const i = state.memories.indexOf(old);
            if (i >= 0) state.memories.splice(i, 1);
        }
        slots[f.key] = f.line;
        if (!state.memories.includes(f.line)) state.memories.push(f.line);
    }
    store.set('memSlots', slots);
    store.set('memories', state.memories);
    paintMemories();
}
function rememberTurn(userText, replyText) {
    const clean = String(replyText || '').trim().slice(0, 600);
    if (!userText || !clean) return;
    rememberFacts(userText);
    state.history.push({ role: 'user', content: String(userText).slice(0, 500) });
    state.history.push({ role: 'assistant', content: clean });
    if (state.history.length > 28) state.history = state.history.slice(-28);
    store.set('history', state.history);
}

$('#lockGo').onclick = lockSubmit;
$('#lockChange').onclick = function () {
    lockMode = 'change';
    lockSetupMode(true);
    $('#lockTitle').textContent = 'غيّر الكود';
    $('#lockMsg').textContent = 'اكتب الكود القديم، وتحته الكود الجديد.';
    $('#lockCode').value = '';
    $('#lockCode2').value = '';
    $('#lockCode2').placeholder = 'الكود الجديد';
    lockError('');
    lockShow(true);
};
$('#lockNow').onclick = function () {
    store.set('lockCode', '');
    location.reload();
};
$('#lockForgot').onclick = lockForgot;
$('#lockCode').addEventListener('keydown', function (e) { if (e.key === 'Enter') lockSubmit(); });
$('#lockCode2').addEventListener('keydown', function (e) { if (e.key === 'Enter') lockSubmit(); });
lockBoot();
setTimeout(function () { store.set('seen', true); }, 1200);
$('#hangUp').onclick = () => stopCall();
$('#mic').onclick = async () => {
    if (state.busy) return;
    if (!$('#call').hidden) { stopCall(); return; }
    await startCall();
    return;
    if (!state.stt && (state.speech.phase === 'downloading' || state.speech.phase === 'preparing')) {
        speak('السمع لسه بيجهز. تقدر تكتب دلوقتي وأنا أرد.');
        status('السمع لسه بيجهز — اكتب دلوقتي وأنا أرد عادي.');
        $('#type').focus();
        return;
    }
    if (!state.stt && state.speech.phase === 'waiting-wifi') {
        status('بنزّل السمع دلوقتي…');
        prepareSpeech({ force: true });
        speak('بنزّل السمع دلوقتي. تقدر تكتب في الوقت ده.');
        $('#type').focus();
        return;
    }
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
        status('الميكروفون مش راضي يفتح. اتأكد إن التطبيق مسموح له يستخدمه.', true);
        if (state.recorder) await stopRec().catch(() => {});
    }
};
const camFile = document.createElement('input');
camFile.type = 'file';
camFile.accept = 'image/*';
camFile.capture = 'environment';
camFile.hidden = true;
document.body.appendChild(camFile);
camFile.onchange = async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (f) await lookAtPhoto(f);
};
$('#cam').onclick = () => camFile.click();
// تعديل صورة: شاشة كاملة في المتصفح، من غير رفع ولا مفتاح
$('#edit').onclick = () => { location.href = './photo.html?v=110'; };
// صوت أو فيديو → كلام: بنطلع الصوت في المتصفح ونبعت الصوت بس
const trFile = document.createElement('input');
trFile.type = 'file';
trFile.accept = 'video/*,audio/*';
trFile.hidden = true;
document.body.appendChild(trFile);
function transcriptCard(text) {
    const d = document.createElement('div');
    d.className = 'card';
    const p = document.createElement('div');
    p.style.whiteSpace = 'pre-wrap';
    p.style.lineHeight = '1.7';
    p.textContent = text;
    const b = document.createElement('button');
    b.className = 'act';
    b.textContent = 'انسخ';
    b.style.marginTop = '10px';
    b.onclick = async () => {
        try { await navigator.clipboard.writeText(text); b.textContent = 'اتنسخ'; }
        catch (e) { b.textContent = 'النسخ مش راضي'; }
    };
    d.append(p, b);
    $('#log').appendChild(d);
    $('#log').scrollTop = $('#log').scrollHeight;
}
function emailCard(text) {
    const d = document.createElement('div');
    d.className = 'card';
    const p = document.createElement('div');
    p.style.whiteSpace = 'pre-wrap';
    p.style.lineHeight = '1.7';
    p.textContent = text;
    const b = document.createElement('button');
    b.className = 'act';
    b.textContent = 'انسخ الإيميل';
    b.style.marginTop = '10px';
    b.onclick = async () => {
        try { await navigator.clipboard.writeText(text); b.textContent = 'اتنسخ'; }
        catch (e) { b.textContent = 'النسخ مش راضي'; }
    };
    d.append(p, b);
    $('#log').appendChild(d);
    $('#log').scrollTop = $('#log').scrollHeight;
}
async function linkAnswer(text, url) {
    const think = bubble('•••', 'card think');
    const stop = function () { try { think.remove(); } catch (e) {} };
    let j = null;
    let pageText = '';
    let fromSearch = false;
    try {
        const res = await fetch(WORKER_BASE + '/fetch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: url }) });
        j = await res.json().catch(function () { return null; });
        if (res.ok && j && j.text) {
            pageText = j.text;
        } else {
            const slug = decodeURIComponent(String(url).split('?')[0].split('/').filter(Boolean).pop() || '').replace(/[-_+]+/g, ' ').slice(0, 120);
            const w = await webAnswer({ question: slug, baseUrl: state.settings.baseUrl, timeoutMs: 20000 });
            if (!w.ok || !w.answer) {
                stop();
                bubble('اللينك مش راضي يتفتح (' + ((j && j.error) || ('http' + res.status)) + ')، ودورت عليه في البحث ومفيش حاجة أقدر أستند عليها. ابعتلي نص الوظيفة أو لينك تاني.');
                return;
            }
            pageText = w.answer;
            fromSearch = true;
            if (w.sources && w.sources.length) state.lastSources = w.sources;
        }
    } catch (e) {
        stop();
        bubble('اللينك مش راضي يتفتح دلوقتي.');
        return;
    }
    j = Object.assign({}, j || {}, { text: pageText });
    const isJob = /(وظيف|شغل|job|career|hiring|توظيف|apply|vacanc|مطلوب)/i.test((j.text || '').slice(0, 4000) + ' ' + url + ' ' + text);
    const ask = isJob
        ? 'المستخدم بعتلك لينك وظيفة ومحتاج قرار يخصه هو. اللي فاكره عنه:\n' + (factsBlock() || 'مفيش') + '\n\n' + (fromSearch ? 'دي نتيجة بحث عن اللينك (الصفحة نفسها مش مسموح تفتح):\n' : 'نص الصفحة:\n') + pageText + '\n\nاكتب بالمصري: أول جملة حكم صريح «ينفعه ولا لأ» وسببها من خبرته هو بالاسم (سنينه في أمهات هبرد، المزرعة اللي بيديرها، شغله الحالي)، وبعدها قارن الوظيفة بشروطه اللي فوق (السكن، والمرتب، ومكان الشغل — زي ما هما مكتوبين في اللي فاكره عنه) وقول هو ناقص إيه بالظبط. بعدين ٣ نقط بأهم اللي مطلوب. بعدين سطر فيه ---إيميل--- وبعده إيميل تقديم ٤ سطور يبدأ بأول حاجة فيه تناسب خبرته هو، وبعده سطر واحد عن شروطه. ممنوع «محتاج تفاصيل أكتر» وممنوع أي سؤال.'
        : 'لخص الصفحة دي بالمصري في ٥ نقط قصيرة، ولو فيها أرقام أو أسعار اذكرها زي ما هي:\n' + j.text;
    let reply = '';
    try { reply = await chatReply({ text: ask, history: [], memories: state.memories, facts: factsBlock(), baseUrl: state.settings.baseUrl, timeoutMs: 25000 }); } catch (e) { reply = ''; }
    stop();
    if (!reply) { bubble('فتحت الصفحة بس مش قادر ألخصها دلوقتي. جرّب تاني.'); return; }
    let parts = String(reply).split(/---\s*إيميل\s*---/);
    if (isJob && !(parts[1] && parts[1].trim())) {
        const mail = await chatReply({
            text: 'اكتب إيميل تقديم قصير (٤ سطور) بالمصري، جاهز يتبعت، عن الوظيفة دي: ' + (j.title || '') + ' | ومحتواه: ' + String(parts[0]).slice(0, 600) + ' | المستخدم: ' + (factsBlock() || '') + ' | اكتب اسمه في آخر الإيميل لو معروف من اللي فاكره، وممنوع أي رقم عن خبرته أو مزارعه أو مرتبه مش موجود في اللي فاكره، وممنوع أي سؤال أو شرح، الإيميل بس.',
            history: [], memories: state.memories, facts: '', baseUrl: state.settings.baseUrl, timeoutMs: 16000
        }).catch(function () { return ''; });
        if (mail && String(mail).trim()) parts = [parts[0], String(mail)];
    }
    bubble(parts[0].trim());
    if (parts[1] && parts[1].trim()) emailCard(parts[1].trim());
    rememberTurn(text, parts[0].trim().slice(0, 300));
}
async function transcribeFile(file) {
    if (!file || state.busy) return;
    state.busy = true;
    bubble(file.name + ' — ' + (Math.round((file.size / 1048576) * 10) / 10) + ' ميجا', 'card me');
    const think = bubble('•••', 'card think');
    try {
        let out;
        try { out = await extractWav(file); }
        catch (e) {
            try { think.remove(); } catch (e2) {}
            bubble('الملف ده مش بيتقري كصوت. جرّب MP4 أو M4A أو MP3 أو WAV.');
            state.busy = false;
            return;
        }
        try { think.remove(); } catch (e) {}
        const mb = out.wav.size / 1048576;
        if (mb > 25) {
            bubble('الصوت بعد ما طلعناه ' + (Math.round(mb * 10) / 10) + ' ميجا، والحد ٢٥ ميجا. قسّمه جزئين وأنا أحوّل كل جزء.');
            state.busy = false;
            return;
        }
        const est = Math.max(5, Math.round(out.seconds / 6));
        bubble('الصوت طوله ' + fmtTime(out.seconds) + '، والتحويل هياخد حوالي ' + fmtTime(est) + '. ببدأ.');
        const t0 = Date.now();
        const r = await transcribeWav(out.wav, state.settings.baseUrl);
        if (!r.ok) {
            bubble('التحويل مش راضي يشتغل دلوقتي (' + r.why + '). جرّب تاني.');
            state.busy = false;
            return;
        }
        transcriptCard(r.text);
        bubble('خلص في ' + Math.round((Date.now() - t0) / 1000) + ' ثانية.');
        rememberTurn('حوّلت ' + file.name + ' لكلام', r.text.slice(0, 200));
    } finally {
        state.busy = false;
        paintStarters();
    }
}
$('#tr').onclick = () => trFile.click();
trFile.onchange = async (e) => {
    const f = e.target.files && e.target.files[0];
    trFile.value = '';
    await transcribeFile(f);
};
$('#kb').onclick = () => $('#type').focus();
$('#type').addEventListener('input', () => {
    const has = $('#type').value.trim().length > 0;
    $('#send').classList.toggle('on', has);
    $('#cam').style.display = has ? 'none' : 'flex';
});
$('#type').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('#send').click();
});
function paintVoice() {
    const v = $('#voiceOn');
    if (v) v.value = state.voice ? '1' : '0';
}
$('#voicePick').onchange = (e) => {
    state.voiceName = e.target.value;
    store.set('voiceName', state.voiceName);
    arVoice = null;
    pickVoice();
    speak('أهلاً، أنا كلهم. كده صوتي واضح؟');
};
$('#tryVoice').onclick = () => { arVoice = null; pickVoice(); speak('أهلاً، أنا كلهم. كده صوتي واضح؟'); };
$('#voiceOn').onchange = (e) => {
    state.voice = e.target.value === '1';
    store.set('voice', state.voice);
    paintVoice();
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
    $('#keyhelp').textContent = p.notes;
    if (p.keyUrl) {
        const a = document.createElement('a');
        a.href = p.keyUrl;
        a.target = '_blank';
        a.rel = 'noreferrer';
        a.textContent = 'افتح صفحة المفتاح';
        a.style.cssText = 'display:inline-block;margin-top:6px;color:#128c7e;text-decoration:underline';
        $('#keyhelp').appendChild(document.createElement('br'), a);
    }
    $('#baseWrap').hidden = state.settings.provider !== 'openaiCompatible';
    $('#baseUrl').value = state.settings.baseUrl || '';
}
sel.onchange = () => { state.settings.provider = sel.value; state.settings.model = PROVIDERS[sel.value].defaultModel; paintSettings(); };
$('#pickAvatar').onclick = () => $('#avatarFile').click();
$('#avatarFile').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
        const dataUrl = await shrinkImage(f);
        state.persona = { ...state.persona, avatar: dataUrl, custom: true };
        store.set('persona', state.persona);
        paintPersona();
    } catch (err) { status('مقدرتش أقرا الصورة. جرّب صورة تانية.', true); }
};
$('#botNameInput').oninput = (e) => {
    state.persona = { ...state.persona, name: e.target.value.trim().slice(0, 24) || 'كلهم' };
    store.set('persona', state.persona);
    paintPersona();
};
$('#share').onclick = shareLast;
function connectMsg(msg) {
    const el = $('#connectMsg');
    if (el) el.textContent = msg || '';
    status(msg || '');
}
function openSettings() { paintSettings(); paintVoice(); paintVoicePicker(); paintMemories(); $('#settings').hidden = false; }
$('#faceBtn').onclick = () => { location.href = './face.html'; };
$('#whoBtn').onclick = openSettings;
$('#menuBtn').onclick = openSettings;
$('#close').onclick = () => { $('#settings').hidden = true; };
$('#connect').onclick = () => { startKadoConnect(); };
if (location.protocol === 'https:' && !/localhost|127\.0\.0\.1/.test(location.hostname)) {
    const c = $('#connect');
    if (c) { c.disabled = true; c.style.opacity = '.55'; }
    const m = $('#connectMsg');
    if (m) m.textContent = 'الاتصال بحساب خارجي محتاج تطبيق مثبّت أو سيرفر؛ من صفحة الويب الخدمة بترفض الطلبات. التطبيق شغال عادي من غير أي حساب.';
}
$('#save').onclick = () => {
    state.settings = { provider: sel.value, model: $('#model').value.trim(), key: $('#key').value.trim(), baseUrl: $('#baseUrl').value.trim() };
    store.set('settings', state.settings);
    $('#settings').hidden = true;
    status('اتحفظ على التليفون.');
};
$('#sheetDownload').onclick = () => downloadSheetCsv();
$('#sheet').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
        $('#sheetinfo').textContent = 'بقرا الملف…';
        const bytes = new Uint8Array(await file.arrayBuffer());
        const res = await readSpreadsheet({ name: file.name, bytes });
        const t = res.tables[0];
        state.sheet = { name: file.name, rows: t.rows.length, headers: t.headers, sheet: t.name };
        state.sheetTable = { name: file.name, sheet: t.name, headers: t.headers, rows: t.rows.map((r) => [...r]) };
        state.sheetDirty = false;
        $('#sheetinfo').textContent = `الملف «${ltr(file.name)}»، ورقة «${t.name}»، فيه ${ltr(t.rows.length)} صف و${ltr(t.headers.length)} عمود.`;
    } catch (err) {
        $('#sheetinfo').textContent = 'مقدرتش اقرا الملف. اتأكد إنه ملف إكسل سليم.';
    }
};

if (!state.settings.key && !PROVIDERS[state.settings.provider].keyless) {
    status('');
}
const AVATAR_MARK = 'bubble1';
if (!state.persona.avatar || (state.persona.mark !== AVATAR_MARK && !state.persona.custom)) {
    const av = document.createElement('canvas');
    av.width = av.height = 96;
    const c = av.getContext('2d');
    c.fillStyle = '#2f6f4f';
    c.beginPath();
    c.arc(48, 48, 48, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#fff';
    c.font = 'bold 44px system-ui';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    // علامة التطبيق: دايرة كلام، مش حرف ممكن يتقرا غلط
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.moveTo(28, 30);
    c.lineTo(68, 30);
    c.quadraticCurveTo(74, 30, 74, 36);
    c.lineTo(74, 58);
    c.quadraticCurveTo(74, 64, 68, 64);
    c.lineTo(44, 64);
    c.lineTo(32, 74);
    c.lineTo(33, 64);
    c.lineTo(28, 64);
    c.quadraticCurveTo(22, 64, 22, 58);
    c.lineTo(22, 36);
    c.quadraticCurveTo(22, 30, 28, 30);
    c.closePath();
    c.fill();
    state.persona = { ...state.persona, avatar: av.toDataURL('image/png'), mark: AVATAR_MARK };
    store.set('persona', state.persona);
    paintPersona();
}
const BUILD = (new URL(import.meta.url).searchParams.get('v') || '0');
const buildChip = $('#build');
if (buildChip) buildChip.textContent = 'v' + BUILD;
let swapping = false;
async function checkBuild() {
    if (swapping) return;
    try {
        const r = await fetch('./version.json?t=' + Date.now(), { cache: 'no-store' });
        if (!r.ok) return;
        const j = await r.json();
        if (String(j.version) === String(BUILD)) return;
        swapping = true;
        const bar = $('#updateBar');
        if (bar) bar.hidden = false;
        const u = new URL(location.href);
        u.searchParams.set('b', String(j.version));
        u.searchParams.set('t', String(Date.now()));
        location.replace(u.toString());
    } catch {}
}
$('#reloadNow').onclick = () => location.reload();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkBuild(); });
window.addEventListener('focus', checkBuild);
setInterval(() => { if (document.visibilityState === 'visible') checkBuild(); }, 45 * 1000);
checkBuild();
setTimeout(checkBuild, 6000);

paintSettings();
paintPersona();
paintStarters();
paintVoice();
finishKadoConnect();
paintSpeech();
setTimeout(() => { prepareSpeech(); }, 1200);
window.__jaw = { handleText, state, cycleText, paintPersona, shrinkImage, lookAtPhoto, speak, shareLast, rememberDone, startKadoConnect, finishKadoConnect, prepareSpeech, paintSpeech, startCall, stopCall, addMemories, paintMemories, setReminder, buildRowPreview, downloadSheetCsv };
