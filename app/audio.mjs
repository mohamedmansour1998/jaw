// صوت أو فيديو من التليفون → كلام. بنطلع الصوت بس في المتصفح ونبعته، والفيديو نفسه عمره ما بيطلع.
export async function extractWav(file) {
    const buf = await file.arrayBuffer();
    const AC = window.AudioContext || window.webkitAudioContext;
    const ac = new AC();
    let audio;
    try {
        audio = await ac.decodeAudioData(buf.slice(0));
    } catch (e) {
        try { ac.close(); } catch (e2) {}
        throw new Error('decode');
    }
    const seconds = audio.duration || 0;
    const rate = 16000;
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(seconds * rate)), rate);
    const src = off.createBufferSource();
    src.buffer = audio;
    src.connect(off.destination);
    src.start(0);
    const rendered = await off.startRendering();
    try { ac.close(); } catch (e) {}
    return { wav: encodeWav(rendered), seconds: seconds };
}

function encodeWav(buffer) {
    const data = buffer.getChannelData(0);
    const len = data.length;
    const view = new DataView(new ArrayBuffer(44 + len * 2));
    const str = function (off, s) { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
    str(0, 'RIFF');
    view.setUint32(4, 36 + len * 2, true);
    str(8, 'WAVE');
    str(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, 16000, true);
    view.setUint32(28, 32000, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    str(36, 'data');
    view.setUint32(40, len * 2, true);
    let o = 44;
    for (let i = 0; i < len; i++, o += 2) {
        const s = Math.max(-1, Math.min(1, data[i]));
        view.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return new Blob([view.buffer], { type: 'audio/wav' });
}

export async function transcribeWav(wav, baseUrl) {
    const url = (baseUrl || 'https://kolahm.mohamed18mansour1998.workers.dev/').replace(/\/+$/, '') + '/transcribe';
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 180000) : null;
    try {
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'content-type': 'audio/wav' },
            body: wav,
            signal: ctrl ? ctrl.signal : undefined
        });
        let j = null;
        try { j = await res.json(); } catch (e) {}
        if (!res.ok || !j || !j.text) {
            const d = (j && j.diag && j.diag[0]) || {};
            return { ok: false, why: (j && j.error) || d.s || d.e || ('http' + res.status) };
        }
        return { ok: true, text: j.text, model: j.model, ms: j.ms };
    } catch (e) {
        return { ok: false, why: e && e.name === 'AbortError' ? 'timeout' : 'net' };
    } finally {
        if (timer) clearTimeout(timer);
    }
}

export function fmtTime(sec) {
    const s = Math.max(0, Math.round(sec));
    const m = Math.floor(s / 60);
    return m ? (m + ':' + String(s % 60).padStart(2, '0')) : (s + ' ثانية');
}
