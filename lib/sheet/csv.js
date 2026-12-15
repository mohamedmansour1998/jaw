// Delimited text reading (CSV/TSV), RFC 4180 quoting, Excel-export quirks, no dependencies.
                                                      

export class CsvError extends Error {}

const CANDIDATES = [',', ';', '\t', '|'];

export function stripBom(text        )         {
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

// Picks the delimiter that splits the first few non-empty lines most consistently.
export function detectDelimiter(text        )         {
    const lines = stripBom(text)
        .split(/\r\n|\n|\r/)
        .filter((l) => l.trim().length > 0)
        .slice(0, 5);
    if (lines.length === 0) return ',';
    let best = ',';
    let bestScore = -1;
    for (const candidate of CANDIDATES) {
        const counts = lines.map((line) => countOutsideQuotes(line, candidate));
        const first = counts[0];
        if (first === 0) continue;
        const consistent = counts.every((c) => c === first) ? 1 : 0;
        const score = consistent * 100 + first;
        if (score > bestScore) {
            bestScore = score;
            best = candidate;
        }
    }
    return best;
}

function countOutsideQuotes(line        , delimiter        )         {
    let inQuotes = false;
    let count = 0;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
            if (inQuotes && line[i + 1] === '"') {
                i++;
                continue;
            }
            inQuotes = !inQuotes;
            continue;
        }
        if (!inQuotes && ch === delimiter) count++;
    }
    return count;
}

export function parseDelimited(text        , options                   = {})             {
    const src = stripBom(text);
    const delimiter = options.delimiter ?? detectDelimiter(src);
    const rows             = [];
    let row           = [];
    let field = '';
    let inQuotes = false;
    let i = 0;
    const pushField = ()       => {
        row.push(field);
        field = '';
    };
    const pushRow = ()       => {
        pushField();
        rows.push(row);
        row = [];
    };
    while (i < src.length) {
        const ch = src[i];
        if (inQuotes) {
            if (ch === '"') {
                if (src[i + 1] === '"') {
                    field += '"';
                    i += 2;
                    continue;
                }
                inQuotes = false;
                i++;
                continue;
            }
            field += ch;
            i++;
            continue;
        }
        if (ch === '"' && field.length === 0) {
            inQuotes = true;
            i++;
            continue;
        }
        if (ch === delimiter) {
            pushField();
            i++;
            continue;
        }
        if (ch === '\r') {
            if (src[i + 1] === '\n') i++;
            pushRow();
            i++;
            continue;
        }
        if (ch === '\n') {
            pushRow();
            i++;
            continue;
        }
        field += ch;
        i++;
    }
    if (inQuotes) throw new CsvError('فيه علامة تنصيص مفتوحة ومش مقفولة في الملف');
    if (field.length > 0 || row.length > 0) pushRow();
    return dropTrailingBlankRows(rows);
}

function dropTrailingBlankRows(rows            )             {
    let end = rows.length;
    while (end > 0 && rows[end - 1].every((cell) => cell.trim() === '')) end--;
    return rows.slice(0, end);
}

// Pads ragged rows so every row has the same width as the widest row.
export function normalizeWidths(rows            )             {
    const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
    return rows.map((row) => (row.length === width ? row : row.concat(new Array(width - row.length).fill(''))));
}
