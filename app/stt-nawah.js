// تحويل الكلام لنص على الجهاز نفسه: نموذج Nawah-ASR-60M العربي، ONNX، من غير أي سيرفر.
// الصوت مبيخرجش من الجهاز خالص. الملف ده شغال في المتصفح وفي Node (بياخد ort من بره).

const MEL = (f) => 1127.0 * Math.log(1.0 + f / 700.0);

function melBanks(numBins, sampleRate, fftSize, lowFreq, highFreq) {
    const nyquist = sampleRate / 2;
    const high = highFreq > 0 && highFreq <= nyquist ? highFreq : nyquist;
    const numFftBins = fftSize / 2;
    const binWidth = sampleRate / fftSize;
    const melLow = MEL(lowFreq);
    const melDelta = (MEL(high) - melLow) / (numBins + 1);
    const banks = [];
    for (let b = 0; b < numBins; b++) {
        const left = melLow + b * melDelta;
        const center = left + melDelta;
        const right = center + melDelta;
        const w = new Float32Array(numFftBins + 1);
        for (let i = 0; i <= numFftBins; i++) {
            const mel = MEL(i * binWidth);
            if (mel > left && mel < right) w[i] = mel <= center ? (mel - left) / (center - left) : (right - mel) / (right - center);
        }
        banks.push(w);
    }
    return banks;
}

function povey(n, size) {
    return Math.pow(0.5 - 0.5 * Math.cos((2 * Math.PI * n) / (size - 1)), 0.85);
}

// FFT على قوة 2 (512 لحجم 25ms)
function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
        let bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) {
            [re[i], re[j]] = [re[j], re[i]];
            [im[i], im[j]] = [im[j], im[i]];
        }
    }
    for (let len = 2; len <= n; len <<= 1) {
        const ang = (-2 * Math.PI) / len;
        const wr = Math.cos(ang);
        const wi = Math.sin(ang);
        for (let i = 0; i < n; i += len) {
            let cr = 1;
            let ci = 0;
            for (let k = 0; k < len / 2; k++) {
                const ur = re[i + k];
                const ui = im[i + k];
                const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
                const vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
                re[i + k] = ur + vr;
                im[i + k] = ui + vi;
                re[i + k + len / 2] = ur - vr;
                im[i + k + len / 2] = ui - vi;
                const ncr = cr * wr - ci * wi;
                ci = cr * wi + ci * wr;
                cr = ncr;
            }
        }
    }
}

// ملامح Kaldi fbank زي ما النموذج متدرب عليها بالظبط (الوصف في config.json)
export function kaldiFbank(pcm, cfg = {}) {
    const sr = cfg.sample_rate || 16000;
    const numBins = cfg.features.num_mel_bins;
    const frameLen = Math.round(((cfg.features.frame_length_ms || 25) * sr) / 1000);
    const frameShift = Math.round(((cfg.features.frame_shift_ms || 10) * sr) / 1000);
    const preemph = cfg.features.preemphasis ?? 0.97;
    const dcOffset = cfg.features.remove_dc_offset !== false;
    const scale = cfg.features.input_scale || 32768;
    // Kaldi بيحط أرضية الطاقة على epsilon بتاع float (1.19e-7)، مش على energy_floor.
    const floor = 1.1920929e-7;
    const snip = cfg.features.snip_edges !== false;
    let fftSize = 1;
    while (fftSize < frameLen) fftSize <<= 1;
    const banks = melBanks(numBins, sr, fftSize, 20, 0);
    const win = new Float32Array(frameLen).map((_, n) => povey(n, frameLen));

    const n = pcm.length;
    const numFrames = snip ? Math.floor((n - frameLen) / frameShift) + 1 : Math.floor((n + Math.floor(frameShift / 2)) / frameShift);
    const half = Math.floor(frameLen / 2);
    const feats = new Float32Array(numFrames * numBins);
    const frame = new Float32Array(frameLen);
    const re = new Float64Array(fftSize);
    const im = new Float64Array(fftSize);
    const power = new Float64Array(fftSize / 2 + 1);

    for (let f = 0; f < numFrames; f++) {
        const start = snip ? f * frameShift : f * frameShift + Math.floor(frameShift / 2) - half;
        for (let i = 0; i < frameLen; i++) {
            let idx = start + i;
            if (idx < 0) idx = -idx;
            if (idx >= n) idx = 2 * n - 2 - idx;
            if (idx < 0) idx = 0;
            if (idx >= n) idx = n - 1;
            frame[i] = pcm[idx] * scale;
        }
        if (dcOffset) {
            let mean = 0;
            for (let i = 0; i < frameLen; i++) mean += frame[i];
            mean /= frameLen;
            for (let i = 0; i < frameLen; i++) frame[i] -= mean;
        }
        for (let i = frameLen - 1; i > 0; i--) frame[i] -= preemph * frame[i - 1];
        frame[0] -= preemph * frame[0];
        for (let i = 0; i < frameLen; i++) frame[i] *= win[i];
        re.fill(0);
        im.fill(0);
        for (let i = 0; i < frameLen; i++) re[i] = frame[i];
        fft(re, im);
        for (let i = 0; i <= fftSize / 2; i++) power[i] = re[i] * re[i] + im[i] * im[i];
        for (let b = 0; b < numBins; b++) {
            const w = banks[b];
            let e = 0;
            for (let i = 0; i <= fftSize / 2; i++) if (w[i]) e += w[i] * power[i];
            feats[b * numFrames + f] = Math.log(Math.max(e, floor));
        }
    }
    // الترتيب [dim][frames] زي ما الـencoder بيستنى (مش [frames][dim]).
    return { features: feats, frames: numFrames, dim: numBins };
}

function detokenize(ids, idToToken) {
    let s = '';
    for (const id of ids) {
        const t = idToToken[id];
        if (t === undefined || t === '<blk>' || t === '<unk>') continue;
        s += t;
    }
    return s.replace(/▁/g, ' ').replace(/\s+/g, ' ').trim();
}

// بيحمّل النموذج مرة واحدة ويفضل في الذاكرة. baseUrl = مكان ملفات onnx.
// تحميل ملف النموذج مرة واحدة، مخزّن على الجهاز، ولو اتقطع بيكمّل من مكانه
const CACHE_NAME = 'kolahm-nawah-v1';
const DB_NAME = 'kolahm-nawah-parts';

function idb() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore('parts');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}
async function partGet(key) {
    try {
        const db = await idb();
        return await new Promise((resolve) => {
            const tx = db.transaction('parts', 'readonly').objectStore('parts').get(key);
            tx.onsuccess = () => resolve(tx.result || null);
            tx.onerror = () => resolve(null);
        });
    } catch { return null; }
}
async function partPut(key, bytes) {
    try {
        const db = await idb();
        await new Promise((resolve) => {
            const tx = db.transaction('parts', 'readwrite');
            tx.objectStore('parts').put(bytes, key);
            tx.oncomplete = resolve;
            tx.onerror = resolve;
        });
    } catch {}
}
async function partClear(key) {
    try {
        const db = await idb();
        await new Promise((resolve) => {
            const tx = db.transaction('parts', 'readwrite');
            tx.objectStore('parts').delete(key);
            tx.oncomplete = resolve;
            tx.onerror = resolve;
        });
    } catch {}
}

// مقاس الملفات قبل التنزيل، عشان نقول للمستخدم هو بينزّل كام
export async function modelSize(baseUrl) {
    const files = ['encoder.int8.onnx', 'decoder.onnx', 'joiner.onnx'];
    let total = 0;
    for (const f of files) {
        try {
            const r = await fetch(baseUrl + f, { method: 'HEAD' });
            let n = Number(r.headers.get('content-length') || 0);
            if (!n) {
                const rr = await fetch(baseUrl + f, { headers: { Range: 'bytes=0-0' } });
                const cr = rr.headers.get('content-range') || '';
                n = Number(cr.split('/')[1] || 0);
                try { if (rr.body) await rr.body.cancel(); } catch {}
            }
            total += n;
        } catch {}
    }
    return total;
}

export async function isModelCached(baseUrl) {
    if (typeof caches === 'undefined') return false;
    try {
        const cache = await caches.open(CACHE_NAME);
        const files = ['encoder.int8.onnx', 'decoder.onnx', 'joiner.onnx'];
        for (const f of files) if (!(await cache.match(baseUrl + f))) return false;
        return true;
    } catch { return false; }
}

async function fetchWithProgress(url, onProgress, label) {
    if (typeof caches !== 'undefined') {
        try {
            const cache = await caches.open(CACHE_NAME);
            const hit = await cache.match(url);
            if (hit) {
                const buf = new Uint8Array(await hit.arrayBuffer());
                if (onProgress) onProgress({ label, got: buf.length, total: buf.length, cached: true });
                return buf;
            }
        } catch {}
    }
    let have = (await partGet(url)) || null;
    let start = have ? have.length : 0;
    let total = 0;
    const chunks = [];
    let got = start;
    let attempt = 0;
    while (attempt < 4) {
        attempt++;
        try {
            const headers = start > 0 ? { Range: 'bytes=' + start + '-' } : {};
            const res = await fetch(url, { headers });
            if (!res.ok && res.status !== 206) throw new Error('النموذج مش راضي ينزّل (' + res.status + ')');
            const len = Number(res.headers.get('content-length') || 0);
            const range = res.headers.get('content-range');
            total = range ? Number(range.split('/')[1] || 0) : (start + len);
            if (res.status !== 206) { start = 0; got = 0; chunks.length = 0; if (have) { await partClear(url); have = null; } }
            if (!res.body || typeof res.body.getReader !== 'function') {
                const buf = new Uint8Array(await res.arrayBuffer());
                got = start + buf.length;
                chunks.push(buf);
                if (onProgress) onProgress({ label, got, total: total || got });
            } else {
                const reader = res.body.getReader();
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    chunks.push(value);
                    got += value.length;
                    if (onProgress) onProgress({ label, got, total: total || got });
                }
            }
            const out = new Uint8Array(got);
            let off = 0;
            if (have && start > 0) { out.set(have, 0); off = have.length; }
            for (const c of chunks) { out.set(c, off); off += c.length; }
            if (total && out.length < total) throw new Error('نزل جزء بس (' + out.length + '/' + total + ')');
            if (typeof caches !== 'undefined') {
                try {
                    const cache = await caches.open(CACHE_NAME);
                    await cache.put(url, new Response(out.slice(), { headers: { 'content-type': 'application/octet-stream' } }));
                    await partClear(url);
                } catch {}
            }
            return out;
        } catch (e) {
            const partial = new Uint8Array(got);
            let off = 0;
            if (have && start > 0) { partial.set(have, 0); off = have.length; }
            for (const c of chunks) { partial.set(c, off); off += c.length; }
            if (off > 0) { await partPut(url, partial.slice(0, off)); have = partial.slice(0, off); start = off; }
            if (attempt >= 4) throw e;
            await new Promise((r) => setTimeout(r, 1200 * attempt));
        }
    }
    throw new Error('النموذج مش راضي ينزّل');
}

export async function loadNawah({ ort, baseUrl = './models/nawah/', config, onProgress } = {}) {
    const cfg = config || (await (await fetch(baseUrl + 'config.json')).json());
    const t0 = Date.now();
    const totals = { got: 0, total: 0 };
    const files = [
        ['encoder', 'encoder.int8.onnx'],
        ['decoder', 'decoder.onnx'],
        ['joiner', 'joiner.onnx']
    ];
    const bytes = {};
    await Promise.all(files.map(async ([label, file]) => {
        bytes[label] = await fetchWithProgress(baseUrl + file, (e) => {
            totals.total = Math.max(totals.total, 0);
            if (onProgress) onProgress({ ...e, got: e.got, total: e.total });
        }, label);
    }));
    const [encoder, decoder, joiner] = await Promise.all([
        ort.InferenceSession.create(bytes.encoder),
        ort.InferenceSession.create(bytes.decoder),
        ort.InferenceSession.create(bytes.joiner)
    ]);
    const loadMs = Date.now() - t0;
    const blank = cfg.blank_id ?? 0;
    const vocab = cfg.vocab_size ?? 1024;
    const predDim = cfg.pred_hidden ?? 320;
    const layers = cfg.pred_layers ?? 2;
    const maxSym = cfg.max_symbols_per_frame ?? 10;
    const durations = cfg.durations || [0, 1, 2, 3, 4];
    const idToToken = cfg.id_to_token || [];

    async function transcribe(pcm, { maxTokens = 512 } = {}) {
        const started = Date.now();
        const { features, frames, dim } = kaldiFbank(pcm, cfg);
        if (frames < 4) return { text: '', tokens: [], ms: 0, frames, note: 'الصوت قصير جدًا' };
        const enc = await encoder.run({ features: new ort.Tensor('float32', features, [1, dim, frames]) });
        const encOut = enc[encoder.outputNames[0]];
        const T = encOut.dims[1];
        const D = encOut.dims[2];
        const hidden = encOut.data;
        const zero = () => new ort.Tensor('float32', new Float32Array(layers * predDim), [layers, 1, predDim]);
        let h = zero();
        let c = zero();
        let lastToken = blank;
        let pred = await decoder.run({ token: new ort.Tensor('int64', BigInt64Array.from([BigInt(blank)]), [1, 1]), h, c });
        let predVec = pred[decoder.outputNames[0]];
        h = pred[decoder.outputNames[1]];
        c = pred[decoder.outputNames[2]];
        const tokens = [];
        let t = 0;
        let symbolsHere = 0;
        while (t < T && tokens.length < maxTokens) {
            const encVec = new ort.Tensor('float32', hidden.slice(t * D, (t + 1) * D), [1, D]);
            const j = await joiner.run({ enc: encVec, pred: predVec });
            const logits = j[joiner.outputNames[0]].data;
            let bestTok = 0;
            let bestTokScore = -Infinity;
            for (let i = 0; i < vocab; i++) if (logits[i] > bestTokScore) { bestTokScore = logits[i]; bestTok = i; }
            let bestDur = 0;
            let bestDurScore = -Infinity;
            for (let i = 0; i < durations.length; i++) {
                const v = logits[vocab + i];
                if (v > bestDurScore) { bestDurScore = v; bestDur = i; }
            }
            const step = durations[bestDur];
            if (bestTok === blank) {
                t += Math.max(step, 1);
                symbolsHere = 0;
                continue;
            }
            tokens.push(bestTok);
            lastToken = bestTok;
            const d = await decoder.run({ token: new ort.Tensor('int64', BigInt64Array.from([BigInt(bestTok)]), [1, 1]), h, c });
            predVec = d[decoder.outputNames[0]];
            h = d[decoder.outputNames[1]];
            c = d[decoder.outputNames[2]];
            if (step > 0) { t += step; symbolsHere = 0; }
            else {
                symbolsHere += 1;
                if (symbolsHere >= maxSym) { t += 1; symbolsHere = 0; }
            }
        }
        return { text: detokenize(tokens, idToToken), tokens, frames, encoded: T, ms: Date.now() - started, loadMs };
    }

    return { transcribe, cfg, loadMs };
}
