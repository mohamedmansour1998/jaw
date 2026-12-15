// Deterministic, offline analysis of a table. Same input always gives the same output:
// no clocks, no randomness, no locale-dependent sorting.
                                   

                                                                                                                   

                                                                        

                                                          

                             
                  
                   
                     
                   
                   
                     
                       
                        
                          
                       
                       
                            
                          
                            
  

                             
                 
                     
                      
                          
                        
                             
  

const ARABIC_INDIC = /[\u0660-\u0669\u06f0-\u06f9]/g;

export function normalizeDigits(text        )         {
    return text.replace(ARABIC_INDIC, (ch) => {
        const code = ch.charCodeAt(0);
        const base = code >= 0x06f0 ? 0x06f0 : 0x0660;
        return String.fromCharCode(48 + (code - base));
    });
}

// Parses a cell as a number: Arabic-Indic digits, Arabic decimal separator, grouped thousands,
// percent suffix. Returns null when the text is not a clean number.
export function parseNumber(input        )                {
    let text = normalizeDigits(input).trim();
    if (text === '') return null;
    let percent = false;
    if (text.endsWith('%')) {
        percent = true;
        text = text.slice(0, -1).trim();
    }
    text = text.replace(/\u066c|\u060c|\u066b/g, (ch) => (ch === '\u066b' ? '.' : ','));
    const grouped = /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(text);
    if (grouped) text = text.replace(/,/g, '');
    else if (text.includes(',')) return null;
    if (!/^-?(\d+(\.\d+)?|\.\d+)([eE][-+]?\d+)?$/.test(text)) return null;
    const value = Number(text);
    if (!Number.isFinite(value)) return null;
    return percent ? value / 100 : value;
}

function cellText(cell                  )         {
    if (!cell) return '';
    return cell.text ?? '';
}

function trimmedCellText(cell                  )         {
    return cellText(cell).trim();
}

function isBlank(cell                  )          {
    if (!cell) return true;
    if (cell.kind === 'blank') return true;
    return cell.kind === 'text' && cell.text.trim() === '';
}

function classify(rows          , index        )             {
    let numbers = 0;
    let dates = 0;
    let texts = 0;
    for (const row of rows) {
        const cell = row[index];
        if (isBlank(cell)) continue;
        if (cell.kind === 'date') {
            dates++;
            continue;
        }
        if (cell.kind === 'number' || cell.kind === 'bool') {
            numbers++;
            continue;
        }
        if (parseNumber(cell.text) !== null) {
            numbers++;
            continue;
        }
        texts++;
    }
    const filled = numbers + dates + texts;
    if (filled === 0) return 'empty';
    if (texts === 0 && dates === 0) return 'number';
    if (texts === 0 && numbers === 0) return 'date';
    if (texts === 0) return 'mixed';
    if (numbers === 0 && dates === 0) return 'text';
    return 'mixed';
}

function median(sorted          )                {
    if (sorted.length === 0) return null;
    const mid = Math.floor(sorted.length / 2);
    if (sorted.length % 2 === 1) return sorted[mid];
    return (sorted[mid - 1] + sorted[mid]) / 2;
}

function compareText(a        , b        )         {
    return a < b ? -1 : a > b ? 1 : 0;
}

export function analyzeTable(table       )                {
    const rows = table.rows;
    const blankRows = rows.filter((row) => row.every((cell) => isBlank(cell))).length;
    const seen = new Map                ();
    let duplicateRows = 0;
    for (const row of rows) {
        if (row.every((cell) => isBlank(cell))) continue;
        const key = row.map((cell) => `${cell.kind}:${trimmedCellText(cell)}`).join('\u0001');
        const count = seen.get(key) ?? 0;
        if (count === 1) duplicateRows++;
        seen.set(key, count + 1);
    }

    const columns                  = table.headers.map((header, index) => {
        const kind = classify(rows, index);
        const numeric           = [];
        const dateValues           = [];
        const counts = new Map                ();
        let blanks = 0;
        for (const row of rows) {
            const cell = row[index];
            if (isBlank(cell)) {
                blanks++;
                continue;
            }
            const text = trimmedCellText(cell);
            counts.set(text, (counts.get(text) ?? 0) + 1);
            if (cell.kind === 'date') {
                dateValues.push(text);
                continue;
            }
            const num = cell.kind === 'number' ? Number(cell.value) : parseNumber(text);
            if (num !== null) numeric.push(num);
        }
        const sortedNumbers = numeric.slice().sort((a, b) => a - b);
        const sum = sortedNumbers.length > 0 ? sortedNumbers.reduce((a, b) => a + b, 0) : null;
        const topValues = [...counts.entries()]
            .map(([value, count]) => ({ value, count }))
            .sort((a, b) => (b.count - a.count) || compareText(a.value, b.value))
            .slice(0, 5);
        const sortedDates = dateValues.slice().sort(compareText);
        return {
            index,
            header,
            kind,
            filled: rows.length - blanks,
            blanks,
            distinct: counts.size,
            sum: sum === null ? null : Number(sum.toFixed(6)),
            mean: sum === null ? null : Number((sum / sortedNumbers.length).toFixed(6)),
            median: median(sortedNumbers),
            min: sortedNumbers.length ? sortedNumbers[0] : null,
            max: sortedNumbers.length ? sortedNumbers[sortedNumbers.length - 1] : null,
            earliest: sortedDates.length ? sortedDates[0] : null,
            latest: sortedDates.length ? sortedDates[sortedDates.length - 1] : null,
            topValues
        };
    });

    return {
        name: table.name,
        rowCount: rows.length - blankRows,
        blankRows,
        duplicateRows,
        columnCount: table.headers.length,
        columns
    };
}
