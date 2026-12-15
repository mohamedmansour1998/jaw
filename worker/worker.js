
const ALLOWED = ['https://mohamedmansour1998.github.io'];
const DEF_SYS = 'انت «كلهم»، مساعد مصري على تليفون المستخدم. اتكلم بالمصري بس، جُمل قصيرة. متقولش انك ذكاء اصطناعي ولا تذكر جوجل ولا أي شركة. لو مش عارف حاجة قول مش عارف.';
const GROQ_MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'];
const CF_MODELS = ['@cf/meta/llama-4-scout-17b-16e-instruct', '@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/openai/gpt-oss-120b'];
// لو جوجل رد إن حصة الصور صفر، مش بنسأله تاني على نفس الحاوية
let geminiImageDeadAt = 0;
function corsFor(origin) {
  return {
    'access-control-allow-origin': ALLOWED.indexOf(origin) >= 0 ? origin : 'https://mohamedmansour1998.github.io',
    'access-control-allow-headers': 'content-type',
    'access-control-allow-methods': 'POST, OPTIONS',
    vary: 'origin'
  };
}
function out(obj, status, origin) {
  return new Response(JSON.stringify(obj), { status: status, headers: Object.assign({}, corsFor(origin || ''), { 'content-type': 'application/json; charset=utf-8' }) });
}
function pick(r) {
  let text = r && (r.response || (r.result && r.result.response));
  if (!text && r && r.choices && r.choices[0] && r.choices[0].message) text = r.choices[0].message.content;
  if (text && typeof text === 'object') text = JSON.stringify(text);
  return text && String(text).trim() ? String(text).trim() : '';
}
export default {
  async fetch(req, env) {
    const origin = req.headers.get('origin') || '';
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsFor(origin) });
    if (ALLOWED.indexOf(origin) < 0) return out({ error: 'forbidden' }, 403, origin);
    if (req.method !== 'POST') return out({ ok: true, service: 'kolahm' }, 200, origin);
    // صوت → كلام: الصوت بس بيوصل هنا (WAV)، والفيديو عمره ما بيطلع من التليفون
    if (new URL(req.url).pathname.replace(/\/+$/, '').endsWith('/transcribe')) {
      if (!(env && env.GROQ_API_KEY)) return out({ error: 'no_key' }, 500, origin);
      let buf = null;
      try { buf = await req.arrayBuffer(); } catch (e) { return out({ error: 'no_body' }, 400, origin); }
      if (!buf || buf.byteLength < 1200) return out({ error: 'empty' }, 400, origin);
      if (buf.byteLength > 25 * 1024 * 1024) return out({ error: 'too_large', bytes: buf.byteLength }, 413, origin);
      const ct = req.headers.get('content-type') || 'audio/wav';
      const diag = [];
      for (const m of ['whisper-large-v3-turbo', 'whisper-large-v3']) {
        const t = Date.now();
        try {
          const fd = new FormData();
          fd.append('file', new Blob([buf], { type: ct }), 'audio.wav');
          fd.append('model', m);
          fd.append('language', 'ar');
          fd.append('response_format', 'json');
          fd.append('temperature', '0');
          const gr = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
            method: 'POST',
            headers: { authorization: 'Bearer ' + env.GROQ_API_KEY },
            body: fd,
            signal: AbortSignal.timeout(90000)
          });
          if (gr.ok) {
            const gj = await gr.json();
            const text = String((gj && gj.text) || '').trim();
            if (text) return out({ text: text, model: m, ms: Date.now() - t }, 200, origin);
            diag.push({ m: m, e: 'empty' });
          } else {
            let bd = '';
            try { bd = (await gr.text()).slice(0, 200); } catch (e) {}
            diag.push({ m: m, s: gr.status, b: bd });
            if (gr.status === 401 || gr.status === 403) break;
          }
        } catch (e) { diag.push({ m: m, e: 'timeout' }); }
      }
      return out({ error: 'transcribe_failed', diag: diag }, 502, origin);
    }
    let body;
    try { body = await req.json(); } catch (e) { return out({ error: 'bad_json' }, 400); }

    // صور: جيميني الأول (حصة مستقلة)، وبعده Workers AI، وبوليناشنز في التطبيق كآخر حل
    if (new URL(req.url).pathname.replace(/\/+$/, '').endsWith('/image')) {
      const pr = String((body && body.prompt) || '').slice(0, 500).trim();
      if (!pr) return out({ error: 'no_prompt' }, 400, origin);
      const imgDiag = [];
      const b64bytes = function (x) {
        const bin = atob(x);
        const u = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        return u;
      };
      const reply = function (bytes, mime, route, ms) {
        return new Response(bytes, { status: 200, headers: Object.assign({}, corsFor(origin), {
          'content-type': mime || 'image/jpeg',
          'cache-control': 'no-store',
          'content-length': String(bytes.length),
          'x-kolahm-route': route,
          'x-kolahm-ms': String(ms || 0),
          'access-control-expose-headers': 'x-kolahm-route,x-kolahm-ms'
        }) });
      };
      // 1) جيميني: نفس مفتاح المحادثة، وحصة مستقلة عن Workers AI
      if (env && env.GEMINI_API_KEY && (Date.now() - geminiImageDeadAt) > 6 * 3600 * 1000) {
        const tries = [
          { m: 'gemini-2.5-flash-image', mods: ['IMAGE'] },
          { m: 'gemini-2.5-flash-image-preview', mods: ['IMAGE'] },
          { m: 'gemini-2.0-flash-preview-image-generation', mods: ['TEXT', 'IMAGE'] }
        ];
        for (const tr2 of tries) {
          const t = Date.now();
          try {
            const gr = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + tr2.m + ':generateContent', {
              method: 'POST',
              headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
              body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'ارسم صورة: ' + pr }] }], generationConfig: { responseModalities: tr2.mods } }),
              signal: AbortSignal.timeout(25000)
            });
            if (gr.ok) {
              const gj = await gr.json();
              const parts = (((gj.candidates || [])[0] || {}).content || {}).parts || [];
              for (const p of parts) {
                const inl = p && (p.inlineData || p.inline_data);
                if (inl && inl.data) {
                  const bytes = b64bytes(inl.data);
                  if (bytes.length > 2000) return reply(bytes, inl.mimeType || 'image/png', 'gemini:' + tr2.m, Date.now() - t);
                }
              }
              imgDiag.push({ m: tr2.m, e: 'no_image' });
            } else {
              let bd = '';
              try { bd = (await gr.text()).slice(0, 800); } catch (e) {}
              imgDiag.push({ m: tr2.m, s: gr.status, b: bd });
              if (gr.status === 401 || gr.status === 403) break;
              if (gr.status === 429 && /limit:\s*0|free_tier/i.test(bd)) geminiImageDeadAt = Date.now();
            }
          } catch (e) { imgDiag.push({ m: tr2.m, e: 'timeout' }); }
        }
      }
      // 2) Workers AI
      try {
        const t = Date.now();
        const r = await env.AI.run('@cf/black-forest-labs/flux-1-schnell', { prompt: pr, steps: 4 });
        const im = r && (r.image || (r.result && r.result.image));
        let bytes = null;
        if (im && typeof im === 'string') bytes = b64bytes(im);
        else if (im && im instanceof Uint8Array) bytes = im;
        else if (im && im.buffer) bytes = new Uint8Array(im.buffer);
        if (bytes && bytes.length > 2000) return reply(bytes, 'image/jpeg', 'workers-ai:flux', Date.now() - t);
        imgDiag.push({ m: 'flux', e: 'no_image' });
      } catch (e) {
        imgDiag.push({ m: 'flux', e: String((e && e.message) || e).slice(0, 90) });
      }
      const last = imgDiag[imgDiag.length - 1] || {};
      return out({ error: 'image_failed', msg: String(last.e || ''), diag: imgDiag }, 502, origin);
    }
    let msgs = Array.isArray(body && body.messages) ? body.messages.slice(-12) : [];
    if (!msgs.length) return out({ error: 'no_messages' }, 400, origin);
    if (!msgs.some(function (m) { return m && m.role === 'system'; })) {
      msgs = [{ role: 'system', content: DEF_SYS }].concat(msgs);
    }
    // الأدوار بتوصل زي ما هي: الـ system بيفضل system لكل الموديلين
    const messages = msgs.map(function (m) {
      const role = m && (m.role === 'system' || m.role === 'assistant') ? m.role : 'user';
      return { role: role, content: String((m && m.content) || '').slice(0, 4000) };
    });
    const diag = [];
    const t0 = Date.now();
    // بحث في النت: تافيلي الأول، وويكيبيديا احتياطي، ومفيش ادعاء بحث من غير نتيجة
    if (body && body.search) {
      const q = String((messages.filter(function (m) { return m.role !== 'system'; }).slice(-1)[0] || {}).content || '').slice(0, 400);
      const SYS = 'انت «كلهم»، مساعد مصري. جاوب على سؤال المستخدم في جملتين أو تلاتة بالمصري، من نتايج البحث اللي معاك بس. لو النتايج فيها رقم أو سعر اذكره زي ما هو. لو النتايج مش كافية قول إنك مش لاقي. متخترعش أي رقم.';
      const askModel = async function (prompt, maxTok, ms) {
        if (!(env && env.GEMINI_API_KEY)) return '';
        // جيميني بيرجع 503 ساعات: بنجرّب مرتين قبل ما نستسلم
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent', {
              method: 'POST',
              headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
              body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], system_instruction: { parts: [{ text: SYS }] }, generationConfig: { maxOutputTokens: maxTok || 350, temperature: 0.3 } }),
              signal: AbortSignal.timeout(ms || 13000)
            });
            if (!r.ok) {
              diag.push({ m: 'compose', s: r.status, a: attempt });
              if ((r.status >= 500 || r.status === 429) && attempt === 0) { await new Promise(function (x) { setTimeout(x, 400); }); continue; }
              return '';
            }
            const j = await r.json();
            const c = j && j.candidates && j.candidates[0];
            return ((c && c.content && c.content.parts) || []).map(function (p) { return p && p.text ? p.text : ''; }).join('').trim();
          } catch (e) {
            diag.push({ m: 'compose', e: 'timeout', a: attempt });
            if (attempt === 0) continue;
            return '';
          }
        }
        return '';
      };
      // 1) أخبار النهاردة من RSS عربي: من غير حساب ولا مفتاح
      const isNews = /(اخبار|أخبار|خبر|عاجل|النهاردة|اليوم)/.test(q) && !/(سعر|اسعار|أسعار|كام)/.test(q);
      if (isNews) {
        const feeds = [
          { name: 'BBC عربي', url: 'https://feeds.bbci.co.uk/arabic/rss.xml' },
          { name: 'الجزيرة', url: 'https://www.aljazeera.net/rss' },
          { name: 'مدى مصر', url: 'https://www.madamasr.com/ar/feed/' }
        ];
        const got = [];
        await Promise.all(feeds.map(async function (f) {
          try {
            const fr = await fetch(f.url, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(6000) });
            if (!fr.ok) { diag.push({ m: f.name, s: fr.status }); return; }
            const xml = await fr.text();
            const chunks = xml.split('<item>').slice(1, 9);
            for (const ch of chunks) {
              const pick = function (tag) {
                const a = ch.indexOf('<' + tag + '>');
                const b = ch.indexOf('</' + tag + '>');
                if (a < 0 || b < 0) return '';
                return ch.slice(a + tag.length + 2, b).replace('<![CDATA[', '').replace(']]>', '').trim();
              };
              const title = pick('title');
              const link = pick('link');
              const pub = pick('pubDate');
              const ts = pub ? Date.parse(pub) : 0;
              if (title && link) got.push({ title: title, uri: link, ts: ts || 0, src: f.name, pub: pub });
            }
            diag.push({ m: f.name, s: fr.status, n: chunks.length });
          } catch (e) { diag.push({ m: f.name, e: 'fail' }); }
        }));
        const DAY = 24 * 3600 * 1000;
        const nowT = Date.now();
        const fresh = got.filter(function (x) { return x.ts && (nowT - x.ts) < 2 * DAY; }).sort(function (a, b) { return b.ts - a.ts; });
        let pool = fresh.length ? fresh : got.slice().sort(function (a, b) { return b.ts - a.ts; });
        const perSrc = {};
        pool = pool.filter(function (x) { perSrc[x.src] = (perSrc[x.src] || 0) + 1; return perSrc[x.src] <= 2; });
        if (pool.length) {
          const when = function (x) {
            if (!x.ts) return 'وقت مش واضح';
            const mins = Math.round((nowT - x.ts) / 60000);
            if (mins < 90) return 'من ' + mins + ' دقيقة';
            if (mins < 48 * 60) return 'من ' + Math.round(mins / 60) + ' ساعة';
            return 'بتاريخ ' + new Date(x.ts).toISOString().slice(0, 10);
          };
          const lines = pool.slice(0, 5).map(function (x, i) { return (i + 1) + '. ' + x.src + ' (' + when(x) + '): ' + x.title; }).join(' || ');
          const asked = 'سؤال المستخدم: ' + q + ' || عناوين أخبار: ' + lines + ' || جاوب في جملتين أو تلاتة بالمصري من العناوين دي، واذكر اسم المصدر جوه الكلام. متقولش «النهاردة» لو الخبر مش من النهاردة.';
          let nans = await askModel(asked, 350);
          if (!nans) nans = 'آخر الأخبار: ' + pool.slice(0, 3).map(function (x) { return x.title + ' (' + x.src + ')'; }).join(' | ');
          const ns = pool.slice(0, 3).map(function (x) { return { title: x.src + ' — ' + when(x) + ': ' + x.title.slice(0, 60), uri: x.uri }; });
          return out({ answer: nans, sources: ns, via: 'rss-news', diag: diag, ms: Date.now() - t0 }, 200, origin);
        }
      }
      // 2) تافيلي
      if (env && env.TAVILY_API_KEY && q) {
        try {
          const wantsRec0 = /(رشح|ترشح|تنصح|انصح|أنصح|افضل|أفضل|احسن|أحسن|مقارنة|قارن)/.test(q);
          const qClean = q.replace(/(اي|ايه|إيه)\s+رايك\s+(ف|في)/g, '').replace(/(ترشحلي|رشحلي|ترشح لى|رشح لى|تنصحني|انصحني|قولى|قولي)/g, '').replace(/[ ]{2,}/g, ' ').trim();
          const qUse = qClean.length > 4 ? qClean : q;
          const tr = await fetch('https://api.tavily.com/search', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ api_key: env.TAVILY_API_KEY, query: qUse, search_depth: wantsRec0 ? 'advanced' : 'basic', topic: 'general', max_results: wantsRec0 ? 6 : 5, include_answer: wantsRec0 ? 'advanced' : true, include_raw_content: false }),
            signal: AbortSignal.timeout(10000)
          });
          if (tr.ok) {
            const tj = await tr.json();
            const BAD = /(facebook.com|twitter.com|x.com|youtube.com|tiktok.com|instagram.com|pinterest.)/;
            const results = ((tj && tj.results) || []).filter(function (x) { return !BAD.test(String(x.url || '')); });
            const srcs = results.map(function (x) { return { title: x.title || '', uri: x.url || '' }; }).filter(function (s) { return s.uri; });
            const ctx = results.slice(0, 3).map(function (x, i) { return (i + 1) + '. [' + (x.published_date || 'تاريخ مش واضح') + '] ' + (x.title || '') + ': ' + String(x.content || '').slice(0, 220); }).join(' || ');
            const cutAr = function (t) { const s2 = String(t || ''); const m2 = s2.match(/[؀-ۿ]/); return m2 ? s2.slice(m2.index).trim() : s2.trim(); };
            const tavAns = cutAr((tj && tj.answer) || '');
            const wantsRec = /(رشح|ترشح|تنصح|انصح|أنصح|افضل|أفضل|احسن|أحسن|مقارنة|قارن|اي رايك|ايه رايك|إيه رايك)/.test(q);
            let answer = '';
            let recPick = '', recOthers = [];
            // سؤال ترشيح: باس أول يختار واحد بس في JSON، وباس تاني يكتب الرد من الاختيار ده
            if (wantsRec && results.length) {
             try {
              const pickRaw = await askModel('سؤال المستخدم: ' + q + ' || نتايج البحث: ' + ctx + ' || اختار إجابة واحدة محددة بالاسم من النتايج دي، واذكر معاها اسمين تانيين من النتايج. ردّ بس بـ JSON في سطر واحد بالشكل: {"pick":"الاسم المختار من النتايج","why":"سبب قصير","others":["اسم تاني من النتايج","اسم تالت من النتايج"]} من غير أي كلام تاني.', 200, 9000);
              let pickName = '', pickWhy = '', others = [];
              try {
                const mm = String(pickRaw || '').match(/\{[\s\S]*\}/);
                if (mm) {
                  const o = JSON.parse(mm[0]);
                  pickName = String(o.pick || '').trim();
                  pickWhy = String(o.why || '').trim();
                  others = (Array.isArray(o.others) ? o.others : []).map(function (x) { return String(x || '').trim(); }).filter(function (x) { return x && x !== pickName; }).slice(0, 2);
                }
              } catch (e) { diag.push({ m: 'pick', e: 'json' }); }
              // أسماء باقي الموديلات من عناوين النتايج نفسها، لو الكاتب مذكرهمش
              const nums = function (t) { return (String(t || '').match(/[A-Za-z]{0,6}\d{1,3}/g) || []).map(function (x) { return x.toLowerCase(); }); };
              if (!others.length) {
                const blob = ctx + ' | ' + results.map(function (r) { return String(r.title || ''); }).join(' | ');
                const found = (blob.match(/(?:Galaxy\s+)?[A-Za-z]{1,3}\d{2,3}\s?(?:Ultra|Plus|FE|Lite|5G)?/g) || []).map(function (x) { return x.trim(); });
                const seen = {};
                const pn = nums(pickName);
                others = found.filter(function (n) {
                  const k = n.toLowerCase();
                  if (seen[k]) return false;
                  seen[k] = 1;
                  const nn = nums(n);
                  if (!nn.length) return false;
                  return !nn.every(function (x) { return pn.indexOf(x) >= 0; });
                }).slice(0, 2);
              }
              diag.push({ m: 'pick', got: pickName ? 1 : 0, name: pickName.slice(0, 40), others: others.join('|').slice(0, 60) });
              if (pickName) {
                answer = await askModel('سؤال المستخدم: ' + q + ' || الترشيح المختار: ' + pickName + ' || السبب: ' + (pickWhy || 'من النتايج') + ' || نتايج البحث: ' + ctx + ' || اكتب الرد بالمصري في 3 جمل: أول جملة تبدأ بالترشيح المختار نفسه وليه هو الأحسن، وبعدين رقم أو سعر من النتايج لو موجود، وآخر جملة تذكر باقي الاختيارات اللي في النتايج في سطر واحد. ممنوع تبدأ بأي كلام عن المصادر أو النتايج أو البحث.', 300, 8000);
                // لو الكاتب رجع فاضي أو ما بدأش بالترشيح، الترشيح نفسه بيتقال
                if (!answer || String(answer).indexOf(pickName) < 0 || String(answer).indexOf(pickName) > 60) {
                  answer = 'أرشحلك ' + pickName + ' — ' + String(pickWhy || 'أحسن اختيار من اللي لقيته').replace(/[.،]\s*$/, '') + '.' + (answer ? ' ' + String(answer).trim() : '');
                }
                // سطر أخير باسم باقي الاختيارات، لو الكاتب نسيها
                recPick = pickName; recOthers = others;
              }
             } catch (e) { diag.push({ m: 'rec', e: 'fail' }); }
            }
            if (!answer) answer = await askModel('سؤال: ' + q + ' || خلاصة: ' + (tavAns || 'لا يوجد') + ' || نتايج: ' + ctx + ' || جاوب على السؤال نفسه بجملتين أو تلاتة بالمصري. لو السؤال بيطلب ترشيح، اختار واحد بالاسم الأول وبرّره، وبعدين اذكر التانيين في سطر. لو السؤال عن أخبار النهاردة والمصادر تاريخها قديم، قول إن دي آخر حاجة لقيتها ومش متأكد إنها النهاردة.');
            const isAr = function (t) { return /[؀-ۿ]/.test(String(t || '')); };
            if (!answer) answer = isAr(tavAns) ? tavAns : '';
            // كلام عن المصادر والبحث مبيوصلش للمستخدم
            if (answer) {
              const SRCW = /(المصادر|النتايج|النتائج|البحث|المصدر)/;
              const sents = String(answer).split(/(?<=[.!؟])\s+/).filter(Boolean);
              const kept = sents.filter(function (one) { return !SRCW.test(one); });
              if (kept.length) {
                answer = kept.join(' ');
              } else {
                // مفيش غير جملة واحدة فيها كلام عن المصادر: نشيل الجزء ده بس
                answer = sents.map(function (one) {
                  const bits = one.split(/،\s*/).filter(function (b) { return !SRCW.test(b); });
                  return bits.length ? bits.join('، ') : one;
                }).join(' ');
              }
              answer = answer.trim();
            }
            // سطر أخير بأسماء باقي الاختيارات، بعد ما نشيل كلام المصادر
            if (recPick && recOthers.length) {
              const nums2 = function (t) { return (String(t || '').match(/[A-Za-z]{0,6}\d{1,3}/g) || []).map(function (x) { return x.toLowerCase(); }); };
              const said = nums2(answer);
              const missing = recOthers.filter(function (n) {
                const nn = nums2(n);
                return !nn.length || !nn.some(function (x) { return said.indexOf(x) >= 0; });
              });
              if (missing.length) answer = String(answer).trim() + ' وفيه كمان ' + missing.join(' و ') + '.';
            }
            if (!answer && results[0]) answer = 'لقيت نتايج عن «' + q + '»: ' + (results[0].title || '') + '. التفاصيل في المصدر تحت.';
            diag.push({ m: 'tavily', s: tr.status, n: results.length, ans: tavAns ? 1 : 0 });
            if (answer && /(النهاردة|اليوم|دلوقتي)/.test(q)) {
              const now = new Date();
              const y = now.getUTCFullYear();
              const mo = String(now.getUTCMonth() + 1).padStart(2, '0');
              const dy = String(now.getUTCDate()).padStart(2, '0');
              const stamp = y + '/' + mo + '/' + dy;
              const fresh = results.some(function (x) {
                const s2 = String(x.url || '') + ' ' + String(x.published_date || '');
                return s2.indexOf(stamp) >= 0 || s2.indexOf(y + '-' + mo + '-' + dy) >= 0;
              });
              const already = /(مش متأكد|تاريخ|قديم|آخر حاجة)/.test(String(answer || ''));
              if (!fresh && !already) answer = 'مفيش عندي مصدر بتاريخ النهاردة نفسه، فدي آخر حاجة لقيتها: ' + answer;
            }
            if (answer) return out({ answer: answer, sources: srcs.slice(0, 3), via: 'tavily', diag: diag, ms: Date.now() - t0 }, 200, origin);
          } else {
            diag.push({ m: 'tavily', s: tr.status });
          }
        } catch (e) {
          diag.push({ m: 'tavily', e: 'fail' });
        }
      }
      // 2) ويكيبيديا: مقالة موسوعية، وبتتقال كده
      try {
        const wr = await fetch('https://ar.wikipedia.org/w/api.php?action=query&list=search&srlimit=5&format=json&srsearch=' + encodeURIComponent(q), { headers: { 'user-agent': 'kolahm/1.0' }, signal: AbortSignal.timeout(6000) });
        if (wr.ok) {
          const wj = await wr.json();
          const whits = (((wj || {}).query || {}).search || []).map(function (x) {
            return { title: x.title, uri: 'https://ar.wikipedia.org/wiki/' + encodeURIComponent(String(x.title).replace(/ /g, '_')), snippet: String(x.snippet || '').replace(/<[^>]+>/g, '') };
          });
          diag.push({ m: 'wikipedia-ar', s: wr.status, n: whits.length });
          if (whits.length) {
            const top = whits[0];
            const wa = 'مفيش نتيجة بحث حديثة، فدي مقالة موسوعية على ويكيبيديا عن «' + top.title + '» مش معلومة حديثة: ' + String(top.snippet || '').slice(0, 220);
            return out({ answer: wa, sources: whits.slice(0, 2), via: 'wikipedia-ar', diag: diag, ms: Date.now() - t0 }, 200, origin);
          }
        } else {
          diag.push({ m: 'wikipedia-ar', s: wr.status });
        }
      } catch (e) {
        diag.push({ m: 'wikipedia-ar', e: 'fail' });
      }
      return out({ answer: '', sources: [], via: 'none', diag: diag, ms: Date.now() - t0 }, 200, origin);
    }
    const asked = body && typeof body.model === 'string' && body.model.indexOf('@cf/') === 0 ? body.model : '';
    const cfOrder = asked ? [asked] : CF_MODELS;
    if (asked) {
      for (const model of cfOrder) {
        const t = Date.now();
        try {
          const r = await env.AI.run(model, { messages: messages, max_tokens: 700, temperature: 0.3 });
          const text = pick(r);
          if (text) return out({ choices: [{ message: { role: 'assistant', content: text } }], model: model, ms: Date.now() - t0, diag: diag }, 200, origin);
          diag.push({ m: model, e: 'empty', ms: Date.now() - t });
        } catch (e) {
          diag.push({ m: model, e: 'throw', ms: Date.now() - t });
        }
      }
      return out({ error: 'model_failed', diag: diag, ms: Date.now() - t0 }, 502, origin);
    }
    // 1) Gemini الأول: حصة يومية أوسع بكتير من الحصة المجانية التانية
    if (env && env.GEMINI_API_KEY) {
      const gModels = ['gemini-flash-lite-latest'];
      const sysText = (messages.filter(function (m) { return m.role === 'system'; })[0] || {}).content || '';
      const gContents = messages.filter(function (m) { return m.role !== 'system'; }).map(function (m) {
        return { role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] };
      });
      for (const gm of gModels) {
        const t = Date.now();
        try {
          const body = { contents: gContents, generationConfig: { maxOutputTokens: 500, temperature: 0.4 } };
          if (sysText) body.system_instruction = { parts: [{ text: sysText }] };
          const gr = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + gm + ':generateContent', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(3500)
          });
          if (gr.ok) {
            const gj = await gr.json();
            const cand = gj && gj.candidates && gj.candidates[0];
            const parts = (cand && cand.content && cand.content.parts) || [];
            const gt = parts.map(function (p) { return p && p.text ? p.text : ''; }).join('').trim();
            if (gt) return out({ choices: [{ message: { role: 'assistant', content: gt } }], model: 'gemini:' + gm, ms: Date.now() - t0, diag: diag }, 200, origin);
            diag.push({ m: gm, e: 'empty', ms: Date.now() - t });
          } else {
            diag.push({ m: gm, s: gr.status, ms: Date.now() - t });
            if (gr.status === 401 || gr.status === 403) break;
          }
        } catch (e) {
          diag.push({ m: gm, e: 'timeout', ms: Date.now() - t });
        }
        if (Date.now() - t0 > 12000) break;
      }
    }
    // 2) Groq: موديل ورا موديل، وكل واحد ليه حصة يومية لوحده على الحساب المجاني
    if (env && env.GROQ_API_KEY) {
      for (const gm of GROQ_MODELS) {
        const t = Date.now();
        try {
          const gr = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env.GROQ_API_KEY },
            body: JSON.stringify({ model: gm, messages: messages, max_tokens: 700, temperature: 0.4 }),
            signal: AbortSignal.timeout(6000)
          });
          if (gr.ok) {
            const gj = await gr.json();
            const gt = gj && gj.choices && gj.choices[0] && gj.choices[0].message && gj.choices[0].message.content;
            if (gt && String(gt).trim()) {
              return out({ choices: [{ message: { role: 'assistant', content: String(gt).trim() } }], model: 'groq:' + gm, ms: Date.now() - t0, diag: diag }, 200, origin);
            }
            diag.push({ m: gm, e: 'empty', ms: Date.now() - t });
          } else {
            diag.push({ m: gm, s: gr.status, ms: Date.now() - t });
            if (gr.status === 401 || gr.status === 403) break;
          }
        } catch (e) {
          diag.push({ m: gm, e: 'timeout', ms: Date.now() - t });
        }
        if (Date.now() - t0 > 9000) break;
      }
    }
    // 3) Workers AI: من غير مفتاح ومن غير حصة ضيقة، وبياخد الـ system زي ما هو
    for (const model of cfOrder) {
      const t = Date.now();
      try {
        const r = await env.AI.run(model, { messages: messages, max_tokens: 700, temperature: 0.3 });
        const text = pick(r);
        if (text) return out({ choices: [{ message: { role: 'assistant', content: text } }], model: model, ms: Date.now() - t0, diag: diag }, 200, origin);
        diag.push({ m: model, e: 'empty', ms: Date.now() - t });
      } catch (e) {
        diag.push({ m: model, e: 'throw', ms: Date.now() - t });
      }
      if (Date.now() - t0 > 20000) break;
    }
    return out({ error: 'model_failed', diag: diag, ms: Date.now() - t0 }, 502, origin);
  }
};


