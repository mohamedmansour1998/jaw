// Minimal ZIP reader for local spreadsheets. No dependencies, no network: it reads the
// central directory and inflates entries with the platform's DecompressionStream.
                        
                 
                   
                           
                             
                        
  

                                                                

// Shared byte allowance for one file. The bound is enforced on bytes actually decoded,
// so a header that understates the real size cannot get past it.
                                           

export class ZipError extends Error {}

const EOCD_SIG = 0x06054b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;

export const MAX_ENTRIES = 4096;
export const MAX_ENTRY_BYTES = 48 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 96 * 1024 * 1024;

function u16(d            , o        )         {
    return d[o] | (d[o + 1] << 8);
}

function u32(d            , o        )         {
    return (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;
}

export function listEntries(data            )             {
    if (data.length < 22) throw new ZipError('الملف صغير أوي ومش ملف مضغوط صالح');
    let eocd = -1;
    const floor = Math.max(0, data.length - 66000);
    for (let i = data.length - 22; i >= floor; i--) {
        if (u32(data, i) === EOCD_SIG) {
            eocd = i;
            break;
        }
    }
    if (eocd < 0) throw new ZipError('مفيش فهرس مركزي في الملف المضغوط');
    const count = u16(data, eocd + 10);
    const cdOffset = u32(data, eocd + 16);
    if (count > MAX_ENTRIES) throw new ZipError('عدد العناصر جوه الملف أكبر من الحد المسموح');
    if (cdOffset >= data.length) throw new ZipError('فهرس الملف المضغوط خارج حدود الملف');
    const entries             = [];
    let p = cdOffset;
    let total = 0;
    for (let i = 0; i < count; i++) {
        if (p + 46 > data.length || u32(data, p) !== CENTRAL_SIG) throw new ZipError('فهرس الملف المضغوط تالف');
        const method = u16(data, p + 10);
        const compressedSize = u32(data, p + 20);
        const uncompressedSize = u32(data, p + 24);
        const nameLen = u16(data, p + 28);
        const extraLen = u16(data, p + 30);
        const commentLen = u16(data, p + 32);
        const localOffset = u32(data, p + 42);
        if (p + 46 + nameLen > data.length) throw new ZipError('اسم عنصر خارج حدود الملف');
        const name = new TextDecoder('utf-8').decode(data.subarray(p + 46, p + 46 + nameLen));
        if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) {
            throw new ZipError('الملف مضغوط بصيغة ZIP64 ودي مش مدعومة');
        }
        if (uncompressedSize > MAX_ENTRY_BYTES) throw new ZipError('عنصر واحد أكبر من الحد المسموح بعد فك الضغط');
        total += uncompressedSize;
        if (total > MAX_TOTAL_BYTES) throw new ZipError('الحجم الكلي بعد فك الضغط أكبر من الحد المسموح');
        entries.push({ name, method, compressedSize, uncompressedSize, localOffset });
        p += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
}

export function entryData(data            , entry          )             {
    const o = entry.localOffset;
    if (o + 30 > data.length || u32(data, o) !== LOCAL_SIG) throw new ZipError('رأس العنصر تالف');
    const start = o + 30 + u16(data, o + 26) + u16(data, o + 28);
    const end = start + entry.compressedSize;
    if (end > data.length) throw new ZipError('بيانات العنصر خارج حدود الملف');
    return data.subarray(start, end);
}

export async function defaultInflate(raw            )                      {
    const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Inflates while counting produced bytes, and stops the moment the cap is passed.
export async function inflateCapped(raw            , cap        )                      {
    const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = stream.getReader();
    const chunks               = [];
    let total = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            total += value.length;
            if (total > cap) {
                await reader.cancel();
                throw new ZipError('العنصر أكبر من الحد المسموح بعد فك الضغط');
            }
            chunks.push(value);
        }
    } finally {
        reader.releaseLock();
    }
    const out = new Uint8Array(total);
    let at = 0;
    for (const chunk of chunks) {
        out.set(chunk, at);
        at += chunk.length;
    }
    return out;
}

export async function readEntry(data            , entry          , inflate          = defaultInflate, budget         )                      {
    const raw = entryData(data, entry);
    const cap = budget ? Math.min(MAX_ENTRY_BYTES, Math.max(0, budget.remaining)) : MAX_ENTRY_BYTES;
    if (entry.uncompressedSize > cap) throw new ZipError('العنصر أكبر من الحد المسموح بعد فك الضغط');
    if (entry.method === 0) {
        if (raw.length > cap) throw new ZipError('العنصر أكبر من الحد المسموح بعد فك الضغط');
        if (budget) budget.remaining -= raw.length;
        return raw;
    }
    if (entry.method !== 8) throw new ZipError('طريقة ضغط غير مدعومة في الملف');
    let out            ;
    if (inflate === defaultInflate) {
        out = await inflateCapped(raw, cap);
    } else {
        try {
            out = await inflate(raw);
        } catch (error) {
            if (error instanceof ZipError) throw error;
            throw new ZipError('فك ضغط العنصر فشل');
        }
        if (out.length > cap) throw new ZipError('العنصر أكبر من الحد المسموح بعد فك الضغط');
    }
    if (budget) budget.remaining -= out.length;
    return out;
}

export async function readEntryText(data            , entry          , inflate          = defaultInflate, budget         )                  {
    return new TextDecoder('utf-8').decode(await readEntry(data, entry, inflate, budget));
}

export function findEntry(entries            , name        )                       {
    const lower = name.toLowerCase();
    return entries.find((e) => e.name.toLowerCase() === lower);
}
