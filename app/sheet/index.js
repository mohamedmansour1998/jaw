// Entry point for private, on-device spreadsheet reading. Everything here runs locally:
// no upload, no network, no provider account.
import { CsvError, normalizeWidths, parseDelimited } from './csv.js';
import { analyzeTable,                                } from './analyze.js';
import { XlsxError, blankCell, readXlsx,           } from './xlsx.js';
import { ZipError } from './zip.js';
import { XmlError } from './xml.js';

export class SheetError extends Error {}

export const MAX_FILE_BYTES = 24 * 1024 * 1024;

                                                              

                                                                         

function extensionOf(name        )         {
    const dot = name.lastIndexOf('.');
    return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
}

function isZip(bytes            )          {
    return bytes.length > 3 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

export function cellsFromStrings(rows            )           {
    return rows.map((row) =>
        row.map((text) => {
            if (text.trim() === '') return blankCell();
            return { kind: 'text'         , value: text, text };
        })
    );
}

export function headersFromFirstRow(rows            )                                          {
    if (rows.length === 0) return { headers: [], body: [] };
    const first = rows[0];
    const looksLikeHeader = first.some((cell) => cell.trim() !== '') && first.every((cell) => cell.trim() === '' || !/^-?[\d.,\s%]+$/.test(cell.trim()));
    if (!looksLikeHeader) {
        return { headers: first.map((_, i) => `عمود ${i + 1}`), body: rows };
    }
    return { headers: first.map((cell, i) => (cell.trim() === '' ? `عمود ${i + 1}` : cell.trim())), body: rows.slice(1) };
}

export async function readSpreadsheet(source             )                      {
    const { name, bytes } = source;
    if (bytes.length === 0) throw new SheetError('الملف فاضي');
    if (bytes.length > MAX_FILE_BYTES) throw new SheetError('الملف أكبر من الحد المسموح للقراءة المحلية');
    const ext = extensionOf(name);
    if (ext === 'xls' || ext === 'ods') {
        throw new SheetError('الصيغة دي مش مدعومة. حوّل الملف لـxlsx أو CSV');
    }
    const zip = isZip(bytes);
    if (zip || ext === 'xlsx' || ext === 'xlsm') {
        if (!zip) throw new SheetError('الملف باين إنه إكسل بس مش ملف مضغوط صالح');
        try {
            const workbook = await readXlsx(bytes);
            const tables = workbook.sheets.map((sheet) => {
                const rows = sheet.rows;
                const headerCells = rows.length > 0 ? rows[0] : [];
                const headers = headerCells.map((cell, i) => (cell.text.trim() === '' ? `عمود ${i + 1}` : cell.text.trim()));
                return { name: sheet.name, headers, rows: rows.slice(1), hasFormulas: sheet.hasFormulas, rowOffset: 1 };
            });
            if (tables.length === 0) throw new SheetError('الملف مفيهوش أي ورقة بيانات');
            return { kind: 'xlsx', tables };
        } catch (error) {
            if (error instanceof SheetError) throw error;
            if (error instanceof ZipError || error instanceof XlsxError || error instanceof XmlError) {
                throw new SheetError(error.message);
            }
            throw error;
        }
    }
    const text = new TextDecoder('utf-8').decode(bytes);
    if (text.trim() === '') throw new SheetError('الملف مفيهوش أي بيانات');
    let parsed            ;
    try {
        parsed = normalizeWidths(parseDelimited(text, ext === 'tsv' ? { delimiter: '\t' } : {}));
    } catch (error) {
        if (error instanceof CsvError) throw new SheetError(error.message);
        throw error;
    }
    const { headers, body } = headersFromFirstRow(parsed);
    const rows = cellsFromStrings(body);
    const hasFormulas = rows.some((row) => row.some((cell) => cell.kind === 'text' && cell.text.trimStart().startsWith('=')));
    const rowOffset = body.length === parsed.length ? 0 : 1;
    return { kind: 'delimited', tables: [{ name, headers, rows, hasFormulas, rowOffset }] };
}

export function analyzeSpreadsheet(result            )                  {
    return result.tables.map((table) => analyzeTable(table));
}

export { analyzeTable };
export { auditWorkbook } from './audit.js';
                                                                   
                                     
