// قايمة الفولدرات المسموح للوكيل يشتغل فيها. أي مسار برّاها مرفوض.
import { mkdir, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, isAbsolute, join, parse, resolve, sep } from 'node:path';

export function configPath(home) {
    return join(home, 'config.json');
}

export async function loadConfig(home) {
    const p = configPath(home);
    if (!existsSync(p)) return { folders: [] };
    try {
        const c = JSON.parse(await readFile(p, 'utf8'));
        return { folders: Array.isArray(c.folders) ? c.folders.filter((x) => typeof x === 'string') : [] };
    } catch {
        throw new Error('ملف الإعدادات تالف. مش هكتب فوقه، صلّحه أو امسحه: ' + p);
    }
}

async function saveConfig(home, cfg) {
    await mkdir(home, { recursive: true });
    const p = configPath(home);
    const tmp = p + '.tmp';
    await writeFile(tmp, JSON.stringify(cfg, null, 2), 'utf8');
    await rename(tmp, p);
}

export async function addFolder(home, input) {
    if (typeof input !== 'string' || input.trim() === '') throw new Error('اكتب مسار الفولدر.');
    const raw = input.trim().replace(/^"(.*)"$/, '$1');
    if (!isAbsolute(raw)) throw new Error('المسار لازم يكون كامل (مثلًا C:\\Users\\...).');
    let real;
    try {
        real = await realpath(resolve(raw));
        if (!(await stat(real)).isDirectory()) throw new Error('x');
    } catch {
        throw new Error('الفولدر ده مش موجود أو مش فولدر: ' + raw);
    }
    if (parse(real).root === real) throw new Error('مينفعش تضيف الدرايف كله. اختار فولدر الدورة نفسه.');
    const cfg = await loadConfig(home);
    if (cfg.folders.includes(real)) return { added: false, folders: cfg.folders };
    cfg.folders.push(real);
    await saveConfig(home, cfg);
    return { added: true, folders: cfg.folders };
}

export async function removeFolder(home, input) {
    const cfg = await loadConfig(home);
    cfg.folders = cfg.folders.filter((f) => f !== input);
    await saveConfig(home, cfg);
    return cfg.folders;
}

export function isInside(folder, path) {
    const f = folder.endsWith(sep) ? folder : folder + sep;
    return path === folder || path.startsWith(f);
}

// بيرجّع المسار الحقيقي لو جوه فولدر مسموح، وإلا بيرمي خطأ. بيفك الـsymlinks قبل الحكم.
export async function assertAllowed(folders, path) {
    let real;
    try {
        real = await realpath(path);
    } catch {
        throw new Error('الملف مش موجود: ' + path);
    }
    if (!folders.some((f) => isInside(f, real))) throw new Error('الملف ده برّه الفولدرات المسموحة: ' + path);
    return real;
}

export { dirname };
