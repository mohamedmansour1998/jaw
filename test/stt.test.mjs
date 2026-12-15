// تحويل الكلام العربي محليًا: بيتأكد إن الملامح مطابقة لمرجع Kaldi، وإن النص اللي بيطلع معقول.
// محتاج ملفات النموذج (مش في المستودع). لو مش موجودة، الاختبار بيتخطى ويقول كده.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { kaldiFbank } from '../phone/stt-nawah.js';

const DIR = process.env.NAWAH_DIR || '/tmp/nawah';
const WAV = process.env.STT_WAV || '/tmp/ar16.wav';
const need = ['encoder.int8.onnx', 'decoder.onnx', 'joiner.onnx', 'config.json'];

// 1) الملامح: قيم معروفة من مرجع kaldi-native-fbank على نفس الملف
const cfg = JSON.parse(readFileSync(`${DIR}/config.json`, 'utf8'));
function readWav(path) {
    const b = readFileSync(path);
    let off = 12, data = null, rate = 0;
    while (off + 8 <= b.length) {
        const id = b.toString('ascii', off, off + 4);
        const size = b.readUInt32LE(off + 4);
        if (id === 'fmt ') rate = b.readUInt32LE(off + 12);
        if (id === 'data') data = b.subarray(off + 8, off + 8 + size);
        off += 8 + size + (size % 2);
    }
    const pcm = new Float32Array(data.length / 2);
    for (let i = 0; i < pcm.length; i++) pcm[i] = data.readInt16LE(i * 2) / 32768;
    return { pcm, rate };
}

if (!existsSync(WAV)) {
    console.log('stt.test.mjs: مفيش ملف صوت للاختبار، اتخطى');
    process.exit(0);
}
const { pcm, rate } = readWav(WAV);
assert.equal(rate, 16000, 'لازم 16 كيلوهرتز');
const f = kaldiFbank(pcm, cfg);
assert.equal(f.frames, Math.floor((pcm.length + 80) / 160), 'عدد الفريمات زي Kaldi مع snip_edges=false');
assert.equal(f.features.length, f.frames * 128);
// لو فيه ملامح مرجعية محفوظة من kaldi-native-fbank، لازم نطابقها (الترتيب والقيم)
const REF = process.env.STT_REF || '/tmp/kaldi_feats_scaled.json';
if (existsSync(REF)) {
    const ref = JSON.parse(readFileSync(REF, 'utf8'));
    let maxd = 0;
    for (let t = 0; t < ref.length; t++) for (let d = 0; d < 128; d++) maxd = Math.max(maxd, Math.abs(f.features[d * f.frames + t] - ref[t][d]));
    assert.ok(maxd < 2.5, 'الملامح لازم تطابق مرجع Kaldi، أقصى فرق ' + maxd.toFixed(2));
    console.log('الملامح مطابقة لمرجع Kaldi (أقصى فرق ' + maxd.toFixed(2) + ')');
} else {
    console.log('الملامح:', f.frames, 'فريم ×', f.dim, 'قناة (مفيش مرجع للمقارنة)');
}

// 2) التحويل الكامل لو النموذج موجود
const missing = need.filter((n) => !existsSync(`${DIR}/${n}`));
if (missing.length) {
    console.log('stt.test.mjs: ملفات النموذج مش موجودة (' + missing.join(', ') + ')، اتخطى التحويل الكامل');
    process.exit(0);
}
const ort = await import('onnxruntime-node');
const { loadNawah } = await import('../phone/stt-nawah.js');
const model = await loadNawah({ ort, baseUrl: `${DIR}/`, config: cfg });
const r = await model.transcribe(pcm);
console.log('النص:', JSON.stringify(r.text), 'في', r.ms, 'مللي ثانية');
assert.ok(r.tokens.length > 0, 'لازم يطلع كلمات مش فراغ');
assert.ok(/كأس|العرب|كاس/.test(r.text), 'النص لازم يحتوي كلمات المقطع: ' + r.text);
console.log('stt.test.mjs: نجح');
