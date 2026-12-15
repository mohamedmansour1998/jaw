// واتساب: قراءة الرسايل وتجهيز مسودة رد. مفيش إرسال من غير موافقة صريحة على مسودة بعينها.
// كل حاجة هنا بتشتغل على واتساب ويب في بروفايل منصور المحلي (بعد خطوة الـQR في التثبيت).
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export class WhatsappError extends Error {}

const SEL = {
    ready: '#pane-side',
    qr: 'canvas[aria-label], [data-ref]',
    chatRow: '#pane-side [role="listitem"], #pane-side [role="button"]',
    chatTitle: 'span[title]',
    msgIn: '#main .message-in',
    msgOut: '#main .message-out',
    msgText: 'span.selectable-text',
    composer: '#main footer div[contenteditable="true"]',
    mainHeader: '#main header'
};

function findChrome() {
    const c = process.env.AGENT_CHROME || '';
    if (c) return c;
    const candidates = [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        (process.env.LOCALAPPDATA || '') + '\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
        '/usr/bin/google-chrome-stable',
        '/usr/bin/google-chrome',
        '/usr/bin/chromium'
    ];
    for (const p of candidates) if (p && existsSync(p)) return p;
    throw new WhatsappError('مالقيتش Chrome ولا Edge على الجهاز، وواتساب ويب محتاجهم.');
}

// بيفتح واتساب ويب في البروفايل المحلي وينفّذ fn، وبعدين يقفل المتصفح دايمًا.
export async function withWhatsapp(home, fn, { timeoutMs = 45000, headless = true } = {}) {
    const { default: puppeteer } = await import('puppeteer-core');
    const profile = join(home, 'profile');
    let browser;
    try {
        browser = await puppeteer.launch({
            executablePath: findChrome(),
            headless,
            userDataDir: profile,
            defaultViewport: null,
            args: ['--no-sandbox', '--disable-gpu']
        });
    } catch (e) {
        const m = String(e && e.message ? e.message : e);
        if (/already in use|SingletonLock|ProcessSingleton/i.test(m)) throw new WhatsappError('بروفايل واتساب مفتوح في نافذة تانية. اقفلها وجرّب تاني.');
        throw new WhatsappError('مقدرتش أفتح المتصفح لواتساب: ' + m);
    }
    try {
        const page = await browser.newPage();
        await page.goto('https://web.whatsapp.com/', { waitUntil: 'domcontentloaded', timeout: timeoutMs });
        const state = await waitReady(page, timeoutMs);
        if (state !== 'ready') {
            if (state === 'qr') throw new WhatsappError('واتساب محتاج تسجيل دخول: افتح «node agent.mjs login» وامسح الـQR مرة واحدة.');
            throw new WhatsappError('واتساب ويب مفتحش في الوقت المتوقع. اتأكد من الإنترنت، أو جرّب تفتحه بنفسك مرة.');
        }
        return await fn(page);
    } finally {
        await browser.close().catch(() => {});
    }
}

async function waitReady(page, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (await page.$(SEL.ready)) return 'ready';
        if (await page.$(SEL.qr)) return 'qr';
        await new Promise((r) => setTimeout(r, 700));
    }
    return 'timeout';
}

// قائمة المحادثات: الاسم، آخر رسالة ظاهرة، وعدد غير المقروء لو ظاهر
export async function listChats(page, limit = 20) {
    return await page.evaluate((sel, max) => {
        const rows = [...document.querySelectorAll(sel.chatRow)];
        const seen = new Set();
        const out = [];
        for (const row of rows) {
            const titleEl = row.querySelector(sel.chatTitle);
            const name = titleEl ? (titleEl.getAttribute('title') || titleEl.textContent || '').trim() : '';
            if (!name || seen.has(name)) continue;
            seen.add(name);
            const texts = [...row.querySelectorAll('span')].map((s) => (s.textContent || '').trim()).filter(Boolean);
            const preview = texts.filter((t) => t !== name).slice(-1)[0] || '';
            const unread = /^\d+$/.test(texts[0] || '') ? Number(texts[0]) : 0;
            out.push({ name, preview, unread });
            if (out.length >= max) break;
        }
        return out;
    }, SEL, limit);
}

// فتح محادثة بالاسم بالظبط. لو الاسم مش موجود أو فيه أكتر من واحد بنفس الاسم، بنرفض ونقول.
export async function openChat(page, name) {
    const found = await page.evaluate((sel, wanted) => {
        const rows = [...document.querySelectorAll(sel.chatRow)];
        const matches = [];
        for (const row of rows) {
            const t = row.querySelector(sel.chatTitle);
            const label = t ? (t.getAttribute('title') || t.textContent || '').trim() : '';
            if (label === wanted) matches.push(row);
        }
        if (matches.length === 1) {
            matches[0].click();
            return { ok: true };
        }
        return { ok: false, count: matches.length };
    }, SEL, name);
    if (!found.ok) {
        if (found.count > 1) throw new WhatsappError(`فيه ${found.count} محادثة بنفس الاسم «${name}»، مش هخمّن أنهي واحدة.`);
        throw new WhatsappError(`مالقيتش محادثة اسمها «${name}» في القائمة الظاهرة.`);
    }
    await page.waitForSelector(SEL.composer, { timeout: 20000 }).catch(() => {
        throw new WhatsappError('المحادثة فتحت بس مربع الكتابة مش ظهر. جرّب تاني.');
    });
    return true;
}

// آخر رسايل محادثة مفتوحة: مين قالها والنص والوقت
export async function readMessages(page, limit = 15) {
    return await page.evaluate((sel, max) => {
        const rows = [...document.querySelectorAll(sel.msgIn + ',' + sel.msgOut)];
        const out = [];
        for (const row of rows.slice(-max)) {
            const mine = row.classList.contains('message-out');
            const span = row.querySelector(sel.msgText);
            const text = span ? (span.textContent || '').trim() : '';
            if (!text) continue;
            const meta = row.querySelector('[data-pre-plain-text]');
            const time = meta ? meta.getAttribute('data-pre-plain-text') : '';
            out.push({ from: mine ? 'me' : 'them', text, time });
        }
        return out;
    }, SEL, limit);
}

export async function sendMessage(page, text) {
    const box = await page.$(SEL.composer);
    if (!box) throw new WhatsappError('مفيش محادثة مفتوحة، مش هبعت.');
    await box.click();
    await page.keyboard.type(text, { delay: 12 });
    await page.keyboard.press('Enter');
    return true;
}

// تشخيص: بيرجّع اللي شايفه في الصفحة عشان لو اتغيّر شكل واتساب نعرف منين المشكلة
export async function diagnose(page) {
    return await page.evaluate((sel) => {
        const count = (q) => document.querySelectorAll(q).length;
        return {
            url: location.href,
            ready: count(sel.ready),
            qr: count(sel.qr),
            chatRows: count(sel.chatRow),
            composer: count(sel.composer),
            title: document.title
        };
    }, SEL);
}

const GREET = /^(السلام عليكم|سلام عليكم|صباح الخير|صباح النور|مساء الخير|ازيك|إزيك|عامل ايه|هاي)/;

function timeGreeting(now = new Date()) {
    const h = now.getHours();
    if (h < 12) return 'صباح الخير';
    if (h < 17) return 'مساء الخير';
    return 'مساء الخير';
}

function asksAboutNumbers(text) {
    return /(نافق|نفوق|وزن|علف|دورة|دوره|عنبر|عدد|كام|إحصائ|احصائ|تقرير|وضع|أرقام|ارقام)/.test(text);
}

// مسودة رد: بتتكوّن من أرقام ملفاته + قالب مصري. مفيش نموذج ذكاء اصطناعي هنا، ومفيش رقم بيتخترع.
export function draftReply({ chatName, messages = [], cycle = null, renderCycleText = '' } = {}) {
    const last = [...messages].reverse().find((m) => m.from === 'them');
    if (!last) {
        return { text: '', basis: [], needs: ['مفيش رسالة من الطرف التاني أرد عليها في آخر الرسايل.'], canSend: false };
    }
    const t = last.text;
    const basis = [];
    const needs = [];
    const parts = [];
    if (GREET.test(t)) parts.push(timeGreeting());
    if (asksAboutNumbers(t)) {
        if (renderCycleText) {
            const house = /عنبر\s*(\S+)/.exec(t);
            let text = renderCycleText;
            if (house) {
                const line = renderCycleText.split('\n').find((l) => new RegExp('عنبر\\s*' + house[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\D|$)').test(l));
                if (line) {
                    text = line.replace(/^•\s*/, '');
                    basis.push('السطر ده متاخد من صورة الدورة اللي جوه التطبيق');
                } else {
                    needs.push(`مفيش سطر للعنبر ${house[1]} في صورة الدورة، فمش هبعت أرقام مش موجودة.`);
                }
            } else {
                basis.push('صورة الدورة كاملة');
            }
            parts.push('بالنسبة للأرقام اللي عندي:\n' + text);
        } else {
            needs.push('مفيش صورة دورة متاحة، فمفيش أرقام أرد بيها.');
        }
    }
    if (!parts.length) {
        parts.push('(مسودة: اكتب ردك هنا)');
        needs.push('الرسالة مش سؤال عن أرقام عندي، فمفيش رد جاهز. المسودة فاضية عن قصد.');
    }
    const text = parts.join('\n\n');
    return { text, basis, needs, canSend: !needs.length, source: chatName, answered: last.text };
}
