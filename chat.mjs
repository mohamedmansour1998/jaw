// لوحة المحادثة: بتفهم التسجيل والمهام المجدولة. أي حاجة مش واضحة = سؤال، مش تخمين.
import { addFolder } from './config.mjs';
import { assertAllowed } from './config.mjs';
import { executeLog, parseLogInstruction, planLog } from './logger.mjs';
import { normalizeDigits } from './lib/sheet/analyze.js';
import { readdir, readFile as rf, writeFile as wf } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, relative, basename } from 'node:path';

const ROLE_WORDS = { 'الوزن': 'weight', 'وزن': 'weight', 'النافق': 'dead', 'نافق': 'dead', 'العلف': 'feed', 'علف': 'feed', 'العمر': 'age', 'عمر': 'age', 'التاريخ': 'date', 'تاريخ': 'date', 'العنبر': 'flock', 'عنبر': 'flock', 'التكلفة': 'cost', 'تكلفة': 'cost', 'تجاهل': 'ignore' };
export async function loadRoleOverrides(home) {
    const p = join(home, 'roles.json');
    return existsSync(p) ? JSON.parse(await rf(p, 'utf8')) : {};
}
async function findByName(folders, name, depth = 0, dir = null, out = []) {
    for (const root of dir ? [dir] : folders) {
        if (depth > 6) continue;
        for (const e of await readdir(root, { withFileTypes: true })) {
            const full = join(root, e.name);
            if (e.isDirectory()) {
                if (!['node_modules', '_backup', 'profile', 'runs'].includes(e.name)) await findByName(folders, name, depth + 1, full, out);
            } else if (e.name === name) out.push(full);
        }
    }
    return out;
}

const fmtTime = (ms) => new Date(ms).toLocaleString('ar-EG', { hour12: true, dateStyle: 'short', timeStyle: 'short' });
const clean = (t) => normalizeDigits(String(t)).replace(/[\u064b-\u0652]/g, '').trim();

// بيرجّع { ok, dueAt, recurrence, timeOfDay } أو { ask } لو الوقت ملتبس
export function parseWhen(raw, now = Date.now()) {
    const t = clean(raw);
    let m = /بعد\s*(\d+)\s*(دقيقه|دقيقة|دقايق|ساعه|ساعة|ساعات)/.exec(t);
    if (m) return { ok: true, dueAt: now + Number(m[1]) * (/ساع/.test(m[2]) ? 3600000 : 60000), recurrence: 'once', timeOfDay: null };
    const daily = /(كل يوم|يوميا|يوميًا)/.test(t);
    const tomorrow = /(بكره|بكرة|غدا|غدًا)/.test(t);
    m = /(\d{1,2}):(\d{2})/.exec(t);
    let h;
    let min = 0;
    if (m) {
        h = Number(m[1]);
        min = Number(m[2]);
        if (h <= 12 && !/(صباح|الصبح|ص\b|مساء|العصر|المغرب|العشا|بالليل|ليلا|الضهر|الظهر|ظهر|م\b)/.test(t) && h !== 0) return { ask: `الساعة ${m[0]} صباحًا ولا مساءً؟ قولّي «صباحًا» أو «مساءً» (مش هخمّن).` };
    } else {
        m = /(?:الساعه|الساعة|الساعة|ساعة|الساعه)\s*(\d{1,2})(?:\s*[:.]\s*(\d{2}))?/.exec(t) || /\bعند\s*(\d{1,2})\b/.exec(t);
        if (!m) return { ask: 'قولّي الوقت (مثلًا «الساعة 6 الصبح» أو «الساعة 3 العصر» أو «15:00»).' };
        h = Number(m[1]);
        min = m[2] ? Number(m[2]) : 0;
    }
    if (h > 24 || min > 59) return { ask: 'الوقت ده مش مفهوم.' };
    const am = /(صباح|الصبح|\bص\b)/.test(t);
    const pm = /(مساء|العصر|المغرب|العشا|بالليل|ليلا|الضهر|الظهر|ظهر|\bم\b)/.test(t);
    if (h > 12) {
        /* 24 ساعة */
    } else if (am) {
        if (h === 12) h = 0;
    } else if (pm) {
        if (h < 12) h += 12;
    } else if (h !== 0) return { ask: `الساعة ${h} صباحًا ولا مساءً؟ قولّي بالتحديد (مش هخمّن).` };
    const d = new Date(now);
    d.setHours(h, min, 0, 0);
    if (tomorrow) d.setDate(d.getDate() + 1);
    else if (d.getTime() <= now && !daily) return { ask: `الساعة ${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')} عدّت النهارده. تقصد بكرة؟ اكتب الطلب تاني مع «بكرة».` };
    else if (d.getTime() <= now && daily) d.setDate(d.getDate() + 1);
    return { ok: true, dueAt: d.getTime(), recurrence: daily ? 'daily' : 'once', timeOfDay: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}` };
}

function parseAction(raw) {
    const t = clean(raw);
    if (/(اقفل|اطفي|اطفى|شات داون|shutdown).{0,20}(الجهاز|الكمبيوتر|اللاب|الويندوز|جهاز)/.test(t) || /^shutdown/.test(t)) return { type: 'shutdown', title: 'إغلاق الجهاز' };
    if (/(قران|قرآن|القران|القرآن|quran)/i.test(t)) return { type: 'open', title: 'تشغيل القرآن', need: 'target' };
    if (/فيلم/.test(t)) {
        const m = /فيلم\s+(.+?)(?:\s+(?:الساعه|الساعة|بكره|بكرة|بعد|عند)|$)/.exec(t);
        return { type: 'open', title: `تشغيل فيلم${m ? ' ' + m[1] : ''}`, need: 'target' };
    }
    if (/(ابعت|ارسل|بعت|ابعث).{0,15}(التقرير|تقرير)/.test(t)) {
        const g = /(?:^|\s)(?:ل|الى|إلى)\s*([^\s].*?)(?=\s+(?:الساعه|الساعة|بكره|بكرة|بعد|عند)|$)/.exec(t.replace(/(ابعت|ارسل|بعت|ابعث)\s*(?:ال)?تقرير\s*/, ''));
        return { type: 'prepare-report', title: 'تجهيز التقرير للإرسال', recipient: g ? g[1].trim() : null };
    }
    return null;
}

const HELP = 'أقدر: أقرا واتساب وأجهّز مسودة رد («واتساب»، «رسايل <اسم>»، «رد على <اسم>»، «ابعت <رقم المسودة>»)، وأسجّل («عنبر 1 نافق 7»، «علف 120 كجم»، «عنبر 1 فيتامين X»)، وأجدول مهام بوقت («شغّل القرآن الساعة 6 الصبح»، «اقفل الجهاز الساعة 11 مساءً»، «ابعت التقرير لجروب العمل الساعة 3 العصر»). أي رسالة لحد هتفضل مسودة لحد ما توافق.';

export class Chat {
    constructor({ store, scheduler, home, getFolders, reportFn }) {
        Object.assign(this, { store, scheduler, home, getFolders, reportFn });
    }
    async say(role, text, extra = {}) {
        const msg = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 4), ts: new Date().toISOString(), role, text, ...extra };
        await this.store.appendLine('chat', msg);
        return msg;
    }
    async conv() {
        return (await this.store.readJson('state', {})).conv || null;
    }
    async setConv(conv) {
        const s = await this.store.readJson('state', {});
        if (conv) s.conv = conv;
        else delete s.conv;
        await this.store.writeJson('state', s);
    }
    async handle(text, now = new Date()) {
        await this.say('user', text);
        let reply;
        try {
            reply = await this.route(text, now);
        } catch (e) {
            reply = 'حصل خطأ ومفيش حاجة اتكتبت: ' + (e.message || e);
        }
        await this.say('assistant', reply);
        return reply;
    }
    async route(text, now) {
        const t = clean(text);
        const conv = await this.conv();
        const folders = await this.getFolders();
        if (conv && !/^(الغي|إلغاء|الغاء|cancel)$/i.test(t)) {
            const r = await this.continueConv(conv, t, text, now, folders);
            if (r !== undefined) return r;
        } else if (conv) {
            await this.setConv(null);
            return 'تمام، لغيت السؤال.';
        }
        if (/^(أكد|اكد|تأكيد|تاكيد|confirm)$/i.test(t)) {
            const tasks = (await this.scheduler.tasks()).filter((x) => x.status === 'awaiting-confirmation');
            if (!tasks.length) return 'مفيش مهمة مستنية تأكيد.';
            if (tasks.length > 1) return 'فيه أكتر من مهمة مستنية: ' + tasks.map((x, i) => `${i + 1}) ${x.title} ${fmtTime(x.dueAt)}`).join('، ') + '. الغي اللي مش عايزه الأول.';
            await this.scheduler.confirm(tasks[0].id);
            return `اتأكدت: ${tasks[0].title} ${fmtTime(tasks[0].dueAt)}. وقت التنفيذ هيدّيك 60 ثانية تلغي (shutdown /a) قبل ما الجهاز يقفل.`;
        }
        const rm = /^(?:العمود|عمود)\s*([A-Za-z])\s*(?:في|ف)\s*(?:ملف\s*)?(\S+?)(?:\s+ورقة\s+(\S+))?\s*(?:هو|هي|=)\s*(\S+)$/.exec(t);
        if (rm) {
            const role = ROLE_WORDS[rm[4]];
            if (!role) return `مش فاهم «${rm[4]}». الأدوار: الوزن، النافق، العلف، العمر، التاريخ، العنبر، التكلفة، تجاهل.`;
            const found = await findByName(folders, rm[2]);
            if (found.length !== 1) return found.length ? `فيه أكتر من ملف باسم ${rm[2]}، مش هخمّن.` : `مالقيتش ملف ${rm[2]} في الفولدرات المسموحة.`;
            const file = found[0];
            const root = folders.find((f) => file.startsWith(f));
            const rel = relative(root, file);
            const sheet = /\.xlsx$/i.test(file) ? rm[3] : basename(file);
            if (!sheet) return 'ده ملف إكسل. قولّي اسم الورقة: «العمود C في ملف X ورقة Y هو الوزن».';
            const idx = rm[1].toUpperCase().charCodeAt(0) - 65;
            const ov = await loadRoleOverrides(this.home);
            ov[`${rel}|${sheet}|${idx}`] = role;
            await wf(join(this.home, 'roles.json'), JSON.stringify(ov, null, 2), 'utf8');
            return `اتسجّل: عمود ${rm[1].toUpperCase()} في ${rel} هو «${rm[4]}». هستخدمه في التحليل من هنا ورايح، ومش هسألك عليه تاني.`;
        }
        if (/^(الدوره|الدورة|صوره الدوره|صورة الدورة|الوضع|cycle)$/i.test(t)) return await this.cycleText(folders, true);
        if (/^(المهام|مهامي|tasks)$/i.test(t)) {
            const tasks = (await this.scheduler.tasks()).filter((x) => ['scheduled', 'awaiting-confirmation'].includes(x.status));
            return tasks.length ? tasks.map((x) => `• ${x.title} ${fmtTime(x.dueAt)}${x.recurrence === 'daily' ? ' (يوميًا)' : ''}${x.status === 'awaiting-confirmation' ? ' [مستنية «أكد»]' : ''}`).join('\n') : 'مفيش مهام مجدولة.';
        }
        if (/^(?:واتساب|رسايل واتساب|رسائل واتساب|اقرا واتساب|اقرأ واتساب|هات واتساب)$/i.test(t)) return await this.waChats();
        let m2 = /^(?:رسايل|رسائل)\s+(.+)$/.exec(t);
        if (m2) return await this.waRead(m2[1].trim());
        m2 = /^(?:رد على|رد علي|جهز رد لـ|جهّز رد لـ|جهز رد|جهّز رد)\s*(.+)$/.exec(t);
        if (m2) return await this.waDraft(m2[1].trim());
        m2 = /^(?:ابعت|أرسل|ارسل)\s+(a[0-9a-z]{2,})$/i.exec(t);
        if (m2) return await this.waSend(m2[1]);
        if (/^(?:مسوداتي|المسودات|مسودات)$/i.test(t)) return await this.waDrafts();
        const action = parseAction(t);
        const hasTimeWord = /(الساعه|الساعة|\d{1,2}:\d{2}|بعد\s*\d+|كل يوم|يوميا)/.test(t);
        if (action && hasTimeWord) return await this.schedule(action, t, text, now, folders);
        if (action) return 'فهمت المهمة بس مش لاقي وقت. قولّي الساعة كام (مثلًا «الساعة 6 الصبح»).';
        const intent = parseLogInstruction(text, now);
        if (intent.ok) return await this.logIntent(intent, folders);
        if (intent.reason === 'multiple') return 'الرسالة فيها أكتر من تسجيل (نافق/علف/دواء). ابعت كل واحد لوحده.';
        return HELP;
    }
    async schedule(action, t, text, now, folders) {
        const when = parseWhen(t, now.getTime());
        if (when.ask) {
            await this.setConv({ kind: 'need-time', action, text });
            return when.ask;
        }
        return await this.finishSchedule(action, when, folders, text);
    }
    async finishSchedule(action, when, folders, text) {
        if (action.need === 'target') {
            const m = /(https?:\/\/\S+)/i.exec(text);
            const pm = /([A-Za-z]:\\[^\n]+|\/[^\s]+\.[A-Za-z0-9]{2,5})/.exec(text);
            const target = m ? m[1] : pm ? pm[1].trim() : null;
            if (!target) {
                await this.setConv({ kind: 'need-target', action, when });
                return `ابعتلي رابط (https://…) أو مسار ملف جوه الفولدرات المسموحة، وهفتحه ${fmtTime(when.dueAt)} بالمشغّل الافتراضي. مش هخترع مصدر.`;
            }
            if (!m) {
                try {
                    await assertAllowed(folders, target);
                } catch (e) {
                    return e.message + '. ضيف الفولدر الأول.';
                }
            }
            action = { ...action, target, need: undefined };
        }
        const task = await this.scheduler.add({ title: action.title, action: { type: action.type, target: action.target, recipient: action.recipient }, dueAt: when.dueAt, recurrence: when.recurrence, timeOfDay: when.timeOfDay });
        if (task.status === 'awaiting-confirmation') {
            return `جهّزت «${task.title}» ${fmtTime(task.dueAt)}. ده إجراء مش بيترجّع، فمش هيتنفذ غير لو كتبت «أكد».`;
        }
        if (action.type === 'prepare-report') {
            return `جدولت «${task.title}» ${fmtTime(task.dueAt)}. هجهّز المسودة${action.recipient ? ` للمستلم «${action.recipient}»` : ' (من غير مستلم محدد)'} وهستناك توافق عليها، مفيش حاجة هتتبعت من نفسها.`;
        }
        return `جدولت «${task.title}» ${fmtTime(task.dueAt)}${when.recurrence === 'daily' ? ' كل يوم' : ''}. لو الجهاز كان مقفول وقتها هسجّلها «فاتت» ومش هعتبرها اتنفذت.`;
    }
    async continueConv(conv, t, text, now, folders) {
        if (conv.kind === 'need-time') {
            const merged = (conv.text || '') + ' ' + t;
            const when = parseWhen(merged, now.getTime());
            if (when.ask) return when.ask;
            await this.setConv(null);
            return await this.finishSchedule(conv.action, when, folders, merged);
        }
        if (conv.kind === 'need-target') {
            await this.setConv(null);
            return await this.finishSchedule(conv.action, conv.when, folders, text);
        }
        if (conv.kind === 'pick-file') {
            const n = Number(t);
            if (!Number.isInteger(n) || n < 1 || n > conv.options.length) return 'رد برقم من الاختيارات، أو اكتب «الغي».';
            await this.setConv(null);
            return await this.logWith(conv.intent, folders, n - 1, conv.options[n - 1]);
        }
        if (conv.kind === 'dup') {
            if (/^(ايوه|أيوه|اه|آه|اكتب|yes|y)$/i.test(t)) {
                await this.setConv(null);
                return await this.logIntent(conv.intent, folders, true);
            }
            await this.setConv(null);
            return 'تمام، ماكتبتش حاجة.';
        }
        return undefined;
    }
    // ---------- واتساب ----------
    async waGuard() {
        const { existsSync } = await import('node:fs');
        if (!existsSync(join(this.home, 'profile'))) return 'واتساب لسه مش متسجّل. شغّل «node agent.mjs login» وامسح الـQR مرة واحدة، وبعدها ارجع لي.';
        return null;
    }
    async waChats() {
        const guard = await this.waGuard();
        if (guard) return guard;
        const { withWhatsapp, listChats, WhatsappError } = await import('./whatsapp.mjs');
        try {
            const rows = await withWhatsapp(this.home, (page) => listChats(page, 15));
            if (!rows.length) return 'واتساب فتح بس القائمة فاضية. مفيش محادثات ظاهرة.';
            return 'آخر المحادثات في واتساب:\n' + rows.map((r) => `• ${r.name}${r.unread ? ` (${r.unread} غير مقروء)` : ''}${r.preview ? ' — ' + r.preview.slice(0, 60) : ''}`).join('\n') + '\n\nعايز تقرا رسايل مين؟ اكتب «رسايل <الاسم>».';
        } catch (e) {
            return e instanceof WhatsappError ? e.message : 'واتساب مقدرش يشتغل: ' + (e.message || e);
        }
    }
    async waRead(name) {
        const guard = await this.waGuard();
        if (guard) return guard;
        const { withWhatsapp, openChat, readMessages, WhatsappError } = await import('./whatsapp.mjs');
        try {
            const msgs = await withWhatsapp(this.home, async (page) => {
                await openChat(page, name);
                await new Promise((r) => setTimeout(r, 1200));
                return await readMessages(page, 12);
            });
            if (!msgs.length) return `فتحت «${name}» بس مفيش رسايل نصية ظاهرة في آخر الصفحة.`;
            return `آخر رسايل «${name}» (${msgs.length}):\n` + msgs.map((m) => `${m.from === 'me' ? 'أنا' : 'هو'}: ${m.text}`).join('\n') + `\n\nعايز مسودة رد؟ اكتب «رد على ${name}».`;
        } catch (e) {
            return e instanceof WhatsappError ? e.message : 'واتساب مقدرش يقرا: ' + (e.message || e);
        }
    }
    async waDraft(name) {
        const guard = await this.waGuard();
        if (guard) return guard;
        const { withWhatsapp, openChat, readMessages, draftReply, WhatsappError } = await import('./whatsapp.mjs');
        const folders = await this.getFolders();
        const { renderCycle } = await import('./cycle.mjs');
        let msgs;
        try {
            msgs = await withWhatsapp(this.home, async (page) => {
                await openChat(page, name);
                await new Promise((r) => setTimeout(r, 1200));
                return await readMessages(page, 12);
            });
        } catch (e) {
            return e instanceof WhatsappError ? e.message : 'واتساب مقدرش يقرا: ' + (e.message || e);
        }
        const cycle = await this.store.readJson('cycle', null);
        const draft = draftReply({ chatName: name, messages: msgs, cycle, renderCycleText: cycle ? renderCycle(cycle) : '' });
        if (!draft.text) return 'مفيش رسالة من الطرف التاني أرد عليها في آخر الرسايل، فمفيش مسودة.';
        const approvals = await this.store.readJson('approvals', []);
        const id = 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4);
        approvals.push({ id, kind: 'whatsapp', createdAt: new Date().toISOString(), chatName: name, text: draft.text, basis: draft.basis, needs: draft.needs, status: 'awaiting-approval' });
        await this.store.writeJson('approvals', approvals);
        const notes = [...draft.basis.map((b) => '• أساس: ' + b), ...draft.needs.map((n) => '• ناقص: ' + n)];
        return `مسودة رد على «${name}» (${id})، لسه مفيش حاجة اتبعتت:\n\n${draft.text}\n\n${notes.join('\n')}${draft.needs.length ? '\n\nالمسودة فيها حاجة ناقصة، صلّحها في دماغك أو قولّي أعيد صياغتها. لو عايز تبعتها زي ما هي اكتب: ابعت ${id}' : `\n\nلو موافق عليها اكتب: ابعت ${id}`}`;
    }
    async waSend(id) {
        const approvals = await this.store.readJson('approvals', []);
        const item = approvals.find((a) => a.id === id && a.status === 'awaiting-approval');
        if (!item) return `مفيش مسودة بالرقم ${id} مستنية موافقة. اكتب «مسوداتي» تشوف اللي موجود.`;
        const { withWhatsapp, openChat, sendMessage, WhatsappError } = await import('./whatsapp.mjs');
        try {
            await withWhatsapp(this.home, async (page) => {
                await openChat(page, item.chatName);
                await sendMessage(page, item.text);
            });
        } catch (e) {
            return e instanceof WhatsappError ? 'مبعتتش: ' + e.message : 'مبعتتش: ' + (e.message || e);
        }
        item.status = 'sent';
        item.sentAt = new Date().toISOString();
        await this.store.writeJson('approvals', approvals);
        await this.store.appendLine('history', { at: new Date().toISOString(), event: 'whatsapp-sent', title: 'رسالة واتساب', reason: `إلى «${item.chatName}» بموافقة صريحة على المسودة ${id}` });
        return `اتبعتت لـ«${item.chatName}». النص اللي اتبعت:\n${item.text}`;
    }
    async waDrafts() {
        const approvals = (await this.store.readJson('approvals', [])).filter((a) => a.status === 'awaiting-approval');
        if (!approvals.length) return 'مفيش مسودات مستنية موافقتك.';
        return 'مسودات مستنية موافقتك:\n' + approvals.map((a) => `• ${a.id}${a.chatName ? ' إلى «' + a.chatName + '»' : ''}${a.recipient ? ' إلى ' + a.recipient : ''}: ${String(a.text).slice(0, 70).replace(/\n/g, ' ')}...`).join('\n');
    }
    async cycleText(folders, refresh = false) {
        const { buildCycle, renderCycle } = await import('./cycle.mjs');
        let cycle = refresh ? null : await this.store.readJson('cycle', null);
        if (!cycle) {
            const overrides = await loadRoleOverrides(this.home);
            cycle = await buildCycle(folders, { overrides });
            await this.store.writeJson('cycle', cycle);
        }
        return renderCycle(cycle);
    }
    async logIntent(intent, folders, allowDup = false, pickRel = null) {
        const plan = await planLog(folders, intent);
        if (plan.status === 'ask') {
            if (plan.options) {
                await this.setConv({ kind: 'pick-file', intent, options: plan.options.map((o) => o.label) });
                return plan.question + '\n' + plan.options.map((o) => `${o.n}) ${o.label}`).join('\n');
            }
            return plan.question;
        }
        return await this.commit(plan.plan, intent, allowDup);
    }
    // بعد كل كتابة: نعيد قراءة الصورة ونقول اللي اتغيّر فعلًا
    async refreshCycle(folders) {
        const { buildCycle, renderCycle, cycleDelta } = await import('./cycle.mjs');
        try {
            const before = await this.store.readJson('cycle', null);
            const overrides = await loadRoleOverrides(this.home);
            const after = await buildCycle(folders, { overrides });
            const delta = cycleDelta(before, after);
            await this.store.writeJson('cycle', after);
            const head = delta.length ? 'اللي اتغيّر في الصورة:\n' + delta.map((d) => '• ' + d).join('\n') + '\n\n' : '';
            return head + renderCycle(after);
        } catch (e) {
            return 'صورة الدورة مش اتحدّثت: ' + (e && e.message ? e.message : e) + '. التسجيل نفسه تم واتأكد منه.';
        }
    }
    async logWith(intent, folders, idx, label) {
        const plan = await planLog(folders, intent);
        let chosen = plan;
        if (plan.status === 'ask' && plan.candidates) {
            const c = plan.candidates[idx];
            // نعيد التخطيط على الجدول المختار بس
            const { planForCandidate } = await import('./logger.mjs');
            chosen = planForCandidate ? await planForCandidate(c, intent) : { status: 'ask', question: 'مش مدعوم' };
        }
        if (chosen.status !== 'ready') return chosen.question;
        return await this.commit(chosen.plan, intent, false);
    }
    async commit(plan, intent, allowDup) {
        if (plan.duplicateRow && !allowDup) {
            await this.setConv({ kind: 'dup', intent });
            return `فيه صف بنفس التاريخ والعنبر مسجّل فيه قيمة بالفعل (الصف ${plan.duplicateRow} في ${plan.candidate.rel}). أكتب صف جديد برضو؟ رد «أيوه» أو «لا».`;
        }
        const folders = await this.getFolders();
        const r = await executeLog(folders, plan);
        if (!r.ok) return 'ماكتبتش حاجة: ' + r.refused;
        const where = `${r.file}${r.ext === 'xlsx' ? ' / ورقة ' + r.sheet : ''} / الصف ${r.row}`;
        const cells = r.cells.map((c) => `${c.ref} (${c.header}) = ${c.value}`).join('، ');
        const base = `اتسجّل. المكان: ${where}.\nالخلايا: ${cells}.\nنسخة احتياطية قبل الكتابة: ${r.backup}${r.notes && r.notes.length ? '\nملاحظة: ' + r.notes.join(' ') : ''}\nمفيش خلية موجودة اتغيّرت (اتأكدت بعد الكتابة).`;
        return base + '\n\n' + await this.refreshCycle(folders);
    }
}

export { addFolder };
