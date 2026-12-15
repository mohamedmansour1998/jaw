// واتساب: اختبار استخراج الرسايل على صفحة محاكية، واختبار تكوين المسودة بدون أي اتصال حقيقي.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { listChats, openChat, readMessages, sendMessage, draftReply, WhatsappError } from '../whatsapp.mjs';

// ---------- 1) المسودة (دالة نقية) ----------
const cycleText = 'صورة الدورة (آخر تحديث ١٢:٠٠ م)\n• عنبر 1، مدخل 1000، نافق 15 (1.50%)، آخر وزن عمر 28 يوم: 1200 جم (n=5، CV 13.2%)\n• عنبر 2، مدخل مش مسجّل، نافق 4';
let d = draftReply({ chatName: 'سيد', messages: [{ from: 'them', text: 'نافق العنبر 1 كام النهارده؟' }], renderCycleText: cycleText });
assert.match(d.text, /عنبر 1/);
assert.match(d.text, /نافق 15/);
assert.ok(!/عنبر 2/.test(d.text), 'لو سأل عن عنبر واحد مش بنبعت باقي العنابر');
assert.ok(d.canSend, JSON.stringify(d.needs));

d = draftReply({ chatName: 'سيد', messages: [{ from: 'them', text: 'نافق العنبر 9 كام؟' }], renderCycleText: cycleText });
assert.equal(d.canSend, false);
assert.ok(d.needs.some((n) => /مفيش سطر للعنبر 9/.test(n)), JSON.stringify(d.needs));

d = draftReply({ chatName: 'سيد', messages: [{ from: 'them', text: 'السلام عليكم' }], renderCycleText: cycleText });
assert.match(d.text, /صباح الخير|مساء الخير/, 'بيرد التحية');
assert.ok(!/نافق/.test(d.text), 'مفيش أرقام في رد التحية');

d = draftReply({ chatName: 'سيد', messages: [{ from: 'them', text: 'ابعتلي الأرقام' }], renderCycleText: '' });
assert.equal(d.canSend, false);
assert.ok(d.needs.some((n) => /مفيش صورة دورة/.test(n)));

d = draftReply({ chatName: 'سيد', messages: [{ from: 'me', text: 'أهلا' }] });
assert.equal(d.text, '', 'مفيش رسالة منهم = مفيش مسودة');

// ---------- 2) استخراج DOM على صفحة محاكية ----------
const { default: puppeteer } = await import('puppeteer-core');
let browser;
try {
    browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-gpu'] });
} catch (e) {
    console.log('whatsapp.test.mjs: المتصفح مش متاح هنا، اتخطيت جزء الـDOM (' + e.message + ')');
    console.log('whatsapp.test.mjs: جزء المسودة نجح');
    process.exit(0);
}
try {
    const page = await browser.newPage();
    await page.goto(pathToFileURL('/downloads/desktop-agent/test/fixtures/whatsapp-mock.html').href);
    const chats = await listChats(page, 10);
    assert.ok(chats.some((c) => c.name === 'سيد'), JSON.stringify(chats));
    assert.equal(chats.find((c) => c.name === 'سيد').unread, 0);
    const work = chats.filter((c) => c.name === 'جروب العمل');
    assert.ok(work.length >= 1);

    const msgs = await readMessages(page, 10);
    assert.equal(msgs.length, 3);
    assert.deepEqual(msgs.map((m) => m.from), ['them', 'me', 'them']);
    assert.match(msgs[0].text, /نافق العنبر 1/);

    // اسم موجود مرة واحدة
    assert.equal(await openChat(page, 'سيد'), true);
    // اسم متكرر: بيرفض بدل ما يخمّن
    await assert.rejects(() => openChat(page, 'جروب العمل'), (e) => e instanceof WhatsappError && /أكتر من محادثة|مش هخمّن|مش هخمّن أنهي/.test(e.message) || /بنفس الاسم/.test(e.message));
    // اسم مش موجود
    await assert.rejects(() => openChat(page, 'محمد صلاح'), (e) => e instanceof WhatsappError && /مالقيتش محادثة/.test(e.message));

    await sendMessage(page, 'تمام يا سيد');
    const typed = await page.$eval('#main footer div[contenteditable="true"]', (el) => el.textContent);
    assert.equal(typed, 'تمام يا سيد');
    console.log('whatsapp.test.mjs: كل الاختبارات نجحت (المسودة + استخراج DOM على صفحة محاكية)');
} finally {
    await browser.close().catch(() => {});
}
