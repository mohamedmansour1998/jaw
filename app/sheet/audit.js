// Audits the formulas in a workbook: recalculates each one independently, compares against the
// value stored in the file, and names every cell it cannot verify. Cached numbers are never
// silently accepted as the answer.
import { EvalError, ExternalReference, SUPPORTED_FUNCTIONS, UnsupportedFormula, evaluate, parseFormula,            } from './formula.js';
                                   

                                                                                                                            

                         
                  
                
                    
                          
                            
                        
                          
  

                                                                                                

                           
                         
                         
                       
                                        
                       
                                  
                                 
  

const MAX_AUDITED_CELLS = 2000;

class CircularError extends Error {}
class BlockedError extends Error {
    detail        ;
    constructor(detail        ) {
        super(detail);
        this.detail = detail;
    }
}

export function columnLetters(index        )         {
    let name = '';
    let n = index + 1;
    while (n > 0) {
        const rem = (n - 1) % 26;
        name = String.fromCharCode(65 + rem) + name;
        n = Math.floor((n - 1) / 26);
    }
    return name;
}

export function cellRef(row        , col        )         {
    return `${columnLetters(col)}${row + 1}`;
}

                                                                             

export function auditWorkbook(sheets             )              {
    // Refs must use the file's own coordinates, so the header row is put back when it was split off.
    const byName = new Map                  ();
    const grids = new Map                                            ();
    for (const sheet of sheets) {
        const offset = sheet.rowOffset ?? 0;
        const headerRow         = sheet.headers.map((text) => ({ kind: 'text', value: text, text }));
        const grid = offset === 1 ? [headerRow, ...sheet.rows] : sheet.rows;
        byName.set(sheet.name.toLowerCase(), grid);
        grids.set(sheet.name, { grid, offset });
    }

    const formulaCells                                                                                        = [];
    for (const sheet of sheets) {
        const entry = grids.get(sheet.name);
        if (!entry) continue;
        entry.grid.forEach((row, r) => {
            row.forEach((cell, c) => {
                if (cell.formula) formulaCells.push({ sheet: sheet.name, row: r, col: c, formula: cell.formula, stored: cell.text === '' ? null : cell.text });
            });
        });
    }

    const memo = new Map                  ();
    const stack = new Set        ();
    const circularCells = new Set        ();
    const unsupportedFeatures = new Set        ();

    const literal = (cell                  )        => {
        if (!cell) return null;
        if (cell.kind === 'number') return typeof cell.value === 'number' ? cell.value : null;
        if (cell.kind === 'bool') return cell.value === true;
        if (cell.kind === 'date') return cell.text;
        if (cell.kind === 'blank') return null;
        return cell.text;
    };

    const keyOf = (sheet        , row        , col        )         => `${sheet.toLowerCase()}!${row}:${col}`;

    const resolveCell = (sheet        , row        , col        )           => {
        const key = keyOf(sheet, row, col);
        const cached = memo.get(key);
        if (cached) {
            if (cached.status !== 'match' && cached.status !== 'no-cache') {
                throw new BlockedError(`${cached.status}:${sheet}!${cellRef(row, col)}`);
            }
            return cached;
        }
        const rows = byName.get(sheet.toLowerCase());
        const cell = rows && rows[row] ? rows[row][col] : undefined;
        if (!cell || !cell.formula) {
            return { value: literal(cell), status: 'match', detail: null };
        }
        if (stack.has(key)) throw new CircularError();
        stack.add(key);
        try {
            const node = parseFormula(cell.formula);
            const value = evaluate(node, {
                currentSheet: sheet,
                getCell: (targetSheet, r, c) => {
                    const target = targetSheet ?? sheet;
                    const resolved = resolveCell(target, r, c);
                    return resolved.value;
                }
            });
            const flat = value && typeof value === 'object' && 'range' in value ? value.range.flat()[0] ?? null : (value         );
            const status              = cell.text === '' || cell.text === null ? 'no-cache' : 'match';
            const resolved           = { value: flat, status, detail: null };
            memo.set(key, resolved);
            return resolved;
        } catch (error) {
            // A cell that leans on something we cannot verify is itself unverifiable, and says so.
            const where = `${sheet}!${cellRef(row, col)}`;
            if (error instanceof UnsupportedFormula) throw new BlockedError(`unsupported:${where}`);
            if (error instanceof ExternalReference) throw new BlockedError(`external:${where}`);
            if (error instanceof CircularError) {
                // Every cell on the stack at this moment is part of the loop.
                for (const onStack of stack) circularCells.add(onStack);
                throw new BlockedError(`circular:${where}`);
            }
            if (error instanceof EvalError) throw new BlockedError(`error:${where}`);
            throw error;
        } finally {
            stack.delete(key);
        }
    };

    const cells              = [];
    const counts                              = {
        match: 0,
        mismatch: 0,
        'no-cache': 0,
        unsupported: 0,
        external: 0,
        circular: 0,
        error: 0,
        blocked: 0
    };

    for (const entry of formulaCells.slice(0, MAX_AUDITED_CELLS)) {
        const ref = `${entry.sheet}!${cellRef(entry.row, entry.col)}`;
        let status              = 'match';
        let detail                = null;
        let computed                = null;
        const selfKey = keyOf(entry.sheet, entry.row, entry.col);
        stack.add(selfKey);
        try {
            const node = parseFormula(entry.formula);
            const value = evaluate(node, {
                currentSheet: entry.sheet,
                getCell: (targetSheet, r, c) => resolveCell(targetSheet ?? entry.sheet, r, c).value
            });
            const flat = value && typeof value === 'object' && 'range' in value ? value.range.flat()[0] ?? null : (value         );
            computed = flat === null ? null : String(flat);
            if (entry.stored === null) {
                status = 'no-cache';
            } else if (typeof flat === 'number') {
                const storedNumber = Number(entry.stored);
                const same = Number.isFinite(storedNumber) && Math.abs(storedNumber - flat) <= Math.max(1e-9, Math.abs(flat) * 1e-9);
                status = same ? 'match' : 'mismatch';
                if (!same) detail = `المحفوظ ${entry.stored} والمحسوب ${flat}`;
            } else {
                const same = (flat === null ? '' : String(flat)) === entry.stored;
                status = same ? 'match' : 'mismatch';
                if (!same) detail = `المحفوظ «${entry.stored}» والمحسوب «${computed ?? ''}»`;
            }
        } catch (error) {
            computed = null;
            if (error instanceof UnsupportedFormula) {
                status = 'unsupported';
                detail = error.feature;
                unsupportedFeatures.add(error.feature);
            } else if (error instanceof ExternalReference) {
                status = 'external';
                detail = `مرجع خارجي: ${error.ref}`;
            } else if (error instanceof CircularError) {
                status = 'circular';
                detail = 'الخلية بتعتمد على نفسها';
            } else if (error instanceof BlockedError) {
                // If the loop closes back on this very cell, the cell itself is circular.
                status = circularCells.has(selfKey) ? 'circular' : 'blocked';
                detail = status === 'circular' ? 'الخلية بتعتمد على نفسها' : `بيعتمد على خلية مش متحققة (${error.detail})`;
            } else if (error instanceof EvalError) {
                status = 'error';
                detail = error.code;
            } else {
                status = 'error';
                detail = 'خطأ غير معروف';
            }
        } finally {
            stack.delete(selfKey);
        }
        counts[status]++;
        cells.push({ sheet: entry.sheet, ref, formula: entry.formula, stored: entry.stored, computed, status, detail });
    }

    return {
        formulaCount: formulaCells.length,
        auditedCount: cells.length,
        truncated: formulaCells.length > cells.length,
        counts,
        cells,
        unsupportedFeatures: [...unsupportedFeatures].sort(),
        supportedFunctions: SUPPORTED_FUNCTIONS.slice()
    };
}
