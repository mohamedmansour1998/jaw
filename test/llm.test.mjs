// طبقة الذكاء: المزوّد قابل للتبديل، والاحتياطي المحلي بيشتغل لما الشبكة أو المفتاح يقعوا.
import assert from 'node:assert/strict';
import { understand, askWithSources, localUnderstand, validateIntent, extractJson, complete, LlmError } from '../phone/llm.mjs';

// ---------- المحلي ----------
let r = localUnderstand('عنبر 1 نافق 7');
assert.equal(r.intent, 'log');
assert.deepEqual([r.values.house, r.values.field, r.values.amount], ['1', 'dead', 7]);
assert.match(r.reply, /تمام/);
r = localUnderstand('عنبر ٢ نافق ٥'); // أرقام عربية
assert.deepEqual([r.values.house, r.values.field, r.values.amount], ['2', 'dead', 5]);
r = localUnderstand('علف 120 كجم');
assert.deepEqual([r.values.house, r.values.field, r.values.amount], [null, 'feed', 120]);
r = localUnderstand('نافق 7 وعلف 100');
assert.equal(r.intent, 'unknown', 'أكتر من تسجيل = سؤال');
assert.match(r.reply, /أكتر من رقم|لوحده/);
r = localUnderstand('صورة الدورة');
assert.equal(r.intent, 'ask_cycle');

// ---------- التحقق من شكل الموديل ----------
assert.equal(validateIntent({ intent: 'log', values: { house: '1', field: 'dead', amount: 7 } }).intent, 'log');
assert.equal(validateIntent({ intent: 'log', values: { field: 'dead' } }), null, 'من غير رقم = مرفوض');
assert.equal(validateIntent({ intent: 'log', values: { field: 'weight', amount: 'كبير' } }), null);
assert.equal(validateIntent({ intent: 'hack', values: {} }), null);
assert.equal(validateIntent({ intent: 'chat', reply: 'أهلا' }).intent, 'chat');
assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });

// ---------- مفيش مفتاح = محلي ----------
let out = await understand({ text: 'عنبر 1 نافق 7' });
assert.equal(out.source, 'local');
assert.equal(out.reason, 'no-key');
assert.equal(out.intent, 'log');

// ---------- موديل شغال ----------
const geminiOk = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ candidates: [{ content: { parts: [{ text: '{"intent":"log","values":{"house":"1","field":"dead","amount":7},"reply":"هسجل 7 في عنبر 1. تمام؟"}' }] } }], usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 60 } })
});
out = await understand({ text: 'عنبر 1 نافق 7', apiKey: 'k', fetchImpl: geminiOk });
assert.equal(out.source, 'model');
assert.equal(out.usage.input, 900);
assert.equal(out.values.amount, 7);

// ---------- 429 → محلي ----------
const r429 = async () => ({ ok: false, status: 429, text: async () => 'rate' });
out = await understand({ text: 'عنبر 1 نافق 7', apiKey: 'k', fetchImpl: r429 });
assert.equal(out.source, 'local');
assert.equal(out.reason, 'rate');
assert.equal(out.intent, 'log', 'الاحتياطي لسه بيسجّل');

// ---------- مفتاح غلط ----------
const r401 = async () => ({ ok: false, status: 401, text: async () => 'nope' });
out = await understand({ text: 'عنبر 1 نافق 7', apiKey: 'k', fetchImpl: r401 });
assert.equal(out.reason, 'bad-key');

// ---------- شبكة واقعة ----------
const rDown = async () => { throw new Error('offline'); };
out = await understand({ text: 'صورة الدورة', apiKey: 'k', fetchImpl: rDown });
assert.equal(out.source, 'local');
assert.equal(out.intent, 'ask_cycle');

// ---------- رد مش JSON → محلي ----------
const rGarbage = async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'مش عارف' }] } }] }) });
out = await understand({ text: 'عنبر 1 نافق 7', apiKey: 'k', fetchImpl: rGarbage });
assert.equal(out.source, 'local');
assert.equal(out.reason, 'bad-json');

// ---------- بحث حقيقي: المصادر بترجع ----------
const grounded = async () => ({
    ok: true, status: 200,
    json: async () => ({
        candidates: [{
            content: { parts: [{ text: 'سعر العلف النهارده حوالي 18 جنيه للكيلو.' }] },
            groundingMetadata: { groundingChunks: [{ web: { title: 'بورصة الحبوب', uri: 'https://example.com/feed' } }, { web: { title: 'بدون رابط', uri: '' } }] }
        }],
        usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 90 }
    })
});
const g = await askWithSources({ question: 'سعر العلف النهارده كام؟', apiKey: 'k', fetchImpl: grounded });
assert.equal(g.sources.length, 1, 'مصدر واحد بس اللي ليه رابط');
assert.equal(g.sources[0].uri, 'https://example.com/feed');
assert.match(g.text, /جنيه/);

// من غير مفتاح: مفيش تخمين
await assert.rejects(() => askWithSources({ question: 'سعر العلف؟' }), (e) => e instanceof LlmError && e.kind === 'no-key');

// ---------- بروكسي/HTTP غلط ----------
const r500 = async () => ({ ok: false, status: 500, text: async () => 'boom' });
await assert.rejects(() => complete({ apiKey: 'k', provider: 'groq', system: 's', messages: [{ role: 'user', content: 'x' }], fetchImpl: r500 }), (e) => e.kind === 'http');

console.log('llm.test.mjs: كل الاختبارات نجحت');
