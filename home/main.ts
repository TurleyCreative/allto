import '../lib/page.css';
import './home.css';
import { Allto, redLineImage, esc, when, type TeamStatus, type TeamProject } from '../lib/allto';

// The allto intro opens the whole process (once per session).
Allto.playIntro();
Allto.mountSwitcher(document.getElementById('alltoBar'), {});
Allto.mountProjectChip(document.getElementById('alltoChip'));

const ACCENT: Record<string, string> = { consultation: '#e77851', present: '#82c0e9', ultrahand: '#78bc43' };
const STATUS: Record<string, string> = { consultation: 'In use', present: 'Starter', ultrahand: 'New' };

function renderProject() {
  const p = Allto.project();
  const img = redLineImage(p);
  const host = document.getElementById('project')!;
  host.innerHTML = p.updatedAt
    ? `${img ? `<img src="${img}" alt="The red line on a map">` : '<div class="noimg">No red line yet</div>'}
       <div>
         <p class="label">Current project</p>
         <h2>${esc(p.name || 'Untitled project')}</h2>
         <dl>
           ${p.place ? `<dt>Place</dt><dd>${esc(p.place)}</dd>` : ''}
           <dt>Red line</dt><dd>${p.redLine ? 'Drawn, and shared with every product' : 'Not drawn yet'}</dd>
           <dt>Updated</dt><dd>${esc(when(p))}</dd>
         </dl>
         <div class="row">
           <a class="btn" href="${Allto.url(p.source || 'ultrahand')}">Carry on in ${esc(Allto.productLabel(p.source || 'ultrahand'))}</a>
           <button class="btn ghost" id="forget">Start a new project</button>
         </div>
       </div>`
    : `<div class="noimg">Your red line will show here</div>
       <div>
         <p class="label">No project yet</p>
         <h2>Start with a site</h2>
         <p class="muted">Draw a red line in Place or Consultation. Every allto product picks it up from there.</p>
         <div class="row"><a class="btn" href="${Allto.url('ultrahand')}">Start in Place</a><a class="btn ghost" href="${Allto.url('consultation')}">Start in Consultation</a></div>
       </div>`;
  document.getElementById('forget')?.addEventListener('click', () => {
    if (!confirm('Start a new project? The shared red line and name are cleared. Each product keeps its own saved work until you change it there.')) return;
    Allto.clear();
    renderProject();
  });
}

document.getElementById('products')!.innerHTML = Allto.PRODUCTS.map(
  (p) => `<a class="product card" href="${Allto.url(p.id)}" style="--accent:${ACCENT[p.id]}">
      <span class="tag">${STATUS[p.id]}</span>
      <h2><span class="muted">allto:</span> ${esc(p.label)}</h2>
      <p class="muted">${esc(p.blurb)}</p>
      <span class="go">Open ${esc(p.label)} →</span>
    </a>`,
).join('');

renderProject();
Allto.onChange(renderProject);

// ---------------------------------------------------------------- team projects
// The shared list, kept by the allto Worker (workers/allto/src/projects.js). Hidden where there is none
// (a local copy, GitHub Pages).
const C = Allto.cloud;
const tp = {
  host: document.getElementById('projects') as HTMLElement,
  list: document.getElementById('tpList') as HTMLElement,
  note: document.getElementById('tpNote') as HTMLElement,
  add: document.getElementById('tpAdd') as HTMLButtonElement,
  search: document.getElementById('tpSearch') as HTMLInputElement,
  team: document.getElementById('tpTeam') as HTMLDetailsElement,
  teamBody: document.getElementById('tpTeamBody') as HTMLElement,
};
let tpState: TeamStatus | null = null;
const PRODUCT_LABEL: Record<string, string> = { consultation: 'Consultation', present: 'Present', place: 'Place' };

function ringOf(rl: string): number[][] | undefined {
  try { const r = JSON.parse(rl); return Array.isArray(r) && r.length > 3 ? r : undefined; } catch { return undefined; }
}

function renderList() {
  const st = tpState;
  if (!st) return;
  const q = tp.search.value.trim().toLowerCase();
  const here = C.link();
  const admin = st.me.role === 'admin';
  const items = st.projects.filter((p) => !q || `${p.name} ${p.place} ${p.updatedBy}`.toLowerCase().includes(q));
  tp.list.innerHTML = items.length
    ? items.map((p) => {
        const img = redLineImage({ redLine: ringOf(p.redLine) }, 480, 270);
        const isHere = here && here.id === p.id;
        const tags = (p.products || '').split(',').filter(Boolean).map((t) => `<span class="tp-tag">${esc(PRODUCT_LABEL[t] || t)}</span>`).join('');
        return `<article class="tp-card${isHere ? ' here' : ''}" data-id="${esc(p.id)}">
          <div class="tp-thumb">${img ? `<img src="${img}" alt="" loading="lazy">` : 'No red line'}</div>
          <div class="tp-body">
            <h3>${esc(p.name)}</h3>
            ${p.place ? `<div class="tp-meta">${esc(p.place)}</div>` : ''}
            <div class="tp-tags">${isHere ? '<span class="tp-tag here">Open in this browser</span>' : ''}${tags}</div>
            <div class="tp-meta">Saved by ${esc(C.nameOf(p.updatedBy))}, ${esc(C.ago(p.updatedAt))}</div>
            <div class="tp-acts"><button class="btn" type="button" data-act="open">${isHere ? 'Reopen' : 'Open'}</button><button class="btn ghost more" type="button" data-act="more" aria-label="More for ${esc(p.name)}">More</button></div>
          </div></article>`;
      }).join('')
    : `<p class="tp-empty">${q ? 'No projects match that search.' : admin ? 'No team projects yet. Open a project in Consultation, Present or Place, then press Add the current project (or Save, then Add to team projects).' : 'No team projects yet. An admin adds them.'}</p>`;
  tp.add.hidden = !admin;
  const l = C.link();
  tp.add.textContent = l ? 'Save the current project' : 'Add the current project';
}

function renderNote() {
  const st = tpState!;
  if (!st.storage) {
    tp.note.innerHTML = '<div class="tp-note warn"><span>Team projects aren’t switched on yet: allto’s Cloudflare account has no project storage (R2). An admin can switch it on: see docs/cloudflare.md. Until then, save projects as .allto files.</span></div>';
    return;
  }
  if (st.canClaim) {
    tp.note.innerHTML = '<div class="tp-note"><span>Nobody is an allto admin yet, so everyone can add, change and delete team projects. Make yourself the admin to choose who can change designs.</span><button class="btn" type="button" id="tpClaim">Make me the admin</button></div>';
    document.getElementById('tpClaim')!.onclick = async () => {
      const a = await Allto.ui.dialog({ title: 'Make yourself the allto admin?', text: 'You’ll choose who else is an admin. Everyone else becomes an editor: they can open and save team projects but only change the words, not the design.', buttons: [{ id: 'ok', label: 'Make me the admin', primary: true }, { id: 'cancel', label: 'Cancel' }] });
      if (a.id !== 'ok') return;
      try { await C.claim(); Allto.notify('You’re the allto admin'); load(true); } catch (e: any) { alert(e.message); }
    };
    return;
  }
  tp.note.innerHTML = st.me.role === 'editor'
    ? '<div class="tp-note"><span>You’re an editor: open a project and change its words, then save it back here. An admin adds projects and changes designs.</span></div>'
    : '';
}

async function renderTeam() {
  const st = tpState!;
  tp.team.hidden = !(st.storage && st.me.role === 'admin' && !st.canClaim);
  if (tp.team.hidden || !tp.team.open) return;
  tp.teamBody.innerHTML = '<p class="muted">Loading…</p>';
  try {
    const t = await C.team();
    const rows = Object.entries(t.members).sort((a, b) => a[0].localeCompare(b[0]));
    const fixed = t.admins.filter((e) => !t.members[e]);
    tp.teamBody.innerHTML = `<p class="muted">Admins set up and design sites: they add, delete and restyle projects and manage this list. Editors open and save team projects but only change the words. Anyone not listed here is an editor.</p>
      <table><thead><tr><th>Email</th><th>Role</th><th></th></tr></thead><tbody>
      ${fixed.map((e) => `<tr><td>${esc(e)}</td><td>Admin</td><td class="muted">Set in the Worker’s settings</td></tr>`).join('')}
      ${rows.map(([e, r]) => `<tr data-email="${esc(e)}"><td>${esc(e)}${e === st.me.email ? ' <span class="muted">(you)</span>' : ''}</td><td><select data-role aria-label="Role for ${esc(e)}"><option value="admin"${r === 'admin' ? ' selected' : ''}>Admin</option><option value="editor"${r === 'editor' ? ' selected' : ''}>Editor</option></select></td><td><button class="tp-link" type="button" data-remove>Remove</button></td></tr>`).join('')}
      </tbody></table>
      <div class="add"><input type="email" id="tpNewEmail" placeholder="name@turley.co.uk" aria-label="Email to add"><select id="tpNewRole" aria-label="Role"><option value="admin">Admin</option><option value="editor">Editor</option></select><button class="btn" type="button" id="tpNewAdd">Add</button></div>`;
    const save = async (members: Record<string, 'admin' | 'editor'>) => {
      try { await C.setTeam(members); Allto.notify('Team updated'); } catch (e: any) { alert(e.message); }
      await load(true);
    };
    tp.teamBody.querySelectorAll<HTMLElement>('tr[data-email]').forEach((tr) => {
      const e = tr.dataset.email!;
      tr.querySelector<HTMLSelectElement>('[data-role]')!.onchange = (ev) => save({ ...t.members, [e]: (ev.target as HTMLSelectElement).value as 'admin' | 'editor' });
      tr.querySelector<HTMLButtonElement>('[data-remove]')!.onclick = () => { const m = { ...t.members }; delete m[e]; save(m); };
    });
    document.getElementById('tpNewAdd')!.onclick = () => {
      const e = (document.getElementById('tpNewEmail') as HTMLInputElement).value.trim().toLowerCase();
      if (!/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(e)) { alert('Type an email address, like name@turley.co.uk.'); return; }
      save({ ...t.members, [e]: (document.getElementById('tpNewRole') as HTMLSelectElement).value as 'admin' | 'editor' });
    };
  } catch (e: any) { tp.teamBody.innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
}

async function load(fresh = false) {
  const st = await C.status(fresh);
  if (!st) { tp.host.hidden = true; return; }
  tpState = st;
  tp.host.hidden = false;
  renderNote();
  renderList();
  renderTeam();
  if (location.hash === '#projects' && !fresh) tp.host.scrollIntoView({ block: 'start' });
}

tp.search.addEventListener('input', renderList);
tp.team.addEventListener('toggle', () => renderTeam());
tp.add.addEventListener('click', async () => {
  const done = await C.save(C.link() ? {} : { asNew: true });
  if (done) load(true);
});
tp.list.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]');
  if (!b || !tpState) return;
  const id = b.closest<HTMLElement>('[data-id]')!.dataset.id!;
  const p = tpState.projects.find((x) => x.id === id)!;
  if (b.dataset.act === 'open') { C.open(id, { name: p.name }); return; }
  const admin = tpState.me.role === 'admin';
  Allto.ui.menu(b, [
    { label: 'Earlier versions…', sub: 'Every save keeps the one before (the last 20)', run: () => versions(p) },
    { label: 'Download a .allto file', sub: 'A copy to keep or send', run: () => { C.download(id, p.name).catch((err: any) => alert(err.message)); } },
    { label: 'Delete from the list…', sub: admin ? 'An admin can bring it back from Cloudflare if needed' : 'Only an admin can delete', disabled: !admin, run: () => remove(p) },
  ]);
});

async function versions(p: TeamProject) {
  let vs: { v: string; savedAt: string; savedBy: string }[] = [];
  try { vs = await C.versions(p.id); } catch (e: any) { alert(e.message); return; }
  const a = await Allto.ui.dialog({
    title: `Earlier versions of “${p.name}”`,
    text: vs.length
      ? `Open one to look at it; save it to make it the current version again.</p><ul class="tp-vers">${vs.map((v) => `<li><span>${esc(v.savedAt ? new Date(v.savedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : v.v)}<br><span class="muted">saved by ${esc(C.nameOf(v.savedBy))}</span></span><button type="button" data-a="v:${esc(v.v)}">Open</button></li>`).join('')}</ul><p style="display:none">`
      : 'There are no earlier versions yet: one is kept each time the project is saved again.',
    buttons: [{ id: 'cancel', label: 'Close' }],
  });
  if (a.id.startsWith('v:')) C.openVersion(p.id, a.id.slice(2), { name: p.name });
}

async function remove(p: TeamProject) {
  const a = await Allto.ui.dialog({ title: `Delete “${p.name}”?`, text: 'It goes from the team list for everyone. Copies already open in someone’s browser stay there until they start something else.', buttons: [{ id: 'del', label: 'Delete', primary: true }, { id: 'cancel', label: 'Cancel' }] });
  if (a.id !== 'del') return;
  try { await C.remove(p.id); Allto.notify(`Deleted “${p.name}”`); } catch (e: any) { alert(e.message); }
  load(true);
}

load();
Allto.onChange(() => { if (tpState) renderList(); });
