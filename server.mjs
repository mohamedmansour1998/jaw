// منصور: واجهة محلية (127.0.0.1 بس) فيها شاشة الفولدرات ولوحة المحادثة والمهام.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { addFolder, assertAllowed, loadConfig, removeFolder } from './config.mjs';
import { Chat, loadRoleOverrides } from './chat.mjs';
import { Scheduler, Store } from './scheduler.mjs';
import { analyzeFolder, renderReport } from './analyst.mjs';
import { renderCycle } from './cycle.mjs';

export const APP_NAME = 'منصور';

function detached(cmd, args) {
    return new Promise((resolve, reject) => {
        const p = spawn(cmd, args, { detached: true, stdio: 'ignore', shell: false });
        p.on('error', reject);
        p.on('spawn', () => {
            p.unref();
            resolve();
        });
    });
}

export function realExecutors(home) {
    return {
        async open(target, folders) {
            if (!/^https?:\/\//i.test(target)) await assertAllowed(folders, target);
            if (process.platform === 'win32') await detached('rundll32', ['url.dll,FileProtocolHandler', target]);
            else if (process.platform === 'darwin') await detached('open', [target]);
            else await detached('xdg-open', [target]);
            return `فتحت ${target} بالمشغّل الافتراضي. (مش بتأكد إنه فعلًا اشتغل صوت/فيديو، ده فتح بس)`;
        },
        async shutdown() {
            if (process.platform !== 'win32') throw new Error('الإغلاق مدعوم على ويندوز بس.');
            await detached('shutdown', ['/s', '/t', '60', '/c', 'منصور: إغلاق مجدول. للإلغاء: shutdown /a']);
            return 'بدأ العدّ لإغلاق الجهاز بعد 60 ثانية. للإلغاء: shutdown /a';
        },
        async prepareReport(task, folders) {
            if (!folders.length) throw new Error('مفيش فولدرات مسموحة.');
            const parts = [];
            const overrides = await loadRoleOverrides(home);
            for (const f of folders) parts.push(renderReport(await analyzeFolder(f, { overrides })));
            const text = parts.join('\n\n');
            const store = new Store(home);
            const approvals = await store.readJson('approvals', []);
            const item = { id: 'a' + Date.now().toString(36), createdAt: new Date().toISOString(), taskId: task.id, recipient: task.action.recipient || null, text, status: 'awaiting-approval' };
            approvals.push(item);
            await store.writeJson('approvals', approvals);
            await mkdir(join(home, 'runs'), { recursive: true });
            await writeFile(join(home, 'runs', `draft-${item.id}.txt`), text, 'utf8');
            return `المسودة جاهزة (${item.id}) ومستنية موافقتك. مفيش حاجة اتبعتت. إرسال واتساب نفسه لسه مش متوصّل في النسخة دي.`;
        }
    };
}

const PAGE = (token, name) => `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name}</title>
<style>
:root{--bg:#f6f1ec;--card:#fff;--ink:#2b2320;--mute:#6b5d55;--acc:#2f6f4f;--line:#e8dcd2}
*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;font-family:"Segoe UI",system-ui,sans-serif;background:var(--bg);color:var(--ink);height:100vh;display:flex;flex-direction:column}
header{background:var(--acc);color:#fff;padding:12px 18px;font-size:20px;font-weight:700;display:flex;justify-content:space-between;align-items:center}
header small{font-weight:400;font-size:13px;opacity:.85}
main{flex:1;display:flex;min-height:0}
#chat{flex:1;display:flex;flex-direction:column;min-width:0}
#msgs{flex:1;overflow:auto;padding:16px;display:flex;flex-direction:column;gap:10px}
.m{max-width:80%;padding:10px 14px;border-radius:14px;white-space:pre-wrap;line-height:1.7;font-size:15px}
.m.user{align-self:flex-start;background:#dcefe3}.m.assistant{align-self:flex-end;background:var(--card);border:1px solid var(--line)}
form{display:flex;gap:8px;padding:12px;border-top:1px solid var(--line);background:var(--card)}
input[type=text]{flex:1;padding:12px;font-size:16px;border:1px solid var(--line);border-radius:10px}
button{padding:10px 16px;border:0;border-radius:10px;background:var(--acc);color:#fff;font-size:15px;cursor:pointer}button.alt{background:#8a7a70}
aside{width:320px;border-inline-start:1px solid var(--line);background:var(--card);overflow:auto;padding:14px;font-size:14px}
aside h3{margin:14px 0 6px;font-size:15px}aside .it{padding:6px 0;border-bottom:1px dashed var(--line);color:var(--mute)}
#folders{max-width:640px;margin:40px auto;padding:24px;background:var(--card);border-radius:16px;border:1px solid var(--line)}
#folders h2{margin-top:0}.f{display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--line);direction:ltr}
.row{display:flex;gap:8px;margin:14px 0}.err{color:#a02020;margin:8px 0}
</style></head><body>
<header><span id="title">${name}</span><small id="sub"></small></header>
<div id="folders" hidden><h2>اختار الفولدرات اللي ${name} يشتغل فيها</h2>
<p>${name} بيقرا ويكتب جوه الفولدرات دي بس. ضيف فولدر واحد واحد.</p>
<div id="flist"></div><div class="row"><input type="text" id="path" dir="ltr" placeholder="C:\\Users\\...\\دورة"><button id="add">ضيف</button><button class="alt" id="pick">اختار من نافذة</button></div>
<div class="err" id="ferr"></div><button id="done" hidden>ابدأ</button></div>
<main id="app" hidden><section id="chat"><div id="msgs"></div><form id="f"><input type="text" id="txt" placeholder="اكتب أمر: عنبر 1 نافق 7، أو شغّل القرآن الساعة 6 الصبح" autocomplete="off"><button>ابعت</button></form></section>
<aside><h3>صورة الدورة</h3><div id="cycle" style="white-space:pre-wrap;line-height:1.7"></div><button class="alt" id="cyc" style="margin-top:6px">حدّث</button><h3>الفولدرات</h3><div id="sf"></div><button class="alt" id="manage" style="margin-top:6px">تعديل الفولدرات</button><h3>المهام</h3><div id="tasks"></div><h3>مستنية موافقتك</h3><div id="appr"></div><h3>السجل</h3><div id="hist"></div></aside></main>
<script>
const T=${JSON.stringify(token)};let showFolders=true;
const $=s=>document.querySelector(s);
async function api(p,o={}){const r=await fetch('/api/'+p,{method:o.method||'GET',headers:{'X-Token':T,'Content-Type':'application/json'},body:o.body?JSON.stringify(o.body):undefined});const j=await r.json();if(!r.ok)throw new Error(j.error||'خطأ');return j}
function esc(s){return String(s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))}
async function refresh(){const s=await api('state');
 const need=s.folders.length===0||showFolders;$('#folders').hidden=!need;$('#app').hidden=need;
 $('#flist').innerHTML=s.folders.map(f=>'<div class="f"><span>'+esc(f)+'</span><button class="alt" data-rm="'+esc(f)+'">شيل</button></div>').join('')||'<p>لسه مفيش فولدرات.</p>';
 $('#done').hidden=s.folders.length===0;
 $('#sf').innerHTML=s.folders.map(f=>'<div class="it" dir="ltr">'+esc(f)+'</div>').join('');
 $('#msgs').innerHTML=s.chat.map(m=>'<div class="m '+m.role+'">'+esc(m.text)+'</div>').join('');
 $('#tasks').innerHTML=s.tasks.map(t=>'<div class="it">'+esc(t.title)+' — '+new Date(t.dueAt).toLocaleString('ar-EG')+(t.status==='awaiting-confirmation'?' [مستنية «أكد»]':'')+'</div>').join('')||'<div class="it">مفيش</div>';
 $('#appr').innerHTML=s.approvals.map(a=>'<div class="it">مسودة '+esc(a.id)+(a.recipient?' إلى '+esc(a.recipient):'')+'</div>').join('')||'<div class="it">مفيش</div>';
 $('#hist').innerHTML=s.history.slice(-12).reverse().map(h=>'<div class="it">'+esc((h.title||'')+' · '+h.event+(h.reason?' · '+h.reason:'')+(h.result?' · '+h.result:'')+(h.note?' '+h.note:''))+'</div>').join('');
 $('#cycle').textContent=s.cycleText||'';
 $('#sub').textContent=s.folders.length+' فولدر';const m=$('#msgs');m.scrollTop=m.scrollHeight;window.__ready=true}
document.addEventListener('click',async e=>{const rm=e.target.getAttribute&&e.target.getAttribute('data-rm');if(rm){await api('folders/remove',{method:'POST',body:{path:rm}});refresh()}});
$('#add').onclick=async()=>{$('#ferr').textContent='';try{await api('folders',{method:'POST',body:{path:$('#path').value}});$('#path').value='';refresh()}catch(e){$('#ferr').textContent=e.message}};
$('#pick').onclick=async()=>{$('#ferr').textContent='';try{const r=await api('pick',{method:'POST'});if(r.path){$('#path').value=r.path}}catch(e){$('#ferr').textContent=e.message}};
$('#done').onclick=()=>{showFolders=false;refresh()};
$('#cyc').onclick=async()=>{const r=await api('cycle',{method:'POST'});$('#cycle').textContent=r.text};$('#manage').onclick=()=>{showFolders=true;refresh()};
$('#f').onsubmit=async e=>{e.preventDefault();const v=$('#txt').value.trim();if(!v)return;$('#txt').value='';await api('chat',{method:'POST',body:{text:v}});refresh()};
refresh();setInterval(refresh,4000);
</script></body></html>`;

export async function startServer({ home, port = 8765, executors = realExecutors(home), intervalMs = 20000, now = () => Date.now(), pickFolder = null } = {}) {
    const store = new Store(home);
    await store.init();
    const getFolders = async () => (await loadConfig(home)).folders;
    const scheduler = new Scheduler({ store, executors, folders: getFolders, intervalMs, now });
    const chat = new Chat({ store, scheduler, home, getFolders });
    const token = randomBytes(16).toString('hex');
    let listenPort = port;
    const json = (res, code, obj) => {
        res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(obj));
    };
    const server = createServer(async (req, res) => {
        try {
            const host = req.headers.host || '';
            if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host)) return json(res, 403, { error: 'host' });
            if (req.method === 'GET' && req.url === '/') {
                res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
                return res.end(PAGE(token, APP_NAME));
            }
            if (!req.url.startsWith('/api/')) return json(res, 404, { error: 'not found' });
            if (req.headers['x-token'] !== token) return json(res, 403, { error: 'token' });
            let body = {};
            if (req.method === 'POST') {
                const chunks = [];
                let size = 0;
                for await (const c of req) {
                    size += c.length;
                    if (size > 100000) return json(res, 413, { error: 'كبير' });
                    chunks.push(c);
                }
                if (chunks.length) body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            }
            const route = req.url.slice(5);
            if (route === 'state') {
                return json(res, 200, {
                    folders: await getFolders(),
                    chat: await store.readLines('chat', 100),
                    tasks: (await scheduler.tasks()).filter((t) => ['scheduled', 'awaiting-confirmation'].includes(t.status)),
                    approvals: (await store.readJson('approvals', [])).filter((a) => a.status === 'awaiting-approval'),
                    history: await scheduler.history(30),
                    cycleText: await (async () => { const c = await store.readJson('cycle', null); return c ? renderCycle(c) : 'لسه مفيش صورة دورة. سجّل أول قراءة أو اضغط «حدّث».'; })()
                });
            }
            if (route === 'cycle' && req.method === 'POST') return json(res, 200, { text: await chat.cycleText(await getFolders(), true) });
            if (route === 'folders' && req.method === 'POST') return json(res, 200, await addFolder(home, body.path));
            if (route === 'folders/remove' && req.method === 'POST') return json(res, 200, { folders: await removeFolder(home, body.path) });
            if (route === 'pick' && req.method === 'POST') {
                if (pickFolder) return json(res, 200, { path: await pickFolder() });
                if (process.platform !== 'win32') return json(res, 501, { error: 'نافذة الاختيار على ويندوز بس. اكتب المسار.' });
                const ps = "Add-Type -AssemblyName System.Windows.Forms; $d=New-Object System.Windows.Forms.FolderBrowserDialog; if($d.ShowDialog() -eq 'OK'){[Console]::OutputEncoding=[Text.Encoding]::UTF8; Write-Output $d.SelectedPath}";
                const out = await new Promise((resolve, reject) => {
                    const p = spawn('powershell', ['-NoProfile', '-STA', '-Command', ps]);
                    let o = '';
                    p.stdout.on('data', (d) => (o += d));
                    p.on('error', reject);
                    p.on('close', () => resolve(o.trim()));
                });
                return json(res, 200, { path: out });
            }
            if (route === 'chat' && req.method === 'POST') {
                if (typeof body.text !== 'string' || !body.text.trim()) return json(res, 400, { error: 'رسالة فاضية' });
                return json(res, 200, { reply: await chat.handle(body.text.slice(0, 2000)) });
            }
            return json(res, 404, { error: 'not found' });
        } catch (e) {
            json(res, 500, { error: String(e && e.message ? e.message : e) });
        }
    });
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', resolve);
    });
    listenPort = server.address().port;
    scheduler.start();
    return { server, scheduler, chat, store, port: listenPort, token, url: `http://127.0.0.1:${listenPort}/`, close: async () => { scheduler.stop(); await new Promise((r) => server.close(r)); } };
}
