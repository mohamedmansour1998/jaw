// XLSX reading: workbook parts, shared strings, cell types, and the 1900 date system.
import { MAX_TOTAL_BYTES, ZipError, findEntry, listEntries, readEntryText,              } from './zip.js';
import { childrenNamed, firstNamed, innerText, parseXml,              } from './xml.js';

                                                                     
                                                                                                               
                                                                           
                                           

export class XlsxError extends Error {}

const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);

export function blankCell()       {
    return { kind: 'blank', value: null, text: '' };
}

export function columnIndex(ref        )         {
    let n = 0;
    let seen = 0;
    for (const ch of ref) {
        const code = ch.charCodeAt(0);
        if (code >= 65 && code <= 90) {
            n = n * 26 + (code - 64);
            seen++;
            continue;
        }
        if (code >= 97 && code <= 122) {
            n = n * 26 + (code - 96);
            seen++;
            continue;
        }
        break;
    }
    if (seen === 0) throw new XlsxError('مرجع خلية غير صالح');
    return n - 1;
}

export function serialToIsoDate(serial        )         {
    if (!Number.isFinite(serial) || serial < 0) throw new XlsxError('رقم تاريخ غير صالح');
    const whole = Math.floor(serial);
    const fractionMs = Math.round((serial - whole) * 86400000);
    // Excel's 1900 system: serial 1 is 1900-01-01, and it counts a 29 Feb 1900 that never existed,
    // so serials above 60 shift by one day against the real calendar.
    const base = whole < 60 ? Date.UTC(1899, 11, 31) : Date.UTC(1899, 11, 30);
    const date = new Date(base + whole * 86400000 + fractionMs);
    const iso = date.toISOString();
    if (whole === 60 && fractionMs === 0) return '1900-02-29';
    return serial % 1 !== 0 ? iso.slice(0, 19).replace('T', ' ') : iso.slice(0, 10);
}

function isDateFormat(formatId        , custom                     )          {
    if (BUILTIN_DATE_FORMATS.has(formatId)) return true;
    const code = custom.get(formatId);
    if (!code) return false;
    const stripped = code
        .replace(/"[^"]*"/g, '')
        .replace(/\[[^\]]*\]/g, '')
        .replace(/\\./g, '');
    return /[dmyhs]/i.test(stripped) && !/^[#0.,%\s]*$/.test(stripped);
}

function rootElement(doc         )                 {
    const element = doc.children.find((child) => child.name !== '#text');
    return element ?? null;
}

function readDateStyles(stylesXml               )              {
    const dateStyleIndexes = new Set        ();
    if (!stylesXml) return dateStyleIndexes;
    const doc = parseXml(stylesXml);
    const root = rootElement(doc);
    if (!root) return dateStyleIndexes;
    const custom = new Map                ();
    const numFmts = root.children.find((n) => n.name === 'numFmts');
    if (numFmts) {
        for (const fmt of childrenNamed(numFmts, 'numFmt')) {
            const id = Number(fmt.attrs.numFmtId);
            if (Number.isFinite(id)) custom.set(id, fmt.attrs.formatCode ?? '');
        }
    }
    const cellXfs = root.children.find((n) => n.name === 'cellXfs');
    if (cellXfs) {
        childrenNamed(cellXfs, 'xf').forEach((xf, index) => {
            const id = Number(xf.attrs.numFmtId ?? '0');
            if (isDateFormat(id, custom)) dateStyleIndexes.add(index);
        });
    }
    return dateStyleIndexes;
}

function readSharedStrings(xml               )           {
    if (!xml) return [];
    const doc = parseXml(xml);
    const items = rootElement(doc)?.name === 'sst' ? rootElement(doc) : doc.children.find((n) => n.name === 'sst');
    if (!items) return [];
    return childrenNamed(items, 'si').map((si) => {
        // A string item is a run of <t> nodes, either directly or inside <r> runs.
        const parts           = [];
        const collect = (node         )       => {
            for (const child of node.children) {
                if (child.name === 't') parts.push(innerText(child));
                else if (child.name === 'r' || child.name === 'rPh') collect(child);
            }
        };
        collect(si);
        return parts.join('');
    });
}

function readCell(node         , shared          , dateStyles             )       {
    const type = node.attrs.t ?? 'n';
    const styleIndex = Number(node.attrs.s ?? '-1');
    const v = firstNamed(node, 'v');
    const rawValue = v ? innerText(v) : '';
    const formulaNode = firstNamed(node, 'f');
    const formula = formulaNode ? innerText(formulaNode) : undefined;
    const withFormula = (cell      )       => (formula ? { ...cell, formula } : cell);
    if (type === 'inlineStr') {
        const is = firstNamed(node, 'is');
        const text = is ? innerText(is) : '';
        return withFormula({ kind: 'text', value: text, text });
    }
    if (type === 's') {
        if (rawValue.trim() === '') return blankCell();
        const index = Number(rawValue);
        if (!Number.isInteger(index) || index < 0 || index >= shared.length) throw new XlsxError('مرجع نص مشترك غير صالح');
        const text = shared[index];
        return withFormula({ kind: 'text', value: text, text });
    }
    if (type === 'str') {
        return withFormula({ kind: 'text', value: rawValue, text: rawValue });
    }
    if (type === 'b') {
        const flag = rawValue.trim() === '1';
        return withFormula({ kind: 'bool', value: flag, text: flag ? 'TRUE' : 'FALSE' });
    }
    if (type === 'e') {
        return { kind: 'text', value: rawValue, text: rawValue };
    }
    if (type === 'd') {
        return { kind: 'date', value: rawValue, text: rawValue };
    }
    if (rawValue.trim() === '') return withFormula(blankCell());
    const num = Number(rawValue);
    if (!Number.isFinite(num)) return withFormula({ kind: 'text', value: rawValue, text: rawValue });
    if (dateStyles.has(styleIndex)) {
        const iso = serialToIsoDate(num);
        return withFormula({ kind: 'date', value: iso, text: iso });
    }
    return withFormula({ kind: 'number', value: num, text: rawValue });
}

function readSheetXml(xml        , shared          , dateStyles             )                                           {
    const doc = parseXml(xml);
    const root = rootElement(doc);
    const sheetData = root ? root.children.find((n) => n.name === 'sheetData') : undefined;
    if (!sheetData) return { rows: [], hasFormulas: false };
    const rows           = [];
    let hasFormulas = false;
    for (const rowNode of childrenNamed(sheetData, 'row')) {
        const cells         = [];
        for (const cellNode of childrenNamed(rowNode, 'c')) {
            if (!hasFormulas && firstNamed(cellNode, 'f') !== undefined) hasFormulas = true;
            const ref = cellNode.attrs.r ?? '';
            const index = ref ? columnIndex(ref) : cells.length;
            while (cells.length < index) cells.push(blankCell());
            cells[index] = readCell(cellNode, shared, dateStyles);
        }
        rows.push(cells);
    }
    // Pad every row to the widest row so downstream analysis sees a rectangle.
    const width = rows.reduce((max, r) => Math.max(max, r.length), 0);
    for (const row of rows) while (row.length < width) row.push(blankCell());
    while (rows.length > 0 && rows[rows.length - 1].every((c) => c.kind === 'blank')) rows.pop();
    return { rows, hasFormulas };
}

function resolveTarget(target        )         {
    if (target.startsWith('/')) return target.slice(1);
    if (target.startsWith('xl/')) return target;
    return `xl/${target}`;
}

export async function readXlsx(data            , inflate          )                    {
    const entries = listEntries(data);
    // One allowance for the whole workbook, spent as parts are decoded.
    const budget = { remaining: MAX_TOTAL_BYTES };
    const readPart = async (name        )                         => {
        const entry = findEntry(entries, name);
        if (!entry) return null;
        try {
            return await readEntryText(data, entry, inflate, budget);
        } catch (error) {
            if (error instanceof ZipError) throw new XlsxError(error.message);
            throw error;
        }
    };

    const workbookXml = await readPart('xl/workbook.xml');
    if (!workbookXml) throw new XlsxError('الملف مفيهوش شيت إكسل (xl/workbook.xml)');
    const workbookDoc = parseXml(workbookXml);
    const workbook = rootElement(workbookDoc);
    if (!workbook) throw new XlsxError('ملف الإكسل مفيهوش محتوى');
    const sheetsNode = workbook.children.find((n) => n.name === 'sheets');
    if (!sheetsNode) throw new XlsxError('الملف مفيهوش أي شيت');
    const declared = childrenNamed(sheetsNode, 'sheet').map((node) => ({
        name: node.attrs.name ?? '',
        relId: node.attrs['r:id'] ?? ''
    }));
    if (declared.length === 0) throw new XlsxError('الملف مفيهوش أي شيت');

    const relsXml = await readPart('xl/_rels/workbook.xml.rels');
    const targets = new Map                ();
    if (relsXml) {
        const rels = rootElement(parseXml(relsXml)) ?? parseXml(relsXml);
        for (const rel of childrenNamed(rels, 'Relationship')) {
            if (rel.attrs.Id && rel.attrs.Target) targets.set(rel.attrs.Id, resolveTarget(rel.attrs.Target));
        }
    }

    const shared = readSharedStrings(await readPart('xl/sharedStrings.xml'));
    const dateStyles = readDateStyles(await readPart('xl/styles.xml'));

    const sheets          = [];
    for (let i = 0; i < declared.length; i++) {
        const entry = declared[i];
        const target = targets.get(entry.relId) ?? `xl/worksheets/sheet${i + 1}.xml`;
        const xml = await readPart(target);
        if (xml === null) throw new XlsxError('جزء الشيت ناقص من الملف');
        const parsedSheet = readSheetXml(xml, shared, dateStyles);
        sheets.push({ name: entry.name || `ورقة ${i + 1}`, rows: parsedSheet.rows, hasFormulas: parsedSheet.hasFormulas });
    }
    return { sheets };
}
