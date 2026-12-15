// Small XML reader, enough for the OOXML parts a spreadsheet needs. Deterministic, no DOM.
                                                                                                         

export class XmlError extends Error {}

const ENTITIES                         = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeEntities(s        )         {
    return s.replace(/&(#[xX]?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, body        ) => {
        if (body[0] === '#') {
            const hex = body[1] === 'x' || body[1] === 'X';
            const code = parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
            if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return whole;
            return String.fromCodePoint(code);
        }
        const named = ENTITIES[body];
        return named === undefined ? whole : named;
    });
}

function appendText(node         , raw        )       {
    if (raw.length > 0) node.text += decodeEntities(raw);
}

function findTagEnd(src        , from        )         {
    let quote = '';
    for (let i = from; i < src.length; i++) {
        const ch = src[i];
        if (quote) {
            if (ch === quote) quote = '';
            continue;
        }
        if (ch === '"' || ch === "'") {
            quote = ch;
            continue;
        }
        if (ch === '>') return i;
    }
    return -1;
}

const ATTR = /([^\s=/]+)\s*=\s*("([^"]*)"|'([^']*)')/g;

function parseOpenTag(body        )          {
    const trimmed = body.trim();
    const space = trimmed.search(/\s/);
    const name = space < 0 ? trimmed : trimmed.slice(0, space);
    if (!name) throw new XmlError('عنصر من غير اسم');
    const attrs                         = {};
    const rest = space < 0 ? '' : trimmed.slice(space);
    ATTR.lastIndex = 0;
    let m = ATTR.exec(rest);
    while (m) {
        attrs[m[1]] = decodeEntities(m[3] !== undefined ? m[3] : m[4]);
        m = ATTR.exec(rest);
    }
    return { name, attrs, children: [], text: '' };
}

export function parseXml(src        )          {
    const root          = { name: '#document', attrs: {}, children: [], text: '' };
    const stack            = [root];
    let i = 0;
    while (i < src.length) {
        const lt = src.indexOf('<', i);
        if (lt < 0) {
            appendText(stack[stack.length - 1], src.slice(i));
            break;
        }
        if (lt > i) appendText(stack[stack.length - 1], src.slice(i, lt));
        if (src.startsWith('<!--', lt)) {
            const end = src.indexOf('-->', lt + 4);
            if (end < 0) throw new XmlError('تعليق مش مغلق');
            i = end + 3;
            continue;
        }
        if (src.startsWith('<![CDATA[', lt)) {
            const end = src.indexOf(']]>', lt + 9);
            if (end < 0) throw new XmlError('CDATA مش مغلق');
            stack[stack.length - 1].text += src.slice(lt + 9, end);
            i = end + 3;
            continue;
        }
        if (src.startsWith('<?', lt) || src.startsWith('<!', lt)) {
            const end = src.indexOf('>', lt + 2);
            if (end < 0) throw new XmlError('تعريف مش مغلق');
            i = end + 1;
            continue;
        }
        const gt = findTagEnd(src, lt + 1);
        if (gt < 0) throw new XmlError('عنصر مش مغلق');
        let body = src.slice(lt + 1, gt);
        const selfClosing = body.endsWith('/');
        if (selfClosing) body = body.slice(0, -1);
        if (body.startsWith('/')) {
            const name = body.slice(1).trim();
            const top = stack.pop();
            if (!top || top.name !== name) throw new XmlError('إغلاق غير متوقع لعنصر');
            i = gt + 1;
            continue;
        }
        const node = parseOpenTag(body);
        stack[stack.length - 1].children.push(node);
        if (!selfClosing) stack.push(node);
        i = gt + 1;
    }
    if (stack.length !== 1) throw new XmlError('فيه عناصر مش مغلقة');
    return root;
}

export function childrenNamed(node         , name        )            {
    return node.children.filter((c) => c.name === name);
}

export function firstNamed(node         , name        )                      {
    return node.children.find((c) => c.name === name);
}

export function innerText(node         )         {
    let out = node.text;
    for (const child of node.children) out += innerText(child);
    return out;
}

export function walk(node         , visit                      )       {
    visit(node);
    for (const child of node.children) walk(child, visit);
}
