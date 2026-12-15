// اختبار شامل للوكيل: صفحة محلية بتتصرف زي أي موقع، مهمة مكتوبة في ملف، ومهمة تانية محتاجة موافقة.
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const run = promisify(execFile);
const HOME = '/tmp/agent-home';
const AGENT = '/downloads/desktop-agent/agent.mjs';

const page = `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8">
<title>صفحة اختبار</title>
<body style="font-family:system-ui;padding:24px">
<h1>مجموعة العمل</h1>
<input id="msg" placeholder="اكتب الرسالة" style="font-size:18px;padding:8px;width:320px">
<button id="send" onclick="document.getElementById('out').textContent='اتبعت: '+document.getElementById('msg').value">ابعت</button>
<div id="out" style="margin-top:12px;font-size:18px"></div>
</body></html>`;

const server = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(page);
});
await new Promise((resolve) => server.listen(8123, '127.0.0.1', resolve));

try {
    await rm(HOME, { recursive: true, force: true });
    await mkdir(HOME, { recursive: true });
    await writeFile(join(HOME, 'sheet.csv'), 'البند,العدد\nنافق,4\n', 'utf8');

    await writeFile(
        join(HOME, 'tasks.json'),
        JSON.stringify(
            [
                {
                    id: 'read-and-log',
                    name: 'يفتح صفحة ويكتب ويقرا شيت',
                    steps: [
                        { type: 'open', url: 'http://127.0.0.1:8123/' },
                        { type: 'type', selector: '#msg', text: 'تقرير النافق النهاردة' },
                        { type: 'click', selector: '#send' },
                        { type: 'screenshot', name: 'after-send' },
                        { type: 'readSheet', path: 'sheet.csv', cell: 'B2' },
                        { type: 'appendRow', path: 'sheet.csv', values: ['نافق', '6'] },
                        { type: 'readSheet', path: 'sheet.csv', cell: 'B3' }
                    ]
                },
                {
                    id: 'needs-approval',
                    name: 'يبعت رسالة لمجموعة بعد موافقة',
                    steps: [
                        { type: 'open', url: 'http://127.0.0.1:8123/' },
                        {
                            type: 'approveThen',
                            preview: { recipient: 'مجموعة العمل', text: 'تقرير النافق النهاردة: ٦' },
                            action: { type: 'type', selector: '#msg', text: 'تقرير النافق النهاردة: ٦' }
                        },
                        { type: 'click', selector: '#send' },
                        { type: 'screenshot', name: 'sent-after-approval' }
                    ]
                }
            ],
            null,
            2
        ),
        'utf8'
    );

    const env = { ...process.env, AGENT_HOME: HOME, AGENT_HEADLESS: '1' };

    const first = await run('node', [AGENT, 'run', 'read-and-log'], { env, timeout: 90000 });
    const report = JSON.parse(first.stdout);
    assert.equal(report.status, 'done');
    const read1 = report.steps.find((step) => step.type === 'readSheet' && step.value === '4');
    assert.ok(read1, 'قرأ قيمة الخلية B2');
    const read2 = report.steps.filter((step) => step.type === 'readSheet').at(-1);
    assert.equal(read2.value, '6', 'الصف اللي اتضاف اتقرا صح');
    const shot = report.steps.find((step) => step.type === 'screenshot');
    assert.ok(existsSync(shot.file), 'الصورة اتسجلت');
    const csv = await readFile(join(HOME, 'sheet.csv'), 'utf8');
    assert.match(csv, /نافق,6/);

    const second = await run('node', [AGENT, 'run', 'needs-approval'], { env, timeout: 90000 });
    const paused = JSON.parse(second.stdout);
    assert.equal(paused.status, 'paused-for-approval');
    assert.ok(paused.pendingId);

    const pending = JSON.parse((await run('node', [AGENT, 'pending'], { env })).stdout);
    assert.equal(pending.length, 1);
    assert.equal(pending[0].preview.recipient, 'مجموعة العمل');
    assert.equal(pending[0].preview.text, 'تقرير النافق النهاردة: ٦');

    const approved = JSON.parse((await run('node', [AGENT, 'approve', paused.pendingId], { env, timeout: 90000 })).stdout);
    assert.equal(approved.status, 'done');
    assert.ok(approved.steps.some((step) => step.type === 'click'), 'الخطوة اللي بعد الموافقة اتنفذت');

    console.log(
        JSON.stringify(
            {
                ok: true,
                task1: { status: report.status, steps: report.steps.map((step) => step.type), read: [read1.value, read2.value] },
                task2: { pausedAt: paused.status, pendingId: paused.pendingId, afterApproval: approved.status }
            },
            null,
            2
        )
    );
} finally {
    server.close();
}
