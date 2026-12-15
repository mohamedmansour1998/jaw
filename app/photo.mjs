// تعديل صورة على التليفون: قص، لف، ضوء وألوان، حدة، كلام عربي، شيل خلفية، وحفظ JPEG.
// كله في المتصفح: مفيش رفع ولا مفتاح ولا فلوس.
const $ = (s) => document.querySelector(s);
const view = $('#view');
const vctx = view.getContext('2d');
const stage = $('#stage');

const state = {
    orig: null,
    src: null,
    crop: null,
    adj: { b: 100, c: 100, s: 100, sh: 0 },
    txt: { v: '', size: 8, color: '#ffffff', x: 0.5, y: 0.86 },
    cropMode: false,
    pending: null,
    drag: null
};

const COLORS = ['#ffffff', '#000000', '#ffd400', '#e53935', '#128c7e', '#1e88e5'];
const AR_FONT = '"Noto Naskh Arabic","Segoe UI",Roboto,Tahoma,sans-serif';

function status(t) { $('#status').textContent = t || ''; }

function cloneCanvas(c) {
    const n = document.createElement('canvas');
    n.width = c.width;
    n.height = c.height;
    n.getContext('2d').drawImage(c, 0, 0);
    return n;
}

function showCanvas(on) {
    view.hidden = !on;
    $('#empty').hidden = on;
}

async function loadFile(file) {
    if (!file) return;
    status('بفتح الصورة…');
    try {
        const bmp = await createImageBitmap(file);
        const c = document.createElement('canvas');
        c.width = bmp.width;
        c.height = bmp.height;
        c.getContext('2d').drawImage(bmp, 0, 0);
        state.orig = c;
        state.src = cloneCanvas(c);
        state.crop = null;
        state.pending = null;
        state.cropMode = false;
        $('#cropBtn').textContent = 'قص';
        state.adj = { b: 100, c: 100, s: 100, sh: 0 };
        state.txt = { v: '', size: 8, color: '#ffffff', x: 0.5, y: 0.86 };
        syncInputs();
        showCanvas(true);
        render();
        status('الصورة ' + c.width + '×' + c.height + '. قصّها وظبّطها واكتب عليها.');
    } catch (e) {
        status('الصورة دي مش بتتفتح. جرّب صورة تانية.');
    }
}

function syncInputs() {
    $('#bright').value = state.adj.b; $('#bVal').textContent = state.adj.b;
    $('#contrast').value = state.adj.c; $('#cVal').textContent = state.adj.c;
    $('#satur').value = state.adj.s; $('#sVal').textContent = state.adj.s;
    $('#sharp').value = state.adj.sh; $('#shVal').textContent = state.adj.sh;
    $('#tsize').value = state.txt.size; $('#tVal').textContent = state.txt.size;
    $('#txt').value = state.txt.v;
}

function region() {
    if (state.crop) return state.crop;
    return { x: 0, y: 0, w: state.src.width, h: state.src.height };
}

function fitView() {
    const r = region();
    const maxW = Math.max(120, stage.clientWidth - 4);
    const maxH = Math.max(160, Math.min(Math.round(window.innerHeight * 0.5), 560));
    const scale = Math.min(maxW / r.w, maxH / r.h, 1);
    view.width = Math.max(1, Math.round(r.w * scale));
    view.height = Math.max(1, Math.round(r.h * scale));
}

function filterStr() {
    return 'brightness(' + state.adj.b + '%) contrast(' + state.adj.c + '%) saturate(' + state.adj.s + '%)';
}

// حدة: unsharp خفيف على البكسلات
function sharpenInPlace(canvas, amount) {
    const amt = Math.max(0, Math.min(100, Number(amount) || 0)) / 100;
    if (!amt) return;
    const w = canvas.width, h = canvas.height;
    if (w < 3 || h < 3) return;
    const ctx = canvas.getContext('2d');
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const out = new Uint8ClampedArray(d);
    const k = amt * 0.7;
    for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
            const p = (y * w + x) * 4;
            for (let ch = 0; ch < 3; ch++) {
                const c0 = d[p + ch];
                const lap = d[p - 4 + ch] + d[p + 4 + ch] + d[p - w * 4 + ch] + d[p + w * 4 + ch] - 4 * c0;
                out[p + ch] = c0 + k * lap * 0.5;
            }
        }
    }
    ctx.putImageData(new ImageData(out, w, h), 0, 0);
}

function textMetrics(ctx, w, h) {
    const fs = Math.max(10, Math.round((state.txt.size / 100) * h));
    ctx.font = '700 ' + fs + 'px ' + AR_FONT;
    const tw = ctx.measureText(state.txt.v).width;
    // الكلام بيتقفل جوه الصورة: نص عرض الصورة على الأقل، ومسافة صغيرة من كل ناحية
    const maxX = Math.max(fs / 2, w - tw / 2 - fs * 0.2);
    const minX = Math.min(w / 2, tw / 2 + fs * 0.2);
    let x = state.txt.x * w;
    x = Math.min(Math.max(x, minX), Math.max(minX, maxX));
    let y = state.txt.y * h;
    y = Math.min(Math.max(y, fs * 1.05), h - fs * 0.3);
    return { fs: fs, tw: tw, x: x, y: y };
}

function drawText(ctx, w, h) {
    if (!state.txt.v) return;
    const m = textMetrics(ctx, w, h);
    ctx.save();
    ctx.font = '700 ' + m.fs + 'px ' + AR_FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.lineWidth = Math.max(2, m.fs * 0.09);
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.strokeText(state.txt.v, m.x, m.y);
    ctx.fillStyle = state.txt.color;
    ctx.fillText(state.txt.v, m.x, m.y);
    ctx.restore();
}

function render() {
    if (!state.src) return;
    fitView();
    const r = region();
    vctx.save();
    vctx.clearRect(0, 0, view.width, view.height);
    vctx.filter = filterStr();
    vctx.drawImage(state.src, r.x, r.y, r.w, r.h, 0, 0, view.width, view.height);
    vctx.filter = 'none';
    vctx.restore();
    if (state.adj.sh > 0) sharpenInPlace(view, state.adj.sh);
    drawText(vctx, view.width, view.height);
    if (state.cropMode) {
        const p = state.pending;
        vctx.save();
        vctx.fillStyle = 'rgba(0,0,0,0.45)';
        if (p) {
            vctx.fillRect(0, 0, view.width, p.y);
            vctx.fillRect(0, p.y + p.h, view.width, view.height - p.y - p.h);
            vctx.fillRect(0, p.y, p.x, p.h);
            vctx.fillRect(p.x + p.w, p.y, view.width - p.x - p.w, p.h);
            vctx.strokeStyle = '#fff';
            vctx.lineWidth = 2;
            vctx.setLineDash([8, 6]);
            vctx.strokeRect(p.x + 1, p.y + 1, p.w - 2, p.h - 2);
        } else {
            vctx.fillStyle = 'rgba(0,0,0,0.15)';
            vctx.fillRect(0, 0, view.width, view.height);
            vctx.fillStyle = '#fff';
            vctx.font = '600 16px ' + AR_FONT;
            vctx.textAlign = 'center';
            vctx.fillText('اسحب على الصورة تحدد الجزء اللي عايزه', view.width / 2, 28);
        }
        vctx.restore();
    }
}

function outCanvas() {
    const r = region();
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(r.w));
    c.height = Math.max(1, Math.round(r.h));
    const x = c.getContext('2d');
    x.filter = filterStr();
    x.drawImage(state.src, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
    x.filter = 'none';
    if (state.adj.sh > 0) sharpenInPlace(c, state.adj.sh);
    drawText(x, c.width, c.height);
    return c;
}

function toBlob(canvas) {
    return new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.92));
}

async function saveJpeg() {
    if (!state.src) { status('اختار صورة الأول.'); return; }
    status('بجهّز الصورة…');
    const c = outCanvas();
    const blob = await toBlob(c);
    if (!blob) { status('الحفظ مش راضي يشتغل على المتصفح ده.'); return; }
    const name = 'kolahm-photo-' + Date.now() + '.jpg';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 20000);
    status('اتحفظت ' + c.width + '×' + c.height + ' — ' + Math.round(blob.size / 1024) + ' كيلو. تلاقيها في صور التليفون أو التنزيلات.');
    if (navigator.canShare && navigator.canShare({ files: [new File([blob], name, { type: 'image/jpeg' })] })) {
        $('#shareBtn').hidden = false;
        $('#shareBtn').onclick = async function () {
            try { await navigator.share({ files: [new File([blob], name, { type: 'image/jpeg' })] }); } catch (e) {}
        };
    }
}

// ---------- القص ----------
function viewPoint(ev) {
    const rect = view.getBoundingClientRect();
    const x = (ev.clientX - rect.left) * (view.width / rect.width);
    const y = (ev.clientY - rect.top) * (view.height / rect.height);
    return { x: Math.max(0, Math.min(view.width, x)), y: Math.max(0, Math.min(view.height, y)) };
}

view.addEventListener('pointerdown', function (ev) {
    if (!state.src) return;
    view.setPointerCapture(ev.pointerId);
    const p = viewPoint(ev);
    if (state.cropMode) {
        state.pending = { x: p.x, y: p.y, w: 1, h: 1 };
        state.drag = { kind: 'crop', ox: p.x, oy: p.y };
        render();
        return;
    }
    if (state.txt.v) {
        const m = textMetrics(vctx, view.width, view.height);
        const box = { x: m.x - m.tw / 2 - 12, y: m.y - m.fs - 12, w: m.tw + 24, h: m.fs + 24 };
        if (p.x >= box.x && p.x <= box.x + box.w && p.y >= box.y && p.y <= box.y + box.h) {
            state.drag = { kind: 'text', dx: p.x - m.x, dy: p.y - m.y };
        }
    }
});
view.addEventListener('pointermove', function (ev) {
    if (!state.drag) return;
    const p = viewPoint(ev);
    if (state.drag.kind === 'crop') {
        const x = Math.min(p.x, state.drag.ox), y = Math.min(p.y, state.drag.oy);
        const w = Math.abs(p.x - state.drag.ox), h = Math.abs(p.y - state.drag.oy);
        state.pending = { x: x, y: y, w: Math.max(4, w), h: Math.max(4, h) };
        render();
        return;
    }
    if (state.drag.kind === 'text') {
        state.txt.x = Math.min(1, Math.max(0, (p.x - state.drag.dx) / view.width));
        state.txt.y = Math.min(1, Math.max(0, (p.y - state.drag.dy) / view.height));
        render();
    }
});
view.addEventListener('pointerup', function () {
    state.drag = null;
});

function cropToggle() {
    if (!state.src) { status('اختار صورة الأول.'); return; }
    if (!state.cropMode) {
        state.cropMode = true;
        state.pending = null;
        $('#cropBtn').textContent = 'تمام القص';
        status('اسحب على الصورة تحدد الجزء، وبعدين اضغط «تمام القص».');
        render();
        return;
    }
    state.cropMode = false;
    $('#cropBtn').textContent = 'قص';
    const p = state.pending;
    state.pending = null;
    if (p && p.w > 8 && p.h > 8) {
        const r = region();
        const sx = r.w / view.width, sy = r.h / view.height;
        const nx = Math.round(r.x + p.x * sx);
        const ny = Math.round(r.y + p.y * sy);
        const nw = Math.max(8, Math.round(p.w * sx));
        const nh = Math.max(8, Math.round(p.h * sy));
        const c = document.createElement('canvas');
        c.width = nw;
        c.height = nh;
        c.getContext('2d').drawImage(state.src, nx, ny, nw, nh, 0, 0, nw, nh);
        state.src = c;
        state.crop = null;
        status('اتقصت على ' + nw + '×' + nh + '.');
    } else {
        status('مفيش جزء متحدد، فمفيش قص.');
    }
    render();
}

function rotate() {
    if (!state.src) { status('اختار صورة الأول.'); return; }
    const c = document.createElement('canvas');
    c.width = state.src.height;
    c.height = state.src.width;
    const x = c.getContext('2d');
    x.translate(c.width / 2, c.height / 2);
    x.rotate(Math.PI / 2);
    x.drawImage(state.src, -state.src.width / 2, -state.src.height / 2);
    state.src = c;
    state.pending = null;
    render();
    status('اتلفّت ٩٠°.');
}

function resetAll() {
    if (!state.orig) { status('اختار صورة الأول.'); return; }
    state.src = cloneCanvas(state.orig);
    state.crop = null;
    state.pending = null;
    state.cropMode = false;
    $('#cropBtn').textContent = 'قص';
    state.adj = { b: 100, c: 100, s: 100, sh: 0 };
    state.txt = { v: '', size: 8, color: '#ffffff', x: 0.5, y: 0.86 };
    syncInputs();
    paintColors();
    render();
    status('رجعت زي الأول.');
}

// ---------- شيل الخلفية ----------
async function removeBg() {
    if (!state.src) { status('اختار صورة الأول.'); return; }
    const btn = $('#bgBtn');
    btn.disabled = true;
    status('بحمّل موديل شيل الخلفية… أول مرة بس، خليه على الواي فاي.');
    try {
        const mod = await import('https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm');
        // المكتبة بتاخد صورة كـ Blob، مش canvas
        const input = await new Promise(function (r) { state.src.toBlob(r, 'image/png'); });
        status('بشيل الخلفية… أول مرة بياخد وقت أطول.');
        const blob = await mod.removeBackground(input);
        const bmp = await createImageBitmap(blob);
        const c = document.createElement('canvas');
        c.width = bmp.width;
        c.height = bmp.height;
        c.getContext('2d').drawImage(bmp, 0, 0);
        // خلفية بيضا مكان الشفاف عشان تتحفظ JPEG
        const flat = document.createElement('canvas');
        flat.width = c.width;
        flat.height = c.height;
        const fx = flat.getContext('2d');
        fx.fillStyle = '#ffffff';
        fx.fillRect(0, 0, flat.width, flat.height);
        fx.drawImage(c, 0, 0);
        state.src = flat;
        state.pending = null;
        render();
        status('اتشالت الخلفية وحطيت مكانها أبيض.');
    } catch (e) {
        status('شيل الخلفية مش راضي يشتغل دلوقتي (محتاج نت أول مرة). جرّب تاني.');
    } finally {
        btn.disabled = false;
    }
}

// ---------- الوصلات ----------
$('#back').onclick = function () { location.href = './index.html'; };
$('#pickBtn').onclick = function () { $('#pick').click(); };
$('#shotBtn').onclick = function () { $('#shot').click(); };
$('#pick').onchange = function (e) { loadFile(e.target.files && e.target.files[0]); };
$('#shot').onchange = function (e) { loadFile(e.target.files && e.target.files[0]); };
$('#cropBtn').onclick = cropToggle;
$('#rotBtn').onclick = rotate;
$('#resetBtn').onclick = resetAll;
$('#bgBtn').onclick = removeBg;
$('#saveBtn').onclick = saveJpeg;

['bright', 'contrast', 'satur', 'sharp'].forEach(function (id) {
    $('#' + id).oninput = function (e) {
        const v = Number(e.target.value);
        if (id === 'bright') { state.adj.b = v; $('#bVal').textContent = v; }
        if (id === 'contrast') { state.adj.c = v; $('#cVal').textContent = v; }
        if (id === 'satur') { state.adj.s = v; $('#sVal').textContent = v; }
        if (id === 'sharp') { state.adj.sh = v; $('#shVal').textContent = v; }
        render();
    };
});
$('#txt').oninput = function (e) { state.txt.v = e.target.value.trim(); render(); };
$('#tsize').oninput = function (e) { state.txt.size = Number(e.target.value); $('#tVal').textContent = state.txt.size; render(); };

function paintColors() {
    const box = $('#colors');
    box.textContent = '';
    COLORS.forEach(function (c) {
        const b = document.createElement('button');
        b.style.background = c;
        b.setAttribute('aria-label', 'لون ' + c);
        b.setAttribute('aria-pressed', String(c === state.txt.color));
        b.onclick = function () { state.txt.color = c; paintColors(); render(); };
        box.appendChild(b);
    });
}
paintColors();
window.addEventListener('resize', function () { if (state.src) render(); });
