// وكيل سطح المكتب: بيشغّل مهام مجدولة على الجهاز، بيفتح المتصفح ويتصرف، وبيسجّل كل خطوة بصورة.
// أي خطوة بتكتب كلام لبني آدم باسم صاحب الجهاز لازم تتوقف للموافقة قبل التنفيذ.
import { mkdir, readFile, readdir, writeFile, appendFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

const ROOT = process.env.AGENT_HOME || dirname(new URL(import.meta.url).pathname);
const TASKS_FILE = join(ROOT, 'tasks.json');
const RUNS_DIR = join(ROOT, 'runs');
const PENDING_DIR = join(ROOT, 'pending');
const HEADLESS = process.env.AGENT_HEADLESS === '1';
const CHROME = process.env.AGENT_CHROME || '';
const PROFILE = join(ROOT, 'profile');

class PauseError extends Error {
    constructor(pendingId) {
        super('بانتظار موافقة');
        this.pendingId = pendingId;
    }
}

function nowKey(date = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function stamp(date = new Date()) {
    return `${nowKey(date)}-${String(date.getHours()).padStart(2, '0')}${String(date.getMinutes()).padStart(2, '0')}${String(date.getSeconds()).padStart(2, '0')}`;
}

export async function loadTasks(path = TASKS_FILE) {
    if (!existsSync(path)) return [];
    const raw = await readFile(path, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : parsed.tasks || [];
}

async function findChrome() {
    if (CHROME) return CHROME;
    const candidates = [
        '/usr/bin/google-chrome-stable',
        '/usr/bin/google-chrome',
        '/usr/bin/chromium',
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        (process.env.LOCALAPPDATA || '') + '\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
    ];
    for (const candidate of candidates) if (existsSync(candidate)) return candidate;
    throw new Error('مالقيتش كروم على الجهاز. حدد المسار في AGENT_CHROME.');
}

async function readSheetCell(path, ref) {
    const module = await import('./lib/sheet/index.js');
    const bytes = new Uint8Array(await readFile(path));
    const result = await module.readSpreadsheet({ name: path.split(/[\\/]/).pop(), bytes });
    const table = result.tables[0];
    const match = /^([A-Z]+)(\d+)$/.exec(ref);
    if (!match) throw new Error(`مرجع خلية غير صالح: ${ref}`);
    const col = match[1].split('').reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
    const row = Number(match[2]) - 2; // الصف الأول عناوين
    const cell = table.rows[row] ? table.rows[row][col] : undefined;
    return cell ? cell.text : '';
}

async function appendCsvRow(path, values) {
    const line = values.map((value) => (/[",\n]/.test(String(value)) ? `"${String(value).replace(/"/g, '""')}"` : String(value))).join(',');
    const prefix = existsSync(path) ? '' : '';
    await appendFile(path, `${prefix}${line}\n`, 'utf8');
}

export async function runTask(task, options = {}) {
    const runId = `${task.id}-${stamp()}`;
    const runDir = join(RUNS_DIR, runId);
    await mkdir(runDir, { recursive: true });
    await mkdir(PENDING_DIR, { recursive: true });
    const report = { runId, taskId: task.id, name: task.name, startedAt: new Date().toISOString(), steps: [], status: 'running' };
    let browser = null;
    let page = null;
    let lastUrl = null;
    try {
        for (let index = 0; index < task.steps.length; index++) {
            const step = task.steps[index];
            const record = { index, type: step.type, at: new Date().toISOString() };
            if (step.type === 'open') {
                if (!browser) {
                    browser = await puppeteer.launch({
                        executablePath: await findChrome(),
                        headless: HEADLESS,
                        userDataDir: PROFILE,
                        defaultViewport: { width: 1280, height: 800 },
                        args: ['--no-sandbox', '--disable-gpu']
                    });
                    page = await browser.newPage();
                }
                await page.goto(step.url, { waitUntil: 'load', timeout: 60000 });
                record.url = step.url;
                lastUrl = step.url;
            } else if (step.type === 'type') {
                if (!page) throw new Error('مفيش صفحة مفتوحة');
                await page.waitForSelector(step.selector, { timeout: 30000 });
                await page.click(step.selector);
                if (step.clear) await page.$eval(step.selector, (el) => (el.value = ''));
                await page.type(step.selector, step.text, { delay: 20 });
                record.selector = step.selector;
            } else if (step.type === 'click') {
                if (!page) throw new Error('مفيش صفحة مفتوحة');
                await page.waitForSelector(step.selector, { timeout: 30000 });
                await page.click(step.selector);
                record.selector = step.selector;
            } else if (step.type === 'wait') {
                await new Promise((r) => setTimeout(r, step.ms ?? 1000));
                record.ms = step.ms ?? 1000;
            } else if (step.type === 'readSheet') {
                record.value = await readSheetCell(resolve(ROOT, step.path), step.cell);
            } else if (step.type === 'appendRow') {
                await appendCsvRow(resolve(ROOT, step.path), step.values);
                record.path = step.path;
            } else if (step.type === 'screenshot') {
                const file = join(runDir, `${index}-${step.name || 'shot'}.png`);
                if (page) await page.screenshot({ path: file });
                record.file = file;
            } else if (step.type === 'approveThen') {
                // مفيش تنفيذ قبل الموافقة: بنسجّل الطلب ونوقف المهمة هنا.
                const pendingId = `${task.id}-${index}-${stamp()}`;
                const pending = {
                    id: pendingId,
                    runId,
                    taskId: task.id,
                    stepIndex: index,
                    createdAt: new Date().toISOString(),
                    preview: step.preview || null,
                    action: { ...step.action, url: step.action.url || lastUrl },
                    resumeFrom: { steps: task.steps.slice(index + 1), context: step.context || null }
                };
                await writeFile(join(PENDING_DIR, `${pendingId}.json`), JSON.stringify(pending, null, 2), 'utf8');
                report.status = 'paused-for-approval';
                report.pendingId = pendingId;
                throw new PauseError(pendingId);
            } else {
                throw new Error(`خطوة مش معروفة: ${step.type}`);
            }
            report.steps.push(record);
        }
        report.status = 'done';
    } catch (error) {
        if (!(error instanceof PauseError)) {
            report.status = 'failed';
            report.error = String(error && error.message ? error.message : error);
        }
    } finally {
        if (browser) await browser.close();
        report.finishedAt = new Date().toISOString();
        await writeFile(join(runDir, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
        await appendFile(join(RUNS_DIR, 'index.jsonl'), `${JSON.stringify({ runId, taskId: task.id, status: report.status, at: report.finishedAt })}\n`, 'utf8');
    }
    return report;
}

export async function listPending() {
    if (!existsSync(PENDING_DIR)) return [];
    const files = await readdir(PENDING_DIR);
    const items = [];
    for (const file of files.filter((name) => name.endsWith('.json'))) {
        items.push(JSON.parse(await readFile(join(PENDING_DIR, file), 'utf8')));
    }
    return items.sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
}

export async function approve(pendingId) {
    const file = join(PENDING_DIR, `${pendingId}.json`);
    const pending = JSON.parse(await readFile(file, 'utf8'));
    const task = {
        id: pending.taskId,
        name: `تنفيذ موافَق عليه ${pending.taskId}`,
        steps: [{ type: 'open', url: pending.action.url }, { type: pending.action.type, selector: pending.action.selector, text: pending.action.text }, ...pending.resumeFrom.steps]
    };
    const report = await runTask(task);
    await writeFile(file.replace(/\.json$/, '.approved.json'), JSON.stringify({ pending, approvedAt: new Date().toISOString(), report }, null, 2), 'utf8');
    return report;
}

export function startScheduler({ intervalMs = 20000, log = console.log } = {}) {
    const done = new Set();
    const tick = async () => {
        let tasks = [];
        try {
            tasks = await loadTasks();
        } catch (error) {
            log(`مشكلة في قراءة المهام: ${error.message}`);
            return;
        }
        const now = new Date();
        const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        for (const task of tasks) {
            if (!task.at || task.enabled === false) continue;
            const key = `${task.id}@${nowKey(now)}@${task.at}`;
            if (task.at !== hhmm || done.has(key)) continue;
            done.add(key);
            log(`بشغّل ${task.name || task.id}`);
            const report = await runTask(task);
            log(`خلصت ${task.id}: ${report.status}${report.error ? ` (${report.error})` : ''}`);
        }
    };
    const timer = setInterval(tick, intervalMs);
    void tick();
    return () => clearInterval(timer);
}

if (process.argv[1] && process.argv[1].endsWith('agent.mjs')) {
    const mode = process.argv[2] || 'schedule';
    if (mode === 'run') {
        const tasks = await loadTasks();
        const task = tasks.find((item) => item.id === process.argv[3]);
        if (!task) {
            console.error('مفيش مهمة بالاسم ده');
            process.exit(2);
        }
        const report = await runTask(task);
        console.log(JSON.stringify(report, null, 2));
        process.exit(report.status === 'failed' ? 1 : 0);
    } else if (mode === 'login') {
        const browser = await puppeteer.launch({ executablePath: await findChrome(), headless: false, userDataDir: PROFILE, defaultViewport: null, args: ['--no-sandbox'] });
        const page = await browser.newPage();
        await page.goto('https://web.whatsapp.com/', { waitUntil: 'load', timeout: 60000 });
        console.log('امسح الـQR من واتساب على تليفونك، وبعدها اقفل النافذة.');
        await new Promise((resolve) => browser.on('disconnected', resolve));
    } else if (mode === 'analyze') {
        const { analyzeFolder, renderReport } = await import('./analyst.mjs');
        const folder = process.argv[3];
        if (!folder) { console.error('اكتب مسار الفولدر بعد analyze'); process.exit(2); }
        const { loadRoleOverrides } = await import('./chat.mjs');
        const text = renderReport(await analyzeFolder(folder, { overrides: await loadRoleOverrides(ROOT) }));
        await mkdir(RUNS_DIR, { recursive: true });
        await writeFile(join(RUNS_DIR, `report-${stamp()}.txt`), text, 'utf8');
        console.log(text);
    } else if (mode === 'serve') {
        const { startServer } = await import('./server.mjs');
        try {
            const app = await startServer({ home: ROOT, port: 8765 });
            console.log('منصور شغال على ' + app.url);
        } catch (e) {
            if (e && e.code === 'EADDRINUSE') {
                console.log('منصور شغال بالفعل.');
                process.exit(0);
            }
            throw e;
        }
    } else if (mode === 'pending') {
        console.log(JSON.stringify(await listPending(), null, 2));
    } else if (mode === 'approve') {
        console.log(JSON.stringify(await approve(process.argv[3]), null, 2));
    } else {
        console.log('الوكيل شغال. سايب المهام المجدولة.');
        startScheduler();
    }
}
