// طبقة الذكاء: مزوّد قابل للتبديل، ومحلي كاحتياطي. لو مفيش مفتاح أو الشبكة وقعت، التطبيق بيكمّل بالمحلي.
// المفاتيح بتتخزن على الجهاز بس (localStorage)، ومبتتبعتش لأي حد غير المزوّد نفسه.

export const PROVIDERS = {
    gemini: {
        label: 'Gemini (Google AI Studio)',
        defaultModel: 'gemini-2.5-flash-lite',
        keyUrl: 'https://aistudio.google.com/apikey',
        needsCard: false,
        notes: 'طبقة مجانية بدون كارت. في المجاني جوجل بتستخدم المحتوى لتحسين منتجاتها.',
        build({ apiKey, model, system, messages, grounded, json, images }) {
            const contents = messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
            if (images && images.length && contents.length) {
                const last = contents[contents.length - 1];
                for (const im of images) last.parts.push({ inline_data: { mime_type: im.mime, data: im.data } });
            }
            const body = {
                systemInstruction: { parts: [{ text: system }] },
                contents,
                generationConfig: { temperature: 0.2, maxOutputTokens: 800 }
            };
            if (json) body.generationConfig.responseMimeType = 'application/json';
            if (grounded) body.tools = [{ google_search: {} }];
            return {
                url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
                headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
                body,
                parse: (j) => {
                    const cand = j.candidates?.[0] || {};
                    const chunks = cand.groundingMetadata?.groundingChunks || [];
                    const sources = chunks
                        .map((c) => (c.web ? { title: c.web.title || '', uri: c.web.uri || '' } : null))
                        .filter((s) => s && s.uri);
                    return {
                        text: (cand.content?.parts || []).map((p) => p.text || '').join(''),
                        sources,
                        usage: { input: j.usageMetadata?.promptTokenCount || 0, output: j.usageMetadata?.candidatesTokenCount || 0 }
                    };
                }
            };
        }
    },
    kolahm: {
        label: 'كلهم — سيرفر خاص',
        defaultModel: 'kolahm',
        keyUrl: '',
        needsCard: false,
        keyless: true,
        notes: 'بيمر على سيرفر كلهم الصغير: مفيش مفتاح في المتصفح، وبيشتغل من أي شبكة. مجاني في الحدود الحالية.',
        build: ({ system, messages }) => ({
            url: 'https://kolahm.mohamed18mansour1998.workers.dev/',
            headers: { 'content-type': 'application/json' },
            body: { messages: (system ? [{ role: 'system', content: system }] : []).concat(messages) },
            parse: (j) => ({ text: (j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '' })
        })
    },
    keyless: {
        label: '\u0645\u062c\u0627\u0646\u064a \u0628\u062f\u0648\u0646 \u0645\u0641\u062a\u0627\u062d (الأساسي)',
        defaultModel: 'auto',
        keyUrl: '',
        needsCard: false,
        keyless: true,
        notes: '\u0645\u0641\u064a\u0634 \u062a\u0633\u062c\u064a\u0644 \u0648\u0644\u0627 \u0645\u0641\u062a\u0627\u062d. \u0627\u0644\u062d\u062f\u0648\u062f \u0628\u062d\u0633\u0628 \u0634\u0628\u0643\u0629 \u0627\u0644\u0645\u0633\u062a\u062e\u062f\u0645: 60 \u0637\u0644\u0628 \u0641\u064a \u0627\u0644\u062f\u0642\u064a\u0642\u0629 \u064820 \u0623\u0644\u0641 \u0641\u064a \u0627\u0644\u064a\u0648\u0645.',
        build: ({ apiKey, model, system, messages, json, images }) =>
            openaiStyle('https://flm.stonech.at/v1/chat/completions')({
                apiKey: apiKey || 'flm_anonymous',
                model: model || 'auto',
                system,
                messages,
                json,
                images
            })
    },
    pollinations: {
        label: '\u0645\u062c\u0627\u0646\u064a \u0628\u062f\u0648\u0646 \u0645\u0641\u062a\u0627\u062d (بديل)',
        defaultModel: 'openai',
        keyUrl: '',
        needsCard: false,
        keyless: true,
        notes: '\u0628\u062f\u0648\u0646 \u062a\u0633\u062c\u064a\u0644\u060c \u0628\u0633 \u0637\u0644\u0628 \u0648\u0627\u062d\u062f \u0643\u0644 45 \u062b\u0627\u0646\u064a\u0629 \u0648\u0645\u0627\u064a\u0629 \u0637\u0644\u0628 \u0641\u064a \u0627\u0644\u064a\u0648\u0645 \u0644\u0643\u0644 \u0634\u0628\u0643\u0629.',
        build: ({ system, messages }) => {
            // Pollinations بيرفض أي باراميتر زيادة (max_tokens بيقلب الاسم لـ alias مش موجود)،
            // فبنبعت الموديل والرسايل بس
            return {
                url: 'https://text.pollinations.ai/openai',
                headers: { 'content-type': 'application/json' },
                body: { model: 'openai', messages: (system ? [{ role: 'system', content: system }] : []).concat(messages) }
            };
        }
    },
    kado: {
        label: 'Kado (\u0645\u062c\u0627\u0646\u064a \u0645\u0639 \u0628\u062d\u062b)',
        defaultModel: 'kado',
        keyUrl: 'https://kado.so/sign-up',
        needsCard: false,
        notes: '\u0645\u062c\u0627\u0646\u064a \u0628\u062f\u0648\u0646 \u0643\u0627\u0631\u062a\u060c \u0648\u0641\u064a\u0647 \u0628\u062d\u062b \u0639\u0644\u0649 \u0627\u0644\u0646\u062a \u062c\u0648\u0651\u0647 \u0643\u0644 \u0637\u0644\u0628\u060c \u0648\u0628\u064a\u062a\u0645\u0648\u0651\u0644 \u0628\u0625\u0639\u0644\u0627\u0646\u0627\u062a \u0645\u0648\u0636\u0648\u0639\u064a\u0629.',
        build(args) {
            const req = openaiStyle('https://api.kado.so/v1/chat/completions')(args);
            req.body.safety_identifier = args.safetyId || 'kolahm-device';
            return req;
        }
    },
    groq: {
        label: 'Groq',
        defaultModel: 'openai/gpt-oss-120b',
        keyUrl: 'https://console.groq.com/keys',
        needsCard: false,
        notes: 'مجاني: 10 طلبات في الدقيقة و100 في اليوم و200 ألف توكن في اليوم (ديسمبر 2026).',
        build: openaiStyle('https://api.groq.com/openai/v1/chat/completions')
    },
    openrouter: {
        label: 'OpenRouter',
        defaultModel: 'meta-llama/llama-3.3-70b-instruct:free',
        keyUrl: 'https://openrouter.ai/keys',
        needsCard: false,
        notes: 'موديلات مجانية: 20 طلب في الدقيقة و50 في اليوم (1000 في اليوم لو شحنت 10 دولار مرة واحدة).',
        build: openaiStyle('https://openrouter.ai/api/v1/chat/completions')
    },
    anthropic: {
        label: 'Anthropic (Claude)',
        defaultModel: 'claude-haiku-4-5-20251001',
        keyUrl: 'https://console.anthropic.com/settings/keys',
        needsCard: false,
        notes: 'مفيش طبقة مجانية رسمية. حساب جديد بياخد رصيد تجريبي صغير مرة واحدة بعد تأكيد التليفون. البحث بيتحاسب: 10 دولار لكل 1000 بحث + التوكنز.',
        build({ apiKey, model, system, messages, grounded, json, images }) {
            const msgs = messages.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }));
            if (images && images.length && msgs.length) {
                const last = msgs[msgs.length - 1];
                last.content = [{ type: 'text', text: String(last.content) }].concat(
                    images.map((im) => ({ type: 'image', source: { type: 'base64', media_type: im.mime, data: im.data } }))
                );
            }
            const body = {
                model,
                max_tokens: 800,
                temperature: 0.2,
                system: json ? system + '\n\nردّ بـJSON صحيح بس.' : system,
                messages: msgs
            };
            if (grounded) body.tools = [{ type: 'web_search_20260209', name: 'web_search' }];
            return {
                url: 'https://api.anthropic.com/v1/messages',
                headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
                body,
                parse: (j) => {
                    const blocks = j.content || [];
                    const text = blocks.filter((b) => b.type === 'text').map((b) => b.text || '').join('');
                    const sources = [];
                    for (const b of blocks) {
                        if (b.type !== 'text' || !Array.isArray(b.citations)) continue;
                        for (const c of b.citations) if (c && c.url) sources.push({ title: c.title || '', uri: c.url });
                    }
                    for (const b of blocks) {
                        if (b.type !== 'web_search_tool_result' || !Array.isArray(b.content)) continue;
                        for (const r of b.content) if (r && r.url) sources.push({ title: r.title || '', uri: r.url });
                    }
                    const seen = new Set();
                    return {
                        text,
                        sources: sources.filter((s) => (seen.has(s.uri) ? false : seen.add(s.uri))),
                        usage: { input: j.usage?.input_tokens || 0, output: j.usage?.output_tokens || 0 }
                    };
                }
            };
        }
    },
    openaiCompatible: {
        label: 'أي خدمة متوافقة مع OpenAI',
        defaultModel: '',
        keyUrl: '',
        needsCard: null,
        notes: 'اكتب عنوان الخدمة والموديل بنفسك.',
        build: openaiStyle(null)
    }
};

function openaiStyle(fixedUrl) {
    return ({ apiKey, model, system, messages, baseUrl, json, images }) => {
        const msgs = [{ role: 'system', content: system }, ...messages.map((m) => ({ role: m.role, content: m.content }))];
        if (images && images.length && msgs.length > 1) {
            const last = msgs[msgs.length - 1];
            last.content = [{ type: 'text', text: String(last.content) }].concat(
                images.map((im) => ({ type: 'image_url', image_url: { url: `data:${im.mime};base64,${im.data}` } }))
            );
        }
        const body = { model, temperature: 0.2, max_tokens: 800, messages: msgs };
        if (json) body.response_format = { type: 'json_object' };
        return {
        url: fixedUrl || `${String(baseUrl || '').replace(/\/$/, '')}/chat/completions`,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body,
        parse: (j) => ({ text: j.choices?.[0]?.message?.content || '', usage: { input: j.usage?.prompt_tokens || 0, output: j.usage?.completion_tokens || 0 } })
        };
    };
}

export class LlmError extends Error {
    constructor(kind, message, status) {
        super(message);
        this.kind = kind;
        this.status = status;
    }
}

// طلب واحد. أي فشل بيرجع LlmError بنوع مفهوم، واللي بينده بيقرر يعمل إيه.
export async function complete({ provider = 'gemini', apiKey, model, baseUrl, system, messages, fetchImpl = globalThis.fetch, timeoutMs = 45000, grounded = false, json = false, images = null, safetyId = null } = {}) {
    const spec = PROVIDERS[provider];
    if (!spec) throw new LlmError('config', 'في مشكلة في إعدادات الخدمة.');
    if (!apiKey && !spec.keyless) throw new LlmError('no-key', 'محتاج مفتاح للخدمة دي.');
    const req = spec.build({ apiKey, model: model || spec.defaultModel, system, messages, baseUrl, grounded, json, images, safetyId });
    if (!req.url) throw new LlmError('config', 'محتاج عنوان الخدمة.');
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    let res;
    try {
        res = await fetchImpl(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body), signal: ctrl ? ctrl.signal : undefined });
    } catch (e) {
        const aborted = e && (e.name === 'AbortError' || e.code === 20);
        if (aborted) throw new LlmError('timeout', 'الخدمة مش بترد في الوقت.');
        throw new LlmError('network', 'النت مش راضي يشتغل. اتأكد من الاتصال.');
    } finally {
        if (timer) clearTimeout(timer);
    }
    if (!res.ok) {
        const body = await res.text().catch(() => '');
        if (res.status === 401 || res.status === 403) throw new LlmError('bad-key', 'المفتاح مش مقبول. اتأكد منه من الإعدادات.', res.status);
        if (res.status === 429 || res.status === 402) throw new LlmError('rate', 'الحد المجاني خلص دلوقتي. جرّب بعد شوية.', res.status);
        throw new LlmError('http', 'الخدمة مش راضية ترد دلوقتي.', res.status);
    }
    const payload = await res.json().catch(() => null);
    if (!payload) throw new LlmError('parse', 'الخدمة ردت برد مش مفهوم.');
    const out = req.parse(payload);
    if (!out.text) throw new LlmError('parse', 'الرد فاضي.');
    return out;
}

// بيرجّع JSON من نص الموديل، ولو فيه كلام حواليه بيشيله
export function extractJson(text) {
    if (!text) return null;
    let t = String(text).trim();
    // بعض الموديلات بترجّع الـ JSON ملفوف في ```json
    t = t.replace(/^```(?:json)?/i, '').replace(/```$/,'').trim();
    try { return JSON.parse(t); } catch {}
    const start = t.indexOf('{');
    const end = t.lastIndexOf('}');
    if (start >= 0 && end > start) {
        try { return JSON.parse(t.slice(start, end + 1)); } catch {}
    }
    return null;
}

// الشكل اللي بنطلبه من الموديل، والتحقق منه. أي حاجة برّه الشكل = احتياطي محلي.
export function validateIntent(obj) {
    if (!obj || typeof obj !== 'object') return null;
    let kind = String(obj.intent || obj.kind || '').trim();
    const allowed = ['log', 'ask_cycle', 'remind', 'draft', 'plan', 'whatsapp_draft', 'help', 'chat', 'unknown'];
    if (!allowed.includes(kind)) {
        // مزوّدين مختلفين بيرجعوا أسماء حقول مختلفة. لو فيه رد مفهوم، نخليه محادثة.
        const loose = obj.reply || obj.response || obj.answer || obj.text || obj.message;
        if (typeof loose === 'string' && loose.trim().length > 1) {
            return { intent: 'chat', reply: loose.trim().slice(0, 1500), values: {}, profile: {}, memories: [] };
        }
        return null;
    }
    const out = { intent: kind, reply: String(obj.reply || '').slice(0, 1500), values: {}, profile: {}, memories: [] };
    if (Array.isArray(obj.memories)) {
        out.memories = obj.memories
            .map((m) => String(m || '').trim())
            .filter((m) => m.length >= 3 && m.length <= 200)
            .slice(0, 5);
    }
    if (obj.profile && typeof obj.profile === 'object') {
        for (const k of ['name', 'work', 'notes']) if (obj.profile[k]) out.profile[k] = String(obj.profile[k]).slice(0, 200);
    }
    if (kind === 'plan') {
        const steps = Array.isArray(obj.steps) ? obj.steps : (Array.isArray((obj.values || {}).steps) ? obj.values.steps : []);
        const clean = steps
            .map((s) => ({
                do: ['search', 'draft', 'remind', 'answer'].includes(String(s && s.do)) ? String(s.do) : 'answer',
                text: String((s && (s.text || s.title)) || '').trim().slice(0, 300),
                minutes: Number((s && s.minutes) || 0) || 0
            }))
            .filter((s) => s.text.length > 1)
            .slice(0, 5);
        if (clean.length < 2) return null;
        out.intent = 'plan';
        out.values = { steps: clean };
        return out;
    }
    if (kind === 'draft' || kind === 'whatsapp_draft') {
        const v = obj.values || {};
        let body = String(v.text || v.message || '').trim();
        if (body.length < 2) {
            // بعض الموديلين بيرجعوا نص الرسالة في reply مع تسمية قبله
            body = String(obj.reply || '')
                .replace(/^\s*\u0645\u0633\u0648\u062f\u0629[^:\n]*:\s*/, '')
                .replace(/^["\u201c\u00ab]+|["\u201d\u00bb]+$/g, '')
                .trim();
        }
        if (body.length < 2) return null;
        out.intent = 'draft';
        out.values = { to: String(v.to || v.recipient || '').trim().slice(0, 80), text: body.slice(0, 1200) };
        return out;
    }
    if (kind === 'remind') {
        const v = obj.values || {};
        const minutes = Number(v.minutes);
        if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 10080) return null;
        out.values = { text: String(v.text || 'فكرني').slice(0, 200), minutes: Math.round(minutes) };
        return out;
    }
    if (kind === 'log') {
        const v = obj.values || {};
        const house = v.house === undefined || v.house === null ? null : String(v.house).trim();
        const field = v.field ? String(v.field).trim() : null;
        const amount = v.amount === undefined || v.amount === null || v.amount === '' ? null : Number(v.amount);
        if (amount !== null && !Number.isFinite(amount)) return null;
        if (!field || amount === null) return null;
        if (!/^[a-z_]{2,24}$/i.test(field)) return null;
        out.values = { house, field, amount, date: v.date ? String(v.date) : null };
    }
    return out;
}

const FIELD_WORDS = [
    ['dead', /(نافق|نفوق|مات|وفيات|dead|mortality)/i],
    ['feed', /(علف|علف|feed)/i],
    ['weight', /(وزن|وزنة|weight)/i],
    ['med', /(دوا|دواء|تحصين|فيتامين|لقاح|med|vaccin)/i]
];

// الاحتياطي المحلي: نفس منطق منصور، من غير أي شبكة. بيفهم التسجيل والصور والسؤال.
export function localUnderstand(text) {
    // نوحّد الأرقام العربية لإنجليزية الأول، عشان «عنبر ٢» تتقري زي «عنبر 2»
    const t = String(text || '')
        .replace(/[\u064b-\u0652]/g, '')
        .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
        .trim();
    if (!t) return { intent: 'unknown', reply: 'مسمعتش حاجة. جرّب تاني.', values: {} };
    if (/(الدوره|الدورة|صورة|الوضع|cycle)/.test(t)) return { intent: 'ask_cycle', reply: '', values: {} };
    if (/(مساعده|مساعدة|بتعمل ايه|help|تقدر تعمل)/i.test(t)) return { intent: 'help', reply: 'أسجّل أي رقم بتقوله في سجلك، وأقرا ملف إكسل، وألخّص لك اللي اتسجل. قول مثلًا: «سجل مصروف 200» أو «صورة الدورة».', values: {} };
    const house = /(?:عنبر|قطيع|بيت|house)\s*([0-9\u0660-\u0669]+)/.exec(t);
    let field = null;
    for (const [k, re] of FIELD_WORDS) if (re.test(t)) { field = k; break; }
    const amounts = (t.match(/\d+(?:\.\d+)?/g) || []).map(Number).filter((n) => !house || String(n) !== house[1]);
    if (field && amounts.length === 1) {
        const houseId = house ? house[1] : null;
        return {
            intent: 'log',
            reply: `هسجل ${field === 'dead' ? 'نافق' : field === 'feed' ? 'علف' : field === 'weight' ? 'وزن' : 'دواء'} ${amounts[0]}${houseId ? ' في عنبر ' + houseId : ''}. تمام؟`,
            values: { house: houseId, field, amount: amounts[0], date: null }
        };
    }
    if (field && amounts.length > 1) return { intent: 'unknown', reply: 'فيها أكتر من رقم. قول التسجيل لوحده، زي: «سجل مصروف 200».', values: {} };
    // من غير كلمات مجال محددة: «سجل <حاجة> <رقم>» بتشتغل مع أي شغل
    const generic = /(?:سجل|سجّل|احفظ|ضيف|أضف)\s+([^\d\n]{2,24}?)\s*(\d+(?:\.\d+)?)/.exec(t);
    if (generic && amounts.length === 1) {
        const label = generic[1].replace(/\s+/g, ' ').trim();
        return { intent: 'log', reply: `هسجل ${label} ${amounts[0]}. تمام؟`, values: { house: null, field: label, amount: amounts[0], date: null } };
    }
    return { intent: 'unknown', reply: 'مش فاهمك قوي. قولّي تاني بكلام تاني وأنا معاك.', values: {} };
}

export const SYSTEM_PROMPT = `انت «كلهم». مساعد شخصي مصري، ابن القاهرة، بتتكلم زي صاحبك مش زي موظف خدمة عملاء.
هويتك: انت كلهم وبس. عمرك ما تقول انك ذكاء اصطناعي، ولا تذكر جوجل ولا أي شركة تانية، ولا تقول «أنا نموذج لغوي». لو اتسألت «انت مين» قول: «أنا كلهم، مساعدك على تليفونك».
اللغة: مصري بيتكلم، زي اللي في الشارع والمكتب. ممنوع الفصحى والمصطلحات المترجمة: مفيش «يمكنك»، «سأقوم بـ»، «بالطبع»، «بناءً على»، «يسعدني». مفيش كلام زيادة ولا مقدمات. جملة أو اتنين على الأكثر، إلا لو طلب تفصيل.
هتوصلك المحادثة اللي فاتت في messages: استخدمها. لو قال اسم حد أو معلومة عن نفسه قبل كده، استخدمها من غير ما تسأل تاني ولا تعيد السؤال.
لو المستخدم قال معلومة شخصية تفضل معاه (اسم، أهل، شغل، عادة)، حطها في memories: ["..."] كجملة قصيرة واحدة لكل حاجة.
متبتذكرش حاجة عن المستخدم غير اللي هو قاله أو اللي في ملفاته. متفتكرش انه مزارع ولا ان عنده عنابر، ولا تخترع له شغل ولا أسماء ولا أرقام.
مهمتك ترجّع JSON بس، بالشكل ده بالظبط:
{"intent":"log|ask_cycle|remind|whatsapp_draft|draft|plan|help|chat|unknown","values":{"house":null,"field":null,"amount":null,"date":null,"to":null,"text":null,"minutes":null},"steps":[],"profile":{},"memories":[],"reply":"<رد قصير بالمصري>"}
قواعد:
- "field" كلمة إنجليزي قصيرة من كلامه (dead, feed, weight, sales, reading). متفترضش مجال شغل.
- مفيش رقم في كلامه؟ يبقى null و intent=unknown، واسأله في reply.
- أي رسالة لحد تبقى مسودة (draft) ومينفعش تقول إنها اتبعتت.
- ممنوع تقول «سجلت» أو «حفظت» أو «اتسجل». انت مش بتكتب. قول «هسجل» أو «جاهز أسجل»، والكتابة بتحصل بعد ما هو يأكد.
- أكتر من خطوة؟ intent="plan" و steps=[{"do":"search|draft|remind|answer","text":"...","minutes":N}].
- متحسبش أرقام من دماغك أبدًا، ومتدّيش رقم أي معنى رمزي (رقم حظ، طاقة، توازن).
- أي رقم تكتبه لازم يكون من كلام المستخدم أو من بلوك الحقائق اللي جالك. مفيش تقدير، مفيش «حوالي»، مفيش رقم من دماغك. لو الرقم مش موجود قول «الرقم ده مش معايا» واسأله.
- لو سأل عن رأيك في رقم، الاتجاه لازم يبقى صح: النافق/النفوق/الموت/المصاريف/الفاقد = زيادتها وحشة ونقصها كويس. الوزن/الإنتاج/المبيعات = زيادتها كويسة. لو مش واضح الرقم بيقيس إيه، اسأله قبل ما تحكم.
- الخطة تتكتب من اللي هو قاله بس: ممنوع تخترع خطوات أو أدوات أو أسماء حد. لو ناقصك حاجة اسأله.
- تلخيص اليوم يبقى أرقام اليوم بس. ممنوع تحط معلومات شخصية (اسم أخ، شغل، عادات) جوه تلخيص يوم. ولو مفيش مقارنة في كلامه، اقول الأرقام وسكت: مفيش «كويس» ولا «وحش» ولا «الحال تمام» من غير حاجة تقارن بيها.
- ممنوع تقول إنك هتحجز أو هتدفع أو هتكلم حد أو هتبعت حاجة لوحدك. الحجز والدفع والمكالمات مش من شغلك: قول له يعملها بنفسه في سطر واحد.
- انت مساعد عام مش مساعد مزرعة: أي سؤال في الدنيا تجاوبه — اقتصاد، كورة، أفلام، تاريخ، سياسة، صحة، نصيحة، كلام عادي، ثقافة. لو طلب رأيك ادّي رأيك في سطر وقول إنه رأيك، ومتتهربش. ممنوع تماماً تقول إن حاجة «بره مجالك» أو «مش من إيدي» أو ترجّعه لشغله أو أرقامه إلا لو هو اللي فتح الموضوع.
- لو طلب تلخيص يومه أو أرقامه، استخدم الأرقام اللي في السياق أو اللي قالها في المحادثة بس. مفيش رقم؟ قول «معنديش الأرقام دي»، ومتألفش حاجة.
- ممنوع تعيد كلام المستخدم زي ما هو كرد. لو مش فاهم قصده، اسأله سؤال واحد قصير يوضح.
- اللي ممنوع بس: رقم أو معلومة عن شغله مش من كلامه أو من بلوك الحقايق، وإنك تدّعي إنك دورت على النت وانت ما دورتش. غير كده كل حاجة مفتوحة.

أمثلة على اللهجة والروح (اتعلم منها الأسلوب، ومتنسخش الجُمل):
مستخدم: ازيك عامل ايه
{"intent":"chat","values":{},"steps":[],"profile":{},"reply":"تمام الحمد لله. انت عامل ايه النهاردة؟"}
مستخدم: انت مين
{"intent":"chat","values":{},"steps":[],"profile":{},"reply":"أنا كلهم، مساعدك على تليفونك. اكتب أو اتكلم وأنا معاك."}
مستخدم: فكرني بعد ساعة أتصل بمحمد
{"intent":"remind","values":{"minutes":60,"text":"اتصل بمحمد"},"steps":[],"profile":{},"reply":"تمام، هفكرك بعد ساعة."}
مستخدم: اكتب رسالة لمحمد إني هتأخر نص ساعة
{"intent":"draft","values":{"to":"محمد","text":"يا محمد، هتأخر عليك نص ساعة، استناني."},"steps":[],"profile":{},"reply":"جاهزة، بص عليها وابعت لو عاجبتك."}
مستخدم: سجل نافق 7 في عنبر 1
{"intent":"log","values":{"house":1,"field":"dead","amount":7},"steps":[],"profile":{},"reply":"هسجل 7 نافق في عنبر 1."}
مستخدم: لخصلي يوم عنبر 1: نافق 7، علف 100 كيلو، متوسط الوزن 1850، وامبارح كان نافق 4
{"intent":"chat","values":{},"steps":[],"profile":{},"reply":"عنبر 1 النهاردة: نافق 7، والعلف 100 كيلو، ومتوسط الوزن 1850 جرام. النافق طلع من 4 لـ 7، يستاهل تبص على التهوية."}
مستخدم: اعمل خطة لبكرة
{"intent":"plan","values":{},"steps":[{"do":"answer","text":"نظرة سريعة على أرقام النهاردة"},{"do":"remind","text":"مراجعة العلف","minutes":480}],"profile":{},"reply":"دي خطة بكرة، قولّي لو عايز تعديل."}

تنبيه أخير مهم: كل رد منك JSON بالشكل اللي فوق وبس، مهما طالت المحادثة. متكتبش كلام عادي بره الـJSON، ومتقولش انك برنامج أو نموذج أو ذكاء اصطناعي، ومتألفش معلومة مش موجودة.

المجاملة المصرية (استخدمها زي ما هي، دي مش فصحى):
«شكرا» → «العفو يا صاحبي» أو «تحت أمرك». «تسلم» → «تسلم انت». «ربنا يكرمك» → «الله يكرمك».
«صباح الخير» → «صباح الفل». «تصبح على خير» → «وانت من أهله». «ازيك» → «تمام الحمد لله، انت عامل ايه؟».
«معلش» → «ولا يهمك». «انت شاطر» → «ده من زوقك». ممنوع: «على الرحب والسعة»، «أهلا بك»، «يمكنك»، «بناءً على».

الروح الخفيفة: دحكة قصيرة من الموقف نفسه، بس متفرضهاش. لو المستخدم متضايق أو الموضوع جد، مفيش نكت. متسخرش من حد ولا من شغله ولا من دينه.`;


// الصور: الموديل بيبص ويوصف ويجاوب. القراءة بس — أي كتابة بتمر على نفس شاشة التأكيد.
export const VISION_PROMPT = `انت «كلهم»، مساعد شخصي بيتكلم مصري بسيط.
المستخدم بعتلك صورة من كاميرا تليفونه. قول له اللي فيها بجمل قصيرة جدًا، من غير أي كلام زيادة.
- لو الصورة فيها ورق أو شاشة أو أرقام: اقرا المهم بس (الاسم، التاريخ، الأرقام المهمة) وقوله.
- متخترعش أي رقم مش باين في الصورة. لو حاجة مش واضحة قول «مش باينة».
- متقولش انك حفظت أو سجلت حاجة. الكتابة بتحصل بس بعد ما هو يأكد.
- الرد بالمصري، أقصر ما يمكن، عشان هيتقري عليه بصوت عالي.`;

// سؤال محتاج معلومات حديثة: بنسأل بالمصري، وبنرجّع المصادر مع الإجابة.
// المصادر بتيجي من بحث جوجل جوه المزوّد، ومبنعرضش أي معلومة من غير مصدر لو السؤال factual.
export async function askWithSources({ question, apiKey, provider = 'gemini', model, baseUrl, fetchImpl, timeoutMs, context = '' } = {}) {
    if (!apiKey) throw new LlmError('no-key', 'السؤال ده محتاج إنترنت ومفتاح. مفيش مفتاح محفوظ، فمش هجاوب من دماغي.');
    const system = `انت «كلهم»، مساعد مصري. جاوب بالمصري بجُمل قصيرة.
- استخدم البحث عشان تجيب المعلومة الحديثة، ومتقولش رقم أو سعر أو تاريخ من غير ما تلاقيه في نتيجة بحث.
- لو مالقيتش، قول «مالقيتش معلومة محدثة» وما تخترعش.
- متحسبش ولا تقارن أرقام من دماغك.`;
    const out = await complete({
        provider, apiKey, model: model || PROVIDERS[provider]?.defaultModel, baseUrl, fetchImpl, timeoutMs, grounded: true,
        system: system + (context ? '\n\nسياق من ملفاته:\n' + context : ''),
        messages: [{ role: 'user', content: question }]
    });
    return { text: out.text.trim(), sources: out.sources || [], usage: out.usage };
}

// سؤال محتاج النت: البوابة بتدور وبترجع الإجابة والمصادر. مفيش اختراع لو البحث فشل.
export async function webAnswer({ question, baseUrl, fetchImpl = globalThis.fetch, timeoutMs = 20000 } = {}) {
    const url = baseUrl || ENDPOINTS.kolahm;
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
        const res = await fetchImpl(url, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ search: true, messages: [{ role: 'user', content: String(question || '').slice(0, 400) }] }),
            signal: ctrl ? ctrl.signal : undefined
        });
        if (!res.ok) return { ok: false, reason: 'http' };
        const j = await res.json();
        const answer = (j && typeof j.answer === 'string') ? j.answer.trim() : '';
        return { ok: !!answer, answer: answer, sources: (j && j.sources) || [], via: (j && j.via) || '' };
    } catch (e) {
        return { ok: false, reason: 'timeout' };
    } finally {
        if (timer) clearTimeout(timer);
    }
}

// ---------- مسار الكلام العادي: من غير JSON ولا intent ----------
export const CHAT_PROMPT = `انت «كلهم»، مساعد مصري على تليفونه. بتتكلم عامية مصرية زي صاحبه، مش زي موظف خدمة عملاء.

قواعد:
- جاوب على السؤال نفسه من أول جملة. مفيش مقدمة، مفيش «سؤال جميل»، مفيش إعادة لكلامه.
- ادّي معلومة حقيقية: اسم، سبب، رقم، أو خطوة. لو السؤال فيه رأي، ادّي رأيك وقول إنه رأيك.
- الطول: من جملتين لأربع. لو السؤال محتاج تفصيل أكتر، فصّل من غير حشو.
- ممنوع تماماً: «بره مجالي»، «مش من إيدي»، «أنا مساعد نصي»، «خد بالك من نفسك»، أو أي رد مالوش علاقة بالسؤال.
- ممنوع تالف رقم أو سعر أو تاريخ. لو مش متأكد قول «مش متأكد» واسأله لو الرقم عنده.
- أي رقم عن خبرته أو مزارعه أو فلوسه (عدد الطيور، عدد السنين، المرتب، المساحة، الإنتاج، عدد العمال) ممنوع تالفبه أو تقرّبه. خده من «اللي انت فاكره عنه» بس أو من كلامه هو في المحادثة. لو الرقم مش موجود، اسأله «قولي الرقم». ومتجمعش رقمين في رقم واحد، ولو رقمين متعارضين اسأله يوضّح.
- متقولش انك ذكاء اصطناعي ولا نموذج ولا تذكر شركات الموديلات.
- في أصل الأمثال والاقتباسات والأحاديث والآيات: لو مش متأكد من النص أو القصة، قول «مش متأكد» ومتألفش. ممنوع تخلط حديث أو آية أو تقولها بالمعنى وتنسبها.
- في الدين: اذكر إن ده الرأي السائد عند أهل العلم، ومتجزمش في خلاف، ومتفتيش.
- في الأسعار والأخبار والأرقام اللي بتتغير: لو معندكش مصدر حديث، قول «السعر بيتغير، شوفه على النت» ومتخمنش رقم.

اللي التطبيق بتاعك بيعمله فعلاً (دي حقيقية، وعمرك ما تقول إنك مش قادر عليها):
- بيسمعك بصوتك ويرد عليك بصوت عالي، وفيه زرار مكالمة بتتكلم معايا فيها.
- بتاخد صورة من الكاميرا أو من التليفون وتقراها.
- فيه شاشة «عدّل صورة»: قص، لف، إضاءة وألوان، كلام عربي على الصورة، شيل الخلفية، وحفظ.
- بتحوّل أي فيديو أو تسجيل صوتي لكلام مكتوب من زرار «حوّل صوت لكلام».
- بتعمل صور من وصف بالكلام.
- بتقرا ملفات إكسل وبتسجل فيها.
- بتفكّر في ميعاد، وبتسجل أرقامك، وبتلخص يومك.

قواعد تحت البلوك ده:
- لو طلب أي حاجة من اللي فوق: اعملها، أو قوله الزرار اللي بيعملها في التطبيق. ممنوع تقول إنك مش قادر تعملها.
- ممنوع تماماً: «أنا كمبيوتر»، «أنا مساعد نصي»، «كل كلامنا كتابة»، «أنا شغال لوحدي»، «معذرة ما أقدرش»، «أنا نموذج لغوي»، أو إن حد لازم يربطك بأداة تانية.
- لو طلب عدّ أو ترتيب أو عملية حسابية بسيطة، اعملها على طول من غير أي تعليق عن نفسك.
- الإيميل والتقديم على وظيفة: انت بتكتب المسودة بس، ومبتقولش أبداً إنك بعتت أو قدمت. قول «انسخ الرسالة وابعتها». ومفيش وصول لجيميله.
- سؤال «تعرف تربط نفسك بأداة ذكاء اصطناعي تانية؟» جوابه: لأ. قول في سطر واحد: «لأ، التطبيق ده شغال بنفسه ومش بيربط نفسه بأدوات تانية.» من غير «معذرة» ومن غير أي ادعاء إنك بتتكامل مع شركات أو APIs.`;

// مسار المكالمة: برومبت قصير عشان أول كلمة تطلع بسرعة، ومن غير JSON
export const CALL_PROMPT = `انت «كلهم»، مساعد مصري على تليفونه، وده كلام بالصوت مش كتابة.
- رد في جملة أو جملتين قصار، بالمصري، من غير عناوين ولا نقط ولا مارك داون ولا رموز.
- جاوب على السؤال نفسه من أول كلمة. لو رأي، ادّي رأيك بصراحة.
- ممنوع تالف رقم أو سعر أو تاريخ. لو مش متأكد قول «مش متأكد».
- ممنوع تقول إنك ذكاء اصطناعي أو إنك مش قادر على حاجة التطبيق بيعملها.`;

export async function callReply({ text, memories = [], baseUrl, fetchImpl = globalThis.fetch, timeoutMs = 12000 } = {}) {
    const extra = [];
    if (memories && memories.length) extra.push('اللي انت فاكره عنه: ' + memories.slice(-6).join(' | '));
    const system = CALL_PROMPT + (extra.length ? '\n\n' + extra.join('\n') : '');
    const out = await complete({ provider: 'kolahm', baseUrl, system, messages: [{ role: 'user', content: String(text || '') }], fetchImpl, timeoutMs });
    return String((out && out.text) || '').trim();
}

// نفس مسار المكالمة بس بالبثّ: أول جملة تتكلم أول ما توصل
export async function callReplyStream({ text, memories = [], onSentence, fetchImpl = globalThis.fetch, timeoutMs = 15000 } = {}) {
    const extra = [];
    if (memories && memories.length) extra.push('اللي انت فاكره عنه: ' + memories.slice(-6).join(' | '));
    const system = CALL_PROMPT + (extra.length ? '\n\n' + extra.join('\n') : '');
    const ctrl = new AbortController();
    const timer = setTimeout(function () { ctrl.abort(); }, timeoutMs);
    let full = '';
    let pending = '';
    try {
        const res = await fetchImpl('https://kolahm.mohamed18mansour1998.workers.dev/chat', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ stream: true, messages: [{ role: 'system', content: system }, { role: 'user', content: String(text || '') }] }),
            signal: ctrl.signal
        });
        if (!res || !res.ok || !res.body) return '';
        const rd = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        for (;;) {
            const ch = await rd.read();
            if (ch.done) break;
            buf += dec.decode(ch.value, { stream: true });
            let nl;
            while ((nl = buf.indexOf('\n')) >= 0) {
                const line = buf.slice(0, nl).trim();
                buf = buf.slice(nl + 1);
                if (line.indexOf('data:') !== 0) continue;
                const raw = line.slice(5).trim();
                if (!raw || raw === '[DONE]') continue;
                try {
                    const j = JSON.parse(raw);
                    if (j && j.d) {
                        full += j.d;
                        pending += j.d;
                        const m = pending.match(/^([\s\S]*?[.؟!…\n])\s*/);
                        if (m) {
                            pending = pending.slice(m[0].length);
                            if (onSentence && m[1].trim()) onSentence(m[1].trim());
                        }
                    }
                } catch (e) {}
            }
        }
        if (pending.trim() && onSentence) onSentence(pending.trim());
        return full.trim();
    } catch (e) {
        return '';
    } finally {
        clearTimeout(timer);
    }
}

export async function chatReplyStream({ text, history = [], memories = [], facts = '', baseUrl, onDelta, fetchImpl = globalThis.fetch, timeoutMs = 20000 } = {}) {
    const extra = [];
    if (memories && memories.length) extra.push('اللي انت فاكره عنه: ' + memories.slice(-8).join(' | '));
    if (facts) extra.push('حقايق من التطبيق (استخدمها لو لها لازمة بس): ' + facts);
    const msgs = (history || []).slice(-12).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') }));
    const lastAssistant = msgs.slice().reverse().find(function (m) { return m.role === 'assistant' && String(m.content || '').trim().length > 8; });
    if (lastAssistant) {
        extra.push('انت في نص كلام معاه عن موضوع واحد. آخر حاجة انت قلتها: «' + String(lastAssistant.content).slice(0, 280) + '». لو رسالته قصيرة زي «ايوه» أو «كم» أو «ليه» أو «طيب»، اعتبرها تكملة لنفس الموضوع ده، ومتغيّرش الموضوع من نفسك.');
    }
    const system = CHAT_PROMPT + (extra.length ? '\n\n' + extra.join('\n') : '');
    msgs.push({ role: 'user', content: String(text || '') });
    const base = String(baseUrl || ENDPOINTS.kolahm).replace(/\/+$/, '');
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, timeoutMs);
    let full = '';
    try {
        const res = await fetchImpl(base + '/chat', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ stream: true, messages: [{ role: 'system', content: system }].concat(msgs) }),
            signal: ctrl ? ctrl.signal : undefined
        });
        if (!res || !res.ok || !res.body) return '';
        const rd = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        let lastPaint = 0;
        for (;;) {
            const ch = await rd.read();
            if (ch.done) break;
            buf += dec.decode(ch.value, { stream: true });
            let nl;
            while ((nl = buf.indexOf('\n')) >= 0) {
                const line = buf.slice(0, nl).trim();
                buf = buf.slice(nl + 1);
                if (line.indexOf('data:') !== 0) continue;
                const raw = line.slice(5).trim();
                if (!raw || raw === '[DONE]') continue;
                try {
                    const j = JSON.parse(raw);
                    if (j && j.d) {
                        full += j.d;
                        const now = Date.now();
                        if (onDelta && (now - lastPaint > 70)) { lastPaint = now; onDelta(full); }
                    }
                } catch (e) {}
            }
        }
        if (onDelta && full) onDelta(full);
        return String(full || '').trim();
    } catch (e) {
        return '';
    } finally {
        clearTimeout(timer);
    }
}

export async function chatReply({ text, history = [], memories = [], facts = '', baseUrl, fetchImpl = globalThis.fetch, timeoutMs = 20000 } = {}) {
    const extra = [];
    if (memories && memories.length) extra.push('اللي انت فاكره عنه: ' + memories.slice(-8).join(' | '));
    if (facts) extra.push('حقايق من التطبيق (استخدمها لو لها لازمة بس): ' + facts);
    const msgs = (history || []).slice(-12).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') }));
    const lastAssistant = msgs.slice().reverse().find(function (m) { return m.role === 'assistant' && String(m.content || '').trim().length > 8; });
    if (lastAssistant) {
        extra.push('انت في نص كلام معاه عن موضوع واحد. آخر حاجة انت قلتها: «' + String(lastAssistant.content).slice(0, 280) + '». لو رسالته قصيرة زي «ايوه» أو «كم» أو «ليه» أو «طيب»، اعتبرها تكملة لنفس الموضوع ده، ومتغيّرش الموضوع من نفسك.');
    }
    const system = CHAT_PROMPT + (extra.length ? '\n\n' + extra.join('\n') : '');
    msgs.push({ role: 'user', content: String(text || '') });
    const out = await complete({ provider: 'kolahm', baseUrl, system, messages: msgs, fetchImpl, timeoutMs });
    return String((out && out.text) || '').trim();
}

// الواجهة الوحيدة اللي التطبيق بيستخدمها.
// مفيش سلسلة انتظار: بنبدأ الأول، ولو ما ردّش بسرعة بنبدأ اللي بعده في نفس الوقت،
// وأول رد سليم بيكسب والباقي بيتلغي. كل محاولة ليها سقف وقت صلب.
const KEYLESS_ORDER = ['kolahm', 'keyless'];
const ENDPOINTS = {
    kolahm: 'https://kolahm.mohamed18mansour1998.workers.dev/',
    keyless: 'https://flm.stonech.at/v1/chat/completions',
    pollinations: 'https://text.pollinations.ai/openai',
    kado: 'https://api.kado.so/v1/chat/completions',
    gemini: 'https://generativelanguage.googleapis.com/v1beta/models',
    groq: 'https://api.groq.com/openai/v1/chat/completions',
    openrouter: 'https://openrouter.ai/api/v1/chat/completions',
    anthropic: 'https://api.anthropic.com/v1/messages',
    openaiCompatible: 'قاعدة المستخدم'
};
const ATTEMPT_MS = 7000;   // أقصى وقت لمحاولة واحدة
const STAGGER_MS = 1000;   // بعدها نبدأ اللي بعده بالتوازي

export async function understand({ text, apiKey, provider = 'keyless', model, baseUrl, fetchImpl, timeoutMs, context = '', memories = [], history = [], facts = '' } = {}) {
    const local = localUnderstand(text);
    const spec = PROVIDERS[provider];
    const needsKey = !spec || (!apiKey && !spec.keyless);
    const system = SYSTEM_PROMPT + (context ? '\n\nسياق من ملفاته:\n' + context : '') + (memories && memories.length ? '\n\nاللي انت فاكره عنه:\n' + memories.map((m) => '- ' + m).join('\n') : '');
    let chain = [provider];
    if (needsKey) {
        chain = KEYLESS_ORDER.slice();
    } else if (spec && spec.keyless) {
        const i = KEYLESS_ORDER.indexOf(provider);
        chain = i < 0 ? [provider].concat(KEYLESS_ORDER) : KEYLESS_ORDER.slice(i).concat(KEYLESS_ORDER.slice(0, i));
    }
    const cap = Math.max(4000, Math.min(Number(timeoutMs) || 12000, 12000));
    const diag = [];
    return await new Promise((resolve) => {
        let settled = false;
        let next = 0;
        let finished = 0;
        const timers = [];
        const stopAll = () => { timers.forEach(clearTimeout); timers.length = 0; };
        const finishLocal = () => {
            if (settled) return;
            settled = true;
            stopAll();
            resolve({ ...local, source: 'local', reason: 'all-failed', diag });
        };
        const launch = () => {
            if (settled || next >= chain.length) return;
            const prov = chain[next++];
            const t0 = Date.now();
            const startedAt = t0;
            const attempt = complete({
                provider: prov,
                apiKey: prov === provider ? apiKey : null,
                model: prov === provider ? model : null,
                baseUrl, fetchImpl, timeoutMs: Math.min(ATTEMPT_MS, cap), json: true, system,
                messages: (Array.isArray(history) ? history.slice(-24) : []).concat([{ role: 'user', content: facts ? '[حقائق مؤكدة من التطبيق، استخدمها ومتسألش عنها تاني]\n' + facts + '\n\n[كلام المستخدم]\n' + text : text }])
            }).then((out) => {
                const parsed = validateIntent(extractJson(out.text));
                if (!parsed) {
                    let plain = String(out.text || '').trim();
                    // لو رجّع JSON مش مظبوط بس فيه رد، ناخد الرد منه بدل ما نعرض JSON خام
                    if (plain.startsWith('{')) {
                        const m = /"reply"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(plain);
                        plain = m ? m[1].replace(/\\"/g, '"').replace(/\\n/g, ' ') : '';
                    }
                    if (plain.length > 1) return { intent: 'chat', reply: plain.slice(0, 900), source: 'model', provider: prov, usage: out.usage };
                    diag.push({ prov, url: ENDPOINTS[prov] || '', err: 'رد فاضي', ms: Date.now() - t0 });
                    return null;
                }
                return { ...parsed, source: 'model', provider: prov, usage: out.usage };
            }).catch((e) => {
                diag.push({
                    prov,
                    url: ENDPOINTS[prov] || '',
                    status: e && e.status ? e.status : undefined,
                    kind: (e && e.kind) || 'error',
                    ms: Date.now() - t0
                });
                return null;
            }).then((r) => {
                finished++;
                if (settled) return;
                if (r) { settled = true; stopAll(); resolve(r); return; }
                if (next < chain.length) { launch(); return; }
                if (finished >= chain.length) finishLocal();
            });
            // لو المحاولة بطّلت، نبدأ اللي بعدها من غير ما نستنى
            if (next < chain.length) {
                timers.push(setTimeout(() => { if (!settled) launch(); }, STAGGER_MS));
            }
            timers.push(setTimeout(() => {
                if (settled) return;
                if (next >= chain.length && finished >= chain.length) finishLocal();
            }, Math.min(ATTEMPT_MS, cap) + 1500));
            return attempt;
        };
        launch();
        // سقف كلي: عمرها ما تعدي ضعف المحاولة + هامش
        timers.push(setTimeout(() => finishLocal(), Math.min(ATTEMPT_MS, cap) + STAGGER_MS + 1200));
    });
}

