// إضافة صف في آخر ورقة إكسل من غير ما نلمس أي خلية موجودة.
// بنعدّل جزء الورقة بس، وباقي أجزاء الملف بتتنسخ بايت بايت. أي حاجة مش مفهومة = رفض، مش تخمين.
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { parseXml } from './lib/sheet/xml.js';

export class AppendRefused extends Error {}

const CRC = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        t[n] = c;
    }
    return t;
})();
function crc32(buf) {
    let c = -1;
    for (let i = 0; i < buf.length; i++) c = (c >>> 8) ^ CRC[(c ^ buf[i]) & 0xff];
    return (c ^ -1) >>> 0;
}

const u16 = (d, o) => d[o] | (d[o + 1] << 8);
const u32 = (d, o) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;

function parseZip(data) {
    let eocd = -1;
    for (let i = data.length - 22; i >= Math.max(0, data.length - 66000); i--) {
        if (u32(data, i) === 0x06054b50) {
            eocd = i;
            break;
        }
    }
    if (eocd < 0) throw new AppendRefused('الملف مش مضغوط صالح');
    if (u16(data, eocd + 4) !== 0 || u16(data, eocd + 6) !== 0) throw new AppendRefused('ملف مقسّم على أجزاء، مش مدعوم');
    const count = u16(data, eocd + 10);
    const cdOffset = u32(data, eocd + 16);
    const entries = [];
    let p = cdOffset;
    for (let i = 0; i < count; i++) {
        if (u32(data, p) !== 0x02014b50) throw new AppendRefused('فهرس الملف تالف');
        const e = {
            flags: u16(data, p + 8),
            method: u16(data, p + 10),
            crc: u32(data, p + 16),
            csize: u32(data, p + 20),
            usize: u32(data, p + 24),
            nameLen: u16(data, p + 28),
            extraLen: u16(data, p + 30),
            commentLen: u16(data, p + 32),
            localOffset: u32(data, p + 42),
            centralStart: p
        };
        e.name = new TextDecoder().decode(data.subarray(p + 46, p + 46 + e.nameLen));
        e.centralEnd = p + 46 + e.nameLen + e.extraLen + e.commentLen;
        if (e.flags & 1) throw new AppendRefused('الملف مشفّر');
        if (e.flags & 8) throw new AppendRefused('الملف بيستخدم data descriptor، مش مدعوم للكتابة بأمان');
        if (e.csize === 0xffffffff || e.usize === 0xffffffff || e.localOffset === 0xffffffff) throw new AppendRefused('ZIP64 مش مدعوم للكتابة');
        if (u32(data, e.localOffset) !== 0x04034b50) throw new AppendRefused('رأس عنصر تالف');
        e.localLen = 30 + u16(data, e.localOffset + 26) + u16(data, e.localOffset + 28) + e.csize;
        entries.push(e);
        p = e.centralEnd;
    }
    return { entries, cdOffset, eocd };
}

function inflate(data, e) {
    const start = e.localOffset + 30 + u16(data, e.localOffset + 26) + u16(data, e.localOffset + 28);
    const raw = data.subarray(start, start + e.csize);
    if (e.method === 0) return Buffer.from(raw);
    if (e.method !== 8) throw new AppendRefused('طريقة ضغط مش مدعومة');
    return inflateRawSync(raw, { maxOutputLength: 48 * 1024 * 1024 });
}

export function colLetters(i) {
    let s = '';
    let n = i + 1;
    while (n > 0) {
        s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
        n = Math.floor((n - 1) / 26);
    }
    return s;
}
function colIndex(ref) {
    let n = 0;
    for (const ch of ref.replace(/[^A-Za-z]/g, '')) n = n * 26 + (ch.toUpperCase().charCodeAt(0) - 64);
    return n - 1;
}

const esc = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function dateToSerial(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000);
}

function sheetPathFor(zip, data, sheetName) {
    const get = (name) => {
        const e = zip.entries.find((x) => x.name === name);
        return e ? inflate(data, e).toString('utf8') : null;
    };
    const wb = get('xl/workbook.xml');
    if (!wb) throw new AppendRefused('مفيش xl/workbook.xml');
    const root = parseXml(wb).children.find((n) => n.name === 'workbook');
    const sheets = root && root.children.find((n) => n.name === 'sheets');
    const node = sheets && sheets.children.find((n) => n.name === 'sheet' && n.attrs.name === sheetName);
    if (!node) throw new AppendRefused('الورقة مش موجودة: ' + sheetName);
    const relId = node.attrs['r:id'];
    const rels = get('xl/_rels/workbook.xml.rels');
    let target = null;
    if (rels) {
        const r = parseXml(rels).children.find((n) => n.name === 'Relationships');
        const rel = r && r.children.find((n) => n.attrs.Id === relId);
        if (rel) target = rel.attrs.Target;
    }
    if (!target) throw new AppendRefused('مش لاقي مسار الورقة');
    return target.startsWith('/') ? target.slice(1) : target.startsWith('xl/') ? target : 'xl/' + target;
}

// cells: [{ col: رقم العمود من صفر, kind: 'text'|'number'|'date', value }]
export function appendRowXlsx(data, sheetName, cells) {
    const zip = parseZip(data);
    const path = sheetPathFor(zip, data, sheetName);
    const entry = zip.entries.find((e) => e.name === path);
    if (!entry) throw new AppendRefused('جزء الورقة ناقص');
    const xml = inflate(data, entry).toString('utf8');
    if (!/<sheetData[ >]/.test(xml) || !xml.includes('</sheetData>')) throw new AppendRefused('شكل الورقة مش مدعوم (sheetData)');
    if (/<\w+:sheetData/.test(xml)) throw new AppendRefused('ورقة بـnamespace prefix، مش مدعوم');
    if (/<tableParts/.test(xml)) throw new AppendRefused('الورقة فيها Excel Table: الإضافة ممكن ما توسّعهوش، فمش هكتب');
    if (/<sheetProtection/.test(xml)) throw new AppendRefused('الورقة محمية');
    if (/<mergeCell /.test(xml)) throw new AppendRefused('الورقة فيها خلايا مدموجة، مش هكتب فيها');
    const doc = parseXml(xml);
    const ws = doc.children.find((n) => n.name === 'worksheet');
    const sd = ws && ws.children.find((n) => n.name === 'sheetData');
    if (!sd) throw new AppendRefused('مفيش sheetData');
    const rows = sd.children.filter((n) => n.name === 'row');
    const hasContent = (c) => c.children.some((x) => x.name === 'f' || ((x.name === 'v' || x.name === 'is') && (x.children.length > 0 || x.text.trim() !== '')));
    let last = null;
    let maxR = 0;
    for (const r of rows) {
        const rn = Number(r.attrs.r);
        if (!Number.isFinite(rn)) throw new AppendRefused('صف من غير رقم');
        maxR = Math.max(maxR, rn);
        if (r.children.some((c) => c.name === 'c' && hasContent(c)) && (!last || rn > Number(last.attrs.r))) last = r;
    }
    if (!last) throw new AppendRefused('الورقة فاضية');
    const lastN = Number(last.attrs.r);
    if (maxR > lastN) throw new AppendRefused('فيه صفوف فاضية بعد آخر بيانات، ومش هعدّل فيها');
    if (last.children.some((c) => c.name === 'c' && c.children.some((x) => x.name === 'f'))) {
        throw new AppendRefused('آخر صف فيه معادلات (ممكن يكون إجماليات)، فمش هكتب بعده');
    }
    const newN = lastN + 1;
    const styleOf = new Map();
    for (const c of last.children.filter((n) => n.name === 'c')) if (c.attrs.s !== undefined) styleOf.set(colIndex(c.attrs.r || 'A'), c.attrs.s);
    let rowXml = `<row r="${newN}">`;
    for (const cell of [...cells].sort((a, b) => a.col - b.col)) {
        const ref = `${colLetters(cell.col)}${newN}`;
        const s = styleOf.get(cell.col);
        const sa = s !== undefined ? ` s="${s}"` : '';
        if (cell.kind === 'date') {
            if (s === undefined) throw new AppendRefused('مش عارف تنسيق التاريخ في العمود ده (مفيش خلية قبلها)');
            rowXml += `<c r="${ref}"${sa}><v>${dateToSerial(cell.value)}</v></c>`;
        } else if (cell.kind === 'number') {
            rowXml += `<c r="${ref}"${sa}><v>${Number(cell.value)}</v></c>`;
        } else {
            rowXml += `<c r="${ref}"${sa} t="inlineStr"><is><t xml:space="preserve">${esc(cell.value)}</t></is></c>`;
        }
    }
    rowXml += '</row>';
    let newXml = xml.replace('</sheetData>', rowXml + '</sheetData>');
    newXml = newXml.replace(/(<dimension ref="[A-Z]+\d+:[A-Z]+)(\d+)(")/, (m, a, r, q) => (Number(r) < newN ? `${a}${newN}${q}` : m));
    const out = Buffer.from(newXml, 'utf8');
    const comp = deflateRawSync(out);

    // نبني الـzip الجديد: كل العناصر نفسها حرفيًا ما عدا الورقة.
    const parts = [];
    const centrals = [];
    let offset = 0;
    for (const e of zip.entries) {
        let local;
        const central = Buffer.from(data.subarray(e.centralStart, e.centralEnd));
        if (e === entry) {
            const nameLen = u16(data, e.localOffset + 26);
            const extraLen = u16(data, e.localOffset + 28);
            const header = Buffer.from(data.subarray(e.localOffset, e.localOffset + 30 + nameLen + extraLen));
            header.writeUInt16LE(8, 8);
            header.writeUInt32LE(crc32(out), 14);
            header.writeUInt32LE(comp.length, 18);
            header.writeUInt32LE(out.length, 22);
            local = Buffer.concat([header, comp]);
            central.writeUInt16LE(8, 10);
            central.writeUInt32LE(crc32(out), 16);
            central.writeUInt32LE(comp.length, 20);
            central.writeUInt32LE(out.length, 24);
        } else {
            local = Buffer.from(data.subarray(e.localOffset, e.localOffset + e.localLen));
        }
        central.writeUInt32LE(offset, 42);
        parts.push(local);
        centrals.push(central);
        offset += local.length;
    }
    const cd = Buffer.concat(centrals);
    const tail = Buffer.from(data.subarray(zip.eocd));
    tail.writeUInt32LE(cd.length, 12);
    tail.writeUInt32LE(offset, 16);
    return { bytes: new Uint8Array(Buffer.concat([...parts, cd, tail])), row: newN, sheetPath: path };
}
