// A small, bounded spreadsheet formula engine: parsing plus evaluation for a fixed set of
// functions. Anything outside that set is reported, never guessed.

export class UnsupportedFormula extends Error {
    feature        ;
    constructor(feature        ) {
        super(feature);
        this.feature = feature;
    }
}

export class ExternalReference extends Error {
    ref        ;
    constructor(ref        ) {
        super(ref);
        this.ref = ref;
    }
}

export class EvalError extends Error {
    code        ;
    constructor(code        ) {
        super(code);
        this.code = code;
    }
}

                  
                                       
                                       
                                      
                                                                     
                                                                                           
                                                  
                                                 
                                                             
                                     

export const SUPPORTED_FUNCTIONS = [
    'SUM',
    'AVERAGE',
    'MIN',
    'MAX',
    'COUNT',
    'COUNTA',
    'IF',
    'ROUND',
    'ABS',
    'SQRT',
    'AND',
    'OR',
    'NOT',
    'CONCATENATE'
];

                                                                                                  

const REF_RE = /^(?:(?:'([^']+)'|([A-Za-z_][A-Za-z0-9_. ]*))!)?\$?([A-Z]{1,3})\$?(\d{1,7})$/;

export function columnNumber(letters        )         {
    let n = 0;
    for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
}

export function parseRef(text        )                                                            {
    const cleaned = text.trim();
    if (cleaned.includes('[') || cleaned.includes(']')) return null;
    const m = REF_RE.exec(cleaned);
    if (!m) return null;
    const sheet = m[1] ?? m[2] ?? null;
    if (sheet && /^https?:/i.test(sheet)) return null;
    return { sheet, row: Number(m[4]) - 1, col: columnNumber(m[3]) };
}

function tokenize(src        )          {
    const tokens          = [];
    let i = 0;
    while (i < src.length) {
        const ch = src[i];
        if (ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t') {
            i++;
            continue;
        }
        if (ch === '"') {
            let text = '';
            i++;
            for (;;) {
                if (i >= src.length) throw new EvalError('نص مش مقفول');
                if (src[i] === '"') {
                    if (src[i + 1] === '"') {
                        text += '"';
                        i += 2;
                        continue;
                    }
                    i++;
                    break;
                }
                text += src[i];
                i++;
            }
            tokens.push({ kind: 'str', text, pos: i });
            continue;
        }
        if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
            let text = '';
            while (i < src.length && /[0-9.]/.test(src[i])) {
                text += src[i];
                i++;
            }
            tokens.push({ kind: 'num', text, pos: i });
            continue;
        }
        if (ch === "'") {
            const end = src.indexOf("'", i + 1);
            if (end < 0) throw new EvalError('اسم ورقة مش مقفول');
            let text = src.slice(i, end + 1);
            i = end + 1;
            if (src[i] !== '!') throw new EvalError('مرجع غير مفهوم');
            text += '!';
            i++;
            while (i < src.length && /[A-Za-z0-9$]/.test(src[i])) {
                text += src[i];
                i++;
            }
            tokens.push({ kind: 'ref', text, pos: i });
            continue;
        }
        if (/[A-Za-z_$]/.test(ch)) {
            let text = '';
            while (i < src.length && /[A-Za-z0-9_.$' ]/.test(src[i])) {
                // A space inside a quoted sheet name belongs to the name; elsewhere it ends the token.
                if (src[i] === ' ' && !/^'[^']*$/.test(text)) break;
                text += src[i];
                i++;
            }
            if (src[i] === '!') {
                text += '!';
                i++;
                while (i < src.length && /[A-Za-z0-9$]/.test(src[i])) {
                    text += src[i];
                    i++;
                }
                tokens.push({ kind: 'ref', text, pos: i });
                continue;
            }
            tokens.push({ kind: parseRef(text) ? 'ref' : 'name', text, pos: i });
            continue;
        }
        const two = src.slice(i, i + 2);
        if (two === '<=' || two === '>=' || two === '<>') {
            tokens.push({ kind: 'op', text: two, pos: i });
            i += 2;
            continue;
        }
        if ('+-*/^&=<>%'.includes(ch)) {
            tokens.push({ kind: 'op', text: ch, pos: i });
            i++;
            continue;
        }
        if ('(),:'.includes(ch)) {
            tokens.push({ kind: 'punct', text: ch, pos: i });
            i++;
            continue;
        }
        throw new EvalError('رمز مش مفهوم');
    }
    return tokens;
}

export function parseFormula(src        )       {
    const tokens = tokenize(src.replace(/^=/, ''));
    let at = 0;
    const peek = ()                    => tokens[at];
    const eat = (kind               , text         )        => {
        const token = tokens[at];
        if (!token || token.kind !== kind || (text !== undefined && token.text !== text)) {
            throw new EvalError('تركيبة المعادلة مش مفهومة');
        }
        at++;
        return token;
    };
    const isOp = (text        )          => {
        const token = tokens[at];
        return !!token && token.kind === 'op' && token.text === text;
    };

    const primary = ()       => {
        const token = peek();
        if (!token) throw new EvalError('المعادلة ناقصة');
        if (token.kind === 'num') {
            at++;
            return { type: 'number', value: Number(token.text) };
        }
        if (token.kind === 'str') {
            at++;
            return { type: 'string', value: token.text };
        }
        if (token.kind === 'punct' && token.text === '(') {
            at++;
            const inner = comparison();
            eat('punct', ')');
            return inner;
        }
        if (token.kind === 'ref') {
            at++;
            if (peek() && peek() .kind === 'punct' && peek() .text === ':') {
                at++;
                const second = eat('ref');
                const a = parseRef(token.text);
                const b = parseRef(second.text);
                if (!a || !b) {
                    if (/[[\]]/.test(token.text + second.text)) throw new ExternalReference(token.text + ':' + second.text);
                    throw new EvalError('مرجع خلية غير صالح');
                }
                return {
                    type: 'range',
                    sheet: a.sheet ?? b.sheet ?? null,
                    from: [a.row, a.col],
                    to: [b.row, b.col]
                };
            }
            const ref = parseRef(token.text);
            if (!ref) {
                if (/[[\]]/.test(token.text)) throw new ExternalReference(token.text);
                throw new EvalError('مرجع خلية غير صالح');
            }
            return { type: 'ref', sheet: ref.sheet, row: ref.row, col: ref.col };
        }
        if (token.kind === 'name') {
            const upper = token.text.toUpperCase();
            if (upper === 'TRUE' || upper === 'FALSE') {
                at++;
                return { type: 'bool', value: upper === 'TRUE' };
            }
            if (peek() && tokens[at + 1] && tokens[at + 1].kind === 'punct' && tokens[at + 1].text === '(') {
                at += 2;
                const args         = [];
                if (!(peek() && peek() .kind === 'punct' && peek() .text === ')')) {
                    args.push(comparison());
                    while (peek() && peek() .kind === 'punct' && peek() .text === ',') {
                        at++;
                        args.push(comparison());
                    }
                }
                eat('punct', ')');
                return { type: 'call', name: upper, args };
            }
            // A bare name is either a defined name (not supported) or a reference typed without a number.
            throw new UnsupportedFormula(`اسم معرّف: ${token.text}`);
        }
        throw new EvalError('المعادلة مش مفهومة');
    };

    const postfix = ()       => {
        let node = primary();
        while (peek() && peek() .kind === 'op' && peek() .text === '%') {
            at++;
            node = { type: 'percent', arg: node };
        }
        return node;
    };

    const unary = ()       => {
        if (isOp('-')) {
            at++;
            return { type: 'unary', op: '-', arg: unary() };
        }
        if (isOp('+')) {
            at++;
            return { type: 'unary', op: '+', arg: unary() };
        }
        return postfix();
    };

    const power = ()       => {
        const base = unary();
        if (isOp('^')) {
            at++;
            return { type: 'binary', op: '^', left: base, right: power() };
        }
        return base;
    };

    const term = ()       => {
        let node = power();
        while (isOp('*') || isOp('/')) {
            const op = tokens[at].text;
            at++;
            node = { type: 'binary', op, left: node, right: power() };
        }
        return node;
    };

    const additive = ()       => {
        let node = term();
        while (isOp('+') || isOp('-')) {
            const op = tokens[at].text;
            at++;
            node = { type: 'binary', op, left: node, right: term() };
        }
        return node;
    };

    const concatExpr = ()       => {
        let node = additive();
        while (isOp('&')) {
            at++;
            node = { type: 'binary', op: '&', left: node, right: additive() };
        }
        return node;
    };

    const comparison = ()       => {
        let node = concatExpr();
        while (isOp('=') || isOp('<>') || isOp('<') || isOp('>') || isOp('<=') || isOp('>=')) {
            const op = tokens[at].text;
            at++;
            node = { type: 'binary', op, left: node, right: concatExpr() };
        }
        return node;
    };

    const result = comparison();
    if (at !== tokens.length) throw new EvalError('المعادلة فيها زيادة');
    return result;
}

                                                     
                                         

                           
                                                                       
                         
  

function toNumber(value               )         {
    if (typeof value === 'number') return value;
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (value === null) return 0;
    if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed === '') return 0;
        const n = Number(trimmed);
        if (Number.isFinite(n)) return n;
        throw new EvalError('#VALUE!');
    }
    throw new EvalError('#VALUE!');
}

function flatten(value               )          {
    if (value && typeof value === 'object' && 'range' in value) return value.range.flat();
    return [value         ];
}

function numbersOf(args                   )           {
    const out           = [];
    for (const arg of args) {
        if (arg && typeof arg === 'object' && 'range' in arg) {
            for (const cell of arg.range.flat()) if (typeof cell === 'number') out.push(cell);
            continue;
        }
        if (typeof arg === 'number') out.push(arg);
        else if (typeof arg === 'boolean') out.push(arg ? 1 : 0);
    }
    return out;
}

function scalar(value               )        {
    if (value && typeof value === 'object' && 'range' in value) {
        const flat = value.range.flat();
        return flat.length === 1 ? flat[0] : (flat[0] ?? null);
    }
    return value         ;
}

function compare(op        , left       , right       )          {
    if (typeof left === 'number' && typeof right === 'number') {
        switch (op) {
            case '=':
                return left === right;
            case '<>':
                return left !== right;
            case '<':
                return left < right;
            case '>':
                return left > right;
            case '<=':
                return left <= right;
            default:
                return left >= right;
        }
    }
    const a = left === null ? '' : String(left);
    const b = right === null ? '' : String(right);
    switch (op) {
        case '=':
            return a === b;
        case '<>':
            return a !== b;
        case '<':
            return a < b;
        case '>':
            return a > b;
        case '<=':
            return a <= b;
        default:
            return a >= b;
    }
}

export function evaluate(node      , context             )                {
    switch (node.type) {
        case 'number':
            return node.value;
        case 'string':
            return node.value;
        case 'bool':
            return node.value;
        case 'ref':
            return context.getCell(node.sheet, node.row, node.col);
        case 'range': {
            const sheet = node.sheet ?? context.currentSheet;
            const [r1, c1] = node.from;
            const [r2, c2] = node.to;
            const rows            = [];
            for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) {
                const row          = [];
                for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) row.push(context.getCell(node.sheet ?? sheet, r, c));
                rows.push(row);
            }
            return { range: rows };
        }
        case 'unary': {
            const value = toNumber(scalar(evaluate(node.arg, context)));
            return node.op === '-' ? -value : value;
        }
        case 'percent':
            return toNumber(scalar(evaluate(node.arg, context))) / 100;
        case 'binary': {
            if (node.op === '&') {
                const left = scalar(evaluate(node.left, context));
                const right = scalar(evaluate(node.right, context));
                return `${left === null ? '' : left}${right === null ? '' : right}`;
            }
            if (['=', '<>', '<', '>', '<=', '>='].includes(node.op)) {
                return compare(node.op, scalar(evaluate(node.left, context)), scalar(evaluate(node.right, context)));
            }
            const left = toNumber(scalar(evaluate(node.left, context)));
            const right = toNumber(scalar(evaluate(node.right, context)));
            switch (node.op) {
                case '+':
                    return left + right;
                case '-':
                    return left - right;
                case '*':
                    return left * right;
                case '/':
                    if (right === 0) throw new EvalError('#DIV/0!');
                    return left / right;
                case '^':
                    return left ** right;
                default:
                    throw new EvalError('#VALUE!');
            }
        }
        case 'call':
            return callFunction(node, context);
        default:
            throw new EvalError('#VALUE!');
    }
}

function callFunction(node                                , context             )                {
    const name = node.name;
    if (!SUPPORTED_FUNCTIONS.includes(name)) throw new UnsupportedFormula(`دالة ${name}`);
    const raw = node.args.map((arg) => evaluate(arg, context));
    switch (name) {
        case 'SUM':
            return numbersOf(raw).reduce((a, b) => a + b, 0);
        case 'AVERAGE': {
            const numbers = numbersOf(raw);
            if (numbers.length === 0) throw new EvalError('#DIV/0!');
            return numbers.reduce((a, b) => a + b, 0) / numbers.length;
        }
        case 'MIN': {
            const numbers = numbersOf(raw);
            return numbers.length === 0 ? 0 : Math.min(...numbers);
        }
        case 'MAX': {
            const numbers = numbersOf(raw);
            return numbers.length === 0 ? 0 : Math.max(...numbers);
        }
        case 'COUNT':
            return numbersOf(raw).length;
        case 'COUNTA':
            return raw.reduce((count, arg) => count + flatten(arg).filter((value) => value !== null && value !== '').length, 0);
        case 'IF': {
            const condition = scalar(raw[0]);
            const truthy = typeof condition === 'boolean' ? condition : typeof condition === 'number' ? condition !== 0 : !!condition;
            if (truthy) return raw.length > 1 ? scalar(raw[1]) : true;
            return raw.length > 2 ? scalar(raw[2]) : false;
        }
        case 'ROUND': {
            const value = toNumber(scalar(raw[0]));
            const digits = raw.length > 1 ? toNumber(scalar(raw[1])) : 0;
            const factor = 10 ** digits;
            return Math.round(value * factor) / factor;
        }
        case 'ABS':
            return Math.abs(toNumber(scalar(raw[0])));
        case 'SQRT': {
            const value = toNumber(scalar(raw[0]));
            if (value < 0) throw new EvalError('#NUM!');
            return Math.sqrt(value);
        }
        case 'AND':
            return raw.every((arg) => flatten(arg).every((value) => (typeof value === 'boolean' ? value : toNumber(value) !== 0)));
        case 'OR':
            return raw.some((arg) => flatten(arg).some((value) => (typeof value === 'boolean' ? value : toNumber(value) !== 0)));
        case 'NOT':
            return !(typeof scalar(raw[0]) === 'boolean' ? scalar(raw[0]) : toNumber(scalar(raw[0])) !== 0);
        case 'CONCATENATE':
            return raw.map((arg) => flatten(arg).map((value) => (value === null ? '' : String(value))).join('')).join('');
        default:
            throw new UnsupportedFormula(`دالة ${name}`);
    }
}
