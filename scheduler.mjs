// المجدول: كل مهمة بتسجّل اللي عملته والنتيجة. لو الجهاز كان مقفول أو نايم وقت الاستحقاق، بيتسجّل «فاتت» مش «اتنفذت».
import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const GRACE_MS = 3 * 60 * 1000;
export const DESTRUCTIVE = new Set(['shutdown']);

export class Store {
    constructor(home) {
        this.home = home;
        this.paths = { tasks: join(home, 'tasks-db.json'), history: join(home, 'history.jsonl'), chat: join(home, 'chat.jsonl'), state: join(home, 'state.json'), approvals: join(home, 'approvals.json'), cycle: join(home, 'cycle.json'), whatsapp: join(home, 'whatsapp.json') };
    }
    async init() {
        await mkdir(this.home, { recursive: true });
    }
    async readJson(key, fallback) {
        const p = this.paths[key];
        if (!existsSync(p)) return fallback;
        try {
            return JSON.parse(await readFile(p, 'utf8'));
        } catch {
            throw new Error(`الملف ${p} تالف، مش هكتب فوقه.`);
        }
    }
    async writeJson(key, value) {
        const p = this.paths[key];
        const tmp = p + '.tmp';
        await writeFile(tmp, JSON.stringify(value, null, 2), 'utf8');
        await rename(tmp, p);
    }
    async appendLine(key, obj) {
        await appendFile(this.paths[key], JSON.stringify(obj) + '\n', 'utf8');
    }
    async readLines(key, limit = 200) {
        const p = this.paths[key];
        if (!existsSync(p)) return [];
        const lines = (await readFile(p, 'utf8')).split('\n').filter(Boolean);
        return lines.slice(-limit).map((l) => {
            try {
                return JSON.parse(l);
            } catch {
                return { corrupt: true };
            }
        });
    }
}

const iso = (ms) => new Date(ms).toISOString();

export class Scheduler {
    constructor({ store, executors, folders = async () => [], intervalMs = 20000, now = () => Date.now() }) {
        Object.assign(this, { store, executors, getFolders: folders, intervalMs, now });
        this.timer = null;
    }
    async tasks() {
        return await this.store.readJson('tasks', []);
    }
    async saveTasks(t) {
        await this.store.writeJson('tasks', t);
    }
    async history(limit = 50) {
        return await this.store.readLines('history', limit);
    }
    async log(entry) {
        await this.store.appendLine('history', { at: iso(this.now()), ...entry });
    }
    async add({ title, action, dueAt, recurrence = 'once', timeOfDay = null }) {
        const tasks = await this.tasks();
        const destructive = DESTRUCTIVE.has(action.type);
        const task = { id: 't' + this.now().toString(36) + Math.random().toString(36).slice(2, 5), title, action, dueAt, recurrence, timeOfDay, status: destructive ? 'awaiting-confirmation' : 'scheduled', createdAt: iso(this.now()) };
        tasks.push(task);
        await this.saveTasks(tasks);
        await this.log({ taskId: task.id, event: 'created', title, dueAt: iso(dueAt), status: task.status });
        return task;
    }
    async setStatus(id, status, extra = {}) {
        const tasks = await this.tasks();
        const t = tasks.find((x) => x.id === id);
        if (!t) return null;
        Object.assign(t, { status }, extra);
        await this.saveTasks(tasks);
        return t;
    }
    async confirm(id) {
        const t = await this.setStatus(id, 'scheduled');
        if (t) await this.log({ taskId: id, event: 'confirmed', title: t.title });
        return t;
    }
    async cancel(id) {
        const t = await this.setStatus(id, 'cancelled');
        if (t) await this.log({ taskId: id, event: 'cancelled', title: t.title });
        return t;
    }
    nextDaily(t, from) {
        const [h, m] = t.timeOfDay.split(':').map(Number);
        const d = new Date(from);
        d.setHours(h, m, 0, 0);
        while (d.getTime() <= from) d.setDate(d.getDate() + 1);
        return d.getTime();
    }
    async tick() {
        const now = this.now();
        const state = await this.store.readJson('state', {});
        if (state.lastTick && now - state.lastTick > this.intervalMs * 3 + 5000) {
            await this.log({ event: 'gap', note: `التطبيق ماكانش شغال أو الجهاز كان نايم من ${iso(state.lastTick)} إلى ${iso(now)}. أي مهمة استحقت في الفترة دي بتتسجّل فاتت.` });
        }
        state.lastTick = now;
        await this.store.writeJson('state', state);
        const tasks = await this.tasks();
        let changed = false;
        for (const t of tasks) {
            if (!['scheduled', 'awaiting-confirmation'].includes(t.status) || t.dueAt > now) continue;
            const late = now - t.dueAt;
            let outcome;
            if (t.status === 'awaiting-confirmation') {
                outcome = { event: 'not-run', reason: 'مهمة خطيرة ماتأكدتش قبل ميعادها، فماتنفذتش.' };
            } else if (late > GRACE_MS) {
                outcome = { event: 'missed', reason: `فاتت: الميعاد كان ${iso(t.dueAt)} واتكشفت بعد ${Math.round(late / 60000)} دقيقة (الجهاز كان مقفول أو نايم، أو التطبيق واقف). ماتنفذتش.` };
            } else {
                try {
                    const result = await this.run(t);
                    outcome = { event: 'ran', result };
                } catch (e) {
                    outcome = { event: 'failed', reason: String(e && e.message ? e.message : e) };
                }
            }
            await this.log({ taskId: t.id, title: t.title, action: t.action.type, dueAt: iso(t.dueAt), ...outcome });
            if (t.recurrence === 'daily') t.dueAt = this.nextDaily(t, now);
            else t.status = outcome.event === 'ran' ? 'done' : outcome.event === 'failed' ? 'failed' : 'missed';
            t.lastOutcome = outcome.event;
            changed = true;
        }
        if (changed) await this.saveTasks(tasks);
    }
    async run(t) {
        const a = t.action;
        const folders = await this.getFolders();
        if (a.type === 'open') return await this.executors.open(a.target, folders);
        if (a.type === 'shutdown') return await this.executors.shutdown();
        if (a.type === 'prepare-report') return await this.executors.prepareReport(t, folders);
        throw new Error('نوع مهمة مش معروف: ' + a.type);
    }
    start() {
        void this.tick().catch(() => {});
        this.timer = setInterval(() => void this.tick().catch(() => {}), this.intervalMs);
    }
    stop() {
        if (this.timer) clearInterval(this.timer);
    }
}
