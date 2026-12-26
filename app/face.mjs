// شاشة الوش: وش بيعيش (بيرمش وبيحرك بقه وهو بيتكلم)، وزرار كلام واحد، وزرار كاميرا واحد.
// مفيش حاجة مكتوبة لازم تتقرا. الصوت والسمع نفس مسار التطبيق.
import { callReplyStream, complete, VISION_PROMPT } from './llm.mjs?v=110';
import { loadNawah } from './stt-nawah.js?v=110';

const WORKER_BASE = 'https://kolahm.mohamed18mansour1998.workers.dev';
const $ = (s) => document.querySelector(s);
const store = {
    get(k, d) { try { const v = localStorage.getItem('jaw.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('jaw.' + k, JSON.stringify(v)); } catch {} }
};
// الكود بيتحط على كل طلب رايح للسيرفر، زي التطبيق بالظبط
const rawFetch = window.fetch.bind(window);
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

// ---------- الوش ----------
const cv = $('#face');
const ctx = cv.getContext('2d');
const face = { blinkAt: performance.now() + 2200, blink: 0, speak: 0, speakPhase: 0, listening: false, look: 0, level: 0 };
function hint(t) { const el = $('#hint'); if (el) el.textContent = t || ''; }

function drawFace(now) {
    const W = cv.width, H = cv.height, cx = W / 2, cy = H / 2 + 8;
    ctx.clearRect(0, 0, W, H);

    // هالة بتتنفس
    const breath = 1 + Math.sin(now / 1400) * 0.012;
    const R = W * 0.34 * breath;

    const g = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.4, R * 0.2, cx, cy, R * 1.15);
    g.addColorStop(0, '#2ee08a');
    g.addColorStop(0.55, '#14b37a');
    g.addColorStop(1, '#0a6f5b');
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.shadowColor = 'rgba(0,0,0,.35)';
    ctx.shadowBlur = 40;
    ctx.shadowOffsetY = 14;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // عينين
    if (now > face.blinkAt) { face.blink = 1; face.blinkAt = now + 2600 + Math.random() * 3600; }
    face.blink = Math.max(0, face.blink - 0.08);
    const open = 1 - face.blink;
    const eyeDX = R * 0.36, eyeY = cy - R * 0.18, eyeR = R * 0.12;
    const lookX = Math.sin(now / 2600) * R * 0.04 + face.look;
    for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(cx + s * eyeDX + lookX, eyeY, eyeR, eyeR * (0.18 + 0.82 * open), 0, 0, Math.PI * 2);
        ctx.fillStyle = '#04352f';
        ctx.fill();
        if (open > 0.5) {
            ctx.beginPath();
            ctx.arc(cx + s * eyeDX + lookX - eyeR * 0.3, eyeY - eyeR * 0.35, eyeR * 0.26, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(255,255,255,.85)';
            ctx.fill();
        }
    }

    // بوز: بيوسع ويضيق مع الكلام، وبيتنفس مع صوت صاحبه وهو بيتكلم
    face.speakPhase += face.speak > 0.02 ? 0.34 : 0.05;
    const wave = Math.sin(face.speakPhase) * 0.5 + 0.5;
    const listenAmp = face.listening ? face.level : 0;
    const mouthOpen = Math.max(face.speak * (0.35 + 0.65 * wave), listenAmp * 0.6);
    const mw = R * (0.30 + 0.05 * mouthOpen);
    const mh = R * (0.035 + 0.17 * mouthOpen);
    const my = cy + R * 0.36;
    ctx.beginPath();
    ctx.ellipse(cx, my, mw / 2, mh, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#04352f';
    ctx.fill();
    if (mouthOpen > 0.5) {
        ctx.beginPath();
        ctx.ellipse(cx, my + mh * 0.4, mw * 0.22, mh * 0.32, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(200,80,106,.85)';
        ctx.fill();
    }
    const browLift = R * (0.02 + 0.05 * mouthOpen);
    ctx.strokeStyle = 'rgba(4,53,47,.75)';
    ctx.lineWidth = R * 0.028;
    ctx.lineCap = 'round';
    for (const s2 of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx + s2 * eyeDX - eyeR * 0.9, eyeY - eyeR * 1.9 - browLift);
        ctx.quadraticCurveTo(cx + s2 * eyeDX, eyeY - eyeR * 2.35 - browLift, cx + s2 * eyeDX + eyeR * 0.9, eyeY - eyeR * 1.9 - browLift);
        ctx.stroke();
    }

    // خدود
    ctx.globalAlpha = 0.18 + 0.12 * mouthOpen;
    for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(cx + s * R * 0.55, cy + R * 0.12, R * 0.16, R * 0.1, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#ff8a8a';
        ctx.fill();
    }
    ctx.globalAlpha = 1;

    // حلقة الاستماع
    if (face.listening) {
        const p = (now % 1600) / 1600;
        const lv = Math.max(0, Math.min(1, face.level));
        ctx.beginPath();
        ctx.arc(cx, cy, R * (1.08 + p * 0.10 + lv * 0.10), 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(37,211,102,' + (0.30 + 0.45 * lv).toFixed(3) + ')';
        ctx.lineWidth = 8 + 8 * lv;
        ctx.stroke();
    }
}
function loop(now) { drawFace(now); requestAnimationFrame(loop); }
requestAnimationFrame(loop);

// ---------- الصوت ----------
const state = { voice: store.get('voice', true), voiceName: store.get('voiceName', ''), stt: null, busy: false };
let arVoice = null;
function pickVoice() {
    if (typeof speechSynthesis === 'undefined') return null;
    const voices = speechSynthesis.getVoices() || [];
    if (state.voiceName) { const c = voices.find((v) => v.name === state.voiceName); if (c) { arVoice = c; return c; } }
    const ar = voices.filter((v) => /^ar/i.test(v.lang || ''));
    const eg = ar.filter((v) => /ar[-_]EG/i.test(v.lang || ''));
    arVoice = eg[0] || ar[0] || null;
    return arVoice;
}
if (typeof speechSynthesis !== 'undefined') { pickVoice(); speechSynthesis.onvoiceschanged = () => pickVoice(); }

const cloudVoice = { queue: Promise.resolve(), audio: null, dead: false };
function stopCloudVoice() { if (cloudVoice.audio) { try { cloudVoice.audio.pause(); } catch (e) {} cloudVoice.audio = null; } }
function sayCloud(text) {
    const run = cloudVoice.queue.then(function () {
        return new Promise(function (resolve) {
            if (cloudVoice.dead) { resolve(false); return; }
            fetch(WORKER_BASE + '/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: String(text).slice(0, 700) }) })
                .then(function (r) { if (!r.ok) { cloudVoice.dead = true; resolve(false); return null; } return r.blob(); })
                .then(function (b) {
                    if (!b || !b.size) { resolve(false); return; }
                    const a = new Audio(URL.createObjectURL(b));
                    cloudVoice.audio = a;
                    face.speak = 1;
                    const fin = function () { cloudVoice.audio = null; face.speak = 0; resolve(true); };
                    a.onended = fin; a.onerror = fin;
                    a.play().catch(function () { fin(); });
                }).catch(function () { resolve(false); });
        });
    });
    cloudVoice.queue = run.then(function () {}, function () {});
    return run;
}
function speak(text, { append = false, onend = null } = {}) {
    const clean = String(text || '').replace(/https?:\/\/\S+/g, '').replace(/[*_`#]/g, '').replace(/\s+/g, ' ').trim().slice(0, 400);
    if (!clean) { if (onend) onend(); return; }
    if (!append) stopCloudVoice();
    sayCloud(clean).then(function (ok) {
        if (ok) { if (onend) onend(); return; }
        deviceSpeak(clean, { append: append, onend: onend });
    });
}
function deviceSpeak(clean, { append = false, onend = null } = {}) {
    const anyVoices = (typeof speechSynthesis !== 'undefined' && (speechSynthesis.getVoices() || []).length > 0);
    if (typeof speechSynthesis === 'undefined' || !state.voice || !anyVoices) { face.speak = 0.7; setTimeout(() => { face.speak = 0; if (onend) onend(); }, 900 + clean.length * 45); return; }
    try {
        if (!append) speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(clean);
        const v = arVoice || pickVoice();
        if (v) u.voice = v;
        u.lang = v ? v.lang : 'ar-EG';
        u.rate = 0.98;
        u.pitch = 1;
        u.onstart = () => { face.speak = 1; };
        u.onboundary = () => { face.speak = 1; };
        u.onend = () => { face.speak = 0; if (onend) onend(); };
        u.onerror = () => { face.speak = 0; if (onend) onend(); };
        speechSynthesis.speak(u);
    } catch (e) { face.speak = 0; if (onend) onend(); }
}

// ---------- السمع ----------
const rec = { stream: null, ctx: null, node: null, buf: [], quiet: 0, on: false };
async function ensureStt() {
    if (state.stt) return state.stt;
    hint('بجهّز السمع…');
    const ort = await import('https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.2/dist/ort.min.mjs');
    ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.2/dist/';
    ort.env.wasm.numThreads = 1;
    const base = 'https://huggingface.co/oddadmix/Nawah-ASR-60M-Max-Arabic-ONNX/resolve/main/';
    state.stt = await loadNawah({ ort, baseUrl: base, onProgress: () => {} });
    return state.stt;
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

function rmsOf(b) { let s = 0; for (let i = 0; i < b.length; i++) s += b[i] * b[i]; return Math.sqrt(s / b.length); }
function onAudio(ev) {
    if (!rec.on) return;
    const block = ev.inputBuffer.getChannelData(0);
    const rms = rmsOf(block);
    face.level = face.level * 0.65 + Math.min(1, rms * 9) * 0.35;
    if (rms > 0.03 && face.speak > 0.1) {
        try { speechSynthesis.cancel(); } catch (e) {}
    stopCloudVoice();
        stopCloudVoice();
        face.speak = 0;
        hint('بسمعك…');
    }
    if (rms > 0.02) {
        rec.quiet = 0;
        rec.buf.push(new Float32Array(block));
    } else if (rec.buf.length) {
        rec.quiet += 85;
        rec.buf.push(new Float32Array(block));
        if (rec.quiet > 450 && !state.busy) {
            const pcm = joinResample(rec.buf, rec.ctx.sampleRate);
            rec.buf = [];
            rec.quiet = 0;
            if (pcm.length > 8000) turn(pcm);
        }
    }
    if (rec.buf.length > 900) rec.buf.shift();
}
function joinResample(blocks, rate) {
    let n = 0;
    for (const b of blocks) n += b.length;
    const all = new Float32Array(n);
    let off = 0;
    for (const b of blocks) { all.set(b, off); off += b.length; }
    if (rate === 16000) return all;
    const ratio = rate / 16000;
    const out = new Float32Array(Math.floor(all.length / ratio));
    for (let i = 0; i < out.length; i++) {
        const pos = i * ratio;
        const i0 = Math.floor(pos);
        const frac = pos - i0;
        out[i] = (all[i0] || 0) * (1 - frac) + (all[i0 + 1] || 0) * frac;
    }
    return out;
}
async function startListen() {
    try {
        await ensureStt();
        rec.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        rec.ctx = new (window.AudioContext || window.webkitAudioContext)();
        const src = rec.ctx.createMediaStreamSource(rec.stream);
        rec.node = rec.ctx.createScriptProcessor(4096, 1, 1);
        rec.node.onaudioprocess = onAudio;
        src.connect(rec.node);
        rec.node.connect(rec.ctx.destination);
        rec.on = true;
        face.listening = true;
        $('#talk').classList.add('on');
        $('#rec').classList.add('on');
        hint('اتكلم…');
    } catch (e) {
        hint('الميكروفون مش راضي يفتح');
    }
}
function stopListen() {
    rec.on = false;
    face.listening = false;
    face.level = 0;
    $('#talk').classList.remove('on');
    $('#rec').classList.remove('on');
    try { if (rec.node) rec.node.disconnect(); } catch (e) {}
    try { if (rec.ctx) rec.ctx.close(); } catch (e) {}
    try { if (rec.stream) rec.stream.getTracks().forEach((t) => t.stop()); } catch (e) {}
    rec.node = rec.ctx = rec.stream = null;
    rec.buf = [];
    try { speechSynthesis.cancel(); } catch (e) {}
    face.speak = 0;
    hint('');
}

// ---------- الكاميرا: صورة واحدة بس، وقت ما يسأل ----------
let camStream = null;
let frame = null;
async function startCam() {
    if (camStream) return camStream;
    camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1024 } }, audio: false });
    const v = document.createElement('video');
    v.srcObject = camStream;
    v.muted = true;
    v.playsInline = true;
    await v.play();
    startCam.video = v;
    return camStream;
}
function grabFrame() {
    const v = startCam.video;
    if (!v || !v.videoWidth) return null;
    const c = document.createElement('canvas');
    const w = 768;
    const h = Math.round((v.videoHeight / v.videoWidth) * w);
    c.width = w;
    c.height = h;
    c.getContext('2d').drawImage(v, 0, 0, w, h);
    const dataUrl = c.toDataURL('image/jpeg', 0.82);
    const img = $('#cam');
    img.src = dataUrl;
    img.style.display = 'block';
    frame = { mime: 'image/jpeg', data: dataUrl.split(',')[1], preview: dataUrl };
    hint('شفت الصورة، اسألني عنها');
    return frame;
}

// ---------- الرد ----------
async function turn(pcm) {
    state.busy = true;
    hint('بفهم…');
    try {
        let said = await transcribeServer(pcm);
        if (!said && state.stt) {
            try { const r = await state.stt.transcribe(pcm); said = String((r && r.text) || '').trim(); } catch (e) {}
        }
        if (!said) { state.busy = false; hint('مسمعتش حاجة، جرّب تاني'); return; }
        hint('برد…');
        if (frame) {
            const shot = frame;
            frame = null;
            try {
                const vis = await complete({
                    system: VISION_PROMPT,
                    messages: [{ role: 'user', content: said + '\n(بص على الصورة ورد على السؤال)' }],
                    images: [{ mime: shot.mime, data: shot.data }],
                    timeoutMs: 20000
                });
                const t = String((vis && vis.text) || '').trim();
                if (t) { speak(t); state.busy = false; hint(''); return; }
            } catch (e) {}
        }
        let open = 0;
        let first = false;
        const say = (s) => {
            if (!s) return;
            open++;
            const appending = first;
            first = true;
            speak(s, { append: appending, onend: () => { open--; if (open <= 0) hint(''); } });
        };
        const full = await callReplyStream({ text: said, memories: store.get('memories', []), onSentence: say }).catch(() => '');
        if (!full) { const t = 'مش قادر أوصل دلوقتي، جرّب تاني.'; speak(t); hint(''); }
    } catch (e) {
        hint('حصلت مشكلة، جرّب تاني');
    }
    state.busy = false;
}

$('#talk').onclick = async () => {
    if (rec.on) { stopListen(); return; }
    await startListen();
};
$('#snap').onclick = async () => {
    try { await startCam(); grabFrame(); } catch (e) { hint('الكاميرا مش راضية تفتح'); }
};
$('#back').onclick = () => { location.href = './index.html'; };

// للاختبار: تشغيل الوش من غير ميكروفون
window.__faceTest = (t) => speak(t || 'أهلاً، أنا كلهم. كده صوتي واضح؟');
window.__faceCam = async () => { try { await startCam(); const f = grabFrame(); return f ? 'ok' : 'noframe'; } catch (e) { return 'err: ' + String(e && e.name || e); } };
window.__faceState = () => ({ speak: face.speak, listening: face.listening, voice: arVoice ? arVoice.name + ' / ' + arVoice.lang : 'none', voices: (speechSynthesis.getVoices() || []).filter((v) => /^ar/i.test(v.lang)).map((v) => v.name + ' / ' + v.lang) });
hint('');
