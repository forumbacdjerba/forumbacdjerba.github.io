// Teacher space: publish talks, see registrations, export
import { supabase, SECTIONS, ALL_SECTIONS, sectionById, el, formatDate, formatTime, EDITION, errorText } from './common.js';
import { requireRole, logout } from './auth.js';
import { downloadXlsx } from './xlsx.js';

let conferences = [];
let registrations = [];
let teachers = [];
let filterSection = '';        // '' = all sections
let filterConference = null;   // id of a talk, or null
let editingId = null;
const selected = new Set();   // ids of the ticked students
const formSections = new Set();

const $ = (id) => document.getElementById(id);
const form = $('publier');

// ---------- Loading ----------
async function load() {
  const [c, r, t] = await Promise.all([
    supabase.from('conferences').select('*').order('conf_date').order('conf_time'),
    supabase.from('registrations')
      .select('id, ticket_no, section, nom, prenom, date_naissance, telephone, cin, email, created_at, registration_conferences(conference_id, scanned_at)')
      .order('created_at', { ascending: false }),
    supabase.from('teacher_registrations')
      .select('id, nom, prenom, etablissement, matiere, telephone, attend_forum, created_at, teacher_conferences(conference_id)')
      .order('created_at', { ascending: false }),
  ]);
  if (c.error || r.error || t.error) {
    alertBox('Impossible de charger les données. Vérifie ta connexion puis recharge la page.');
    return;
  }
  conferences = c.data;
  registrations = r.data;
  teachers = t.data;
  // forget ticks on students who no longer exist
  [...selected].forEach((id) => { if (!registrations.some((x) => x.id === id)) selected.delete(id); });
  renderAll();
}

// seats taken = students + teachers
const takenBy = (confId) =>
  registrations.filter((r) => r.registration_conferences.some((x) => x.conference_id === confId)).length
  + teachers.filter((t) => t.teacher_conferences.some((x) => x.conference_id === confId)).length;
const confTitle = (id) => (conferences.find((c) => c.id === id) || {}).title || '?';

function renderAll() {
  renderStats();
  renderConfList();
  renderTable();
  renderTeachers();
}

// ---------- Numbers at the top ----------
function renderStats() {
  const scanned = registrations.reduce((n, r) => n + r.registration_conferences.filter((x) => x.scanned_at).length, 0);
  const left = conferences.reduce((n, c) => n + Math.max(0, c.seats - takenBy(c.id)), 0);
  $('s-confs').textContent = conferences.length;
  $('s-students').textContent = registrations.length;
  $('s-teachers').textContent = teachers.length;
  $('s-scanned').textContent = scanned;
  $('s-left').textContent = left.toLocaleString('fr-FR');
}

// ---------- List of talks ----------
function renderConfList() {
  const shown = conferences.filter((c) => !filterSection || c.sections.includes(filterSection));
  if (shown.length === 0) {
    $('conf-list').replaceChildren(el('p', { class: 'empty', style: 'padding: 20px' }, 'Aucune conférence pour le moment.'));
    return;
  }
  $('conf-list').replaceChildren(...shown.map((c) => {
    const taken = takenBy(c.id);
    const pct = Math.min(100, Math.round((taken / c.seats) * 100));
    const full = taken >= c.seats;
    const sections = c.sections.map((s) => (sectionById(s) || {}).code || s).join(', ');
    return el('div', { class: 'conf-row' },
      el('div', { class: 'info' },
        el('b', {}, c.title),
        el('div', {}, [formatDate(c.conf_date), formatTime(c.conf_time), c.room].filter(Boolean).join(' · ') + ' · ' + sections)),
      el('div', { class: 'bar-box' },
        full ? `${taken} / ${c.seats} · complet` : `${taken} / ${c.seats} places`,
        el('div', { class: 'bar' }, el('i', { class: full ? 'full' : '', style: `width: ${pct}%` }))),
      el('div', { class: 'row-actions' },
        el('button', { type: 'button', class: 'link-btn', onClick: () => showStudentsOf(c.id) }, 'Voir les inscrits'),
        el('button', { type: 'button', class: 'link-btn', onClick: () => startEdit(c) }, 'Modifier'),
        el('button', { type: 'button', class: 'link-btn danger', onClick: () => remove(c, taken) }, 'Supprimer')));
  }));
}

// ---------- Students table ----------
function visibleStudents() {
  const q = $('search').value.trim().toLowerCase();
  return registrations.filter((r) => {
    if (filterConference && !r.registration_conferences.some((x) => x.conference_id === filterConference)) return false;
    if (filterSection && r.section !== filterSection) return false;
    if (!q) return true;
    return [r.nom, r.prenom, r.cin, r.email, r.telephone].some((v) => String(v ?? '').toLowerCase().includes(q));
  });
}

function statusOf(r) {
  if (filterConference) {
    const x = r.registration_conferences.find((y) => y.conference_id === filterConference);
    return x && x.scanned_at ? { done: true, text: 'Scanné · ' + new Date(x.scanned_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', 'h') } : { done: false, text: 'Non scanné' };
  }
  const n = r.registration_conferences.filter((x) => x.scanned_at).length;
  return n ? { done: true, text: `Scanné ${n}/${r.registration_conferences.length}` } : { done: false, text: 'Non scanné' };
}

function renderTable() {
  const note = $('filter-note');
  if (filterConference) {
    note.replaceChildren('Inscrits à : ', el('strong', {}, confTitle(filterConference)),
      el('button', { type: 'button', class: 'link-btn', onClick: () => { filterConference = null; renderTable(); } }, 'Tout afficher'));
    note.classList.remove('hidden');
  } else note.classList.add('hidden');

  const rows = visibleStudents();
  renderSelection(rows);
  if (rows.length === 0) {
    $('rows').replaceChildren(el('tr', {}, el('td', { colspan: '11', style: 'color: #4D5B6E' }, 'Aucun élève pour le moment.')));
    return;
  }
  $('rows').replaceChildren(...rows.map((r) => {
    const st = statusOf(r);
    return el('tr', { class: selected.has(r.id) ? 'picked' : '' },
      el('td', { class: 'check-col' }, el('input', {
        type: 'checkbox', checked: selected.has(r.id), 'aria-label': `Sélectionner ${r.prenom} ${r.nom}`,
        onChange: (e) => { e.target.checked ? selected.add(r.id) : selected.delete(r.id); renderTable(); },
      })),
      el('td', { style: 'font-weight: 600' }, r.nom),
      el('td', {}, r.prenom),
      el('td', {}, (sectionById(r.section) || {}).label || r.section),
      el('td', {}, new Date(r.date_naissance + 'T00:00:00').toLocaleDateString('fr-FR')),
      el('td', {}, r.telephone),
      el('td', {}, r.cin || '—'),
      el('td', {}, r.email || '—'),
      el('td', { class: 'wrap' }, r.registration_conferences.map((x) => confTitle(x.conference_id)).join(', ')),
      el('td', {}, el('span', { class: 'badge' + (st.done ? ' done' : '') }, st.text)),
      el('td', {}, el('button', { type: 'button', class: 'link-btn danger', onClick: () => removeStudent(r) }, 'Supprimer')));
  }));
}

async function removeStudent(r) {
  const n = r.registration_conferences.length;
  const ok = await confirmBox({
    title: 'Supprimer cet élève ?',
    who: `${r.prenom} ${r.nom}`,
    detail: `Bac ${(sectionById(r.section) || {}).label || r.section} · ${n} conférence${n > 1 ? 's' : ''}`,
    text: 'Son inscription et son billet QR seront supprimés définitivement. Cette action est irréversible.',
  });
  if (!ok) return;
  const { error } = await supabase.from('registrations').delete().eq('id', r.id);
  if (error) return alertBox('Échec de la suppression. Réessaie.');
  selected.delete(r.id);
  load();
}

// ---------- Confirmation window (replaces the browser's grey box) ----------
function confirmBox({ title, who, detail, text, okText = 'Oui, supprimer' }) {
  return new Promise((resolve) => {
    const before = document.activeElement;
    const close = (answer) => {
      overlay.remove();
      document.removeEventListener('keydown', onKey);
      if (before && before.focus) before.focus();
      resolve(answer);
    };
    const onKey = (e) => { if (e.key === 'Escape') close(false); };
    const cancel = el('button', { type: 'button', class: 'modal-btn', onClick: () => close(false) }, 'Annuler');
    const ok = el('button', { type: 'button', class: 'modal-btn modal-danger', onClick: () => close(true) }, okText);
    const box = el('div', { class: 'modal', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'modal-title' },
      el('div', { class: 'modal-icon', 'aria-hidden': 'true' }, '!'),
      el('h2', { id: 'modal-title' }, title),
      ...(who ? [el('div', { class: 'modal-who' }, el('strong', {}, who), ...(detail ? [el('span', {}, detail)] : []))] : []),
      el('p', {}, text),
      el('div', { class: 'modal-actions' }, cancel, ok));
    const overlay = el('div', { class: 'modal-overlay', onClick: (e) => { if (e.target === overlay) close(false); } }, box);
    document.body.append(overlay);
    document.addEventListener('keydown', onKey);
    cancel.focus();
  });
}

// ---------- Selection + "Copier les e-mails" ----------
function renderSelection(rows) {
  const n = selected.size;
  $('sel-count').textContent = n === 0 ? 'Aucun élève sélectionné'
    : `${n} élève${n > 1 ? 's' : ''} sélectionné${n > 1 ? 's' : ''}`;
  $('copy-emails').disabled = n === 0;
  $('copy-emails').textContent = n ? `Copier les e-mails (${n})` : 'Copier les e-mails';
  $('clear-sel').classList.toggle('hidden', n === 0);
  // header box: ticked when every student shown is ticked
  const all = $('check-all');
  const shown = rows.filter((r) => selected.has(r.id)).length;
  all.checked = rows.length > 0 && shown === rows.length;
  all.indeterminate = shown > 0 && shown < rows.length;
}

async function copyEmails() {
  // students without an e-mail are skipped
  const emails = [...new Set(registrations.filter((r) => selected.has(r.id) && r.email).map((r) => r.email))];
  const without = registrations.filter((r) => selected.has(r.id) && !r.email).length;
  const text = emails.join(', ');
  const msg = $('copy-msg');
  $('copy-box').classList.add('hidden');
  if (emails.length === 0) {
    msg.textContent = 'Aucun des élèves sélectionnés n’a indiqué d’e-mail.';
    msg.classList.remove('hidden');
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    msg.textContent = `${emails.length} adresse${emails.length > 1 ? 's' : ''} copiée${emails.length > 1 ? 's' : ''}. `
      + 'Ouvre ta messagerie, crée un nouveau message et colle-les (Ctrl + V) dans le champ « Cci » (Bcc), '
      + 'pour que les élèves ne voient pas les adresses des autres.'
      + (without ? ` (${without} élève${without > 1 ? 's' : ''} sans e-mail.)` : '');
    msg.classList.remove('hidden');
  } catch {
    msg.classList.add('hidden');
    $('copy-text').value = text;
    $('copy-box').classList.remove('hidden');
    $('copy-text').select();
  }
}

function showStudentsOf(id) {
  filterConference = id;
  renderTable();
  $('inscrits').scrollIntoView({ behavior: 'smooth' });
}

// ---------- Publish / edit / delete ----------
function renderChips() {
  $('f-sections').replaceChildren(...ALL_SECTIONS.map((s) =>
    el('button', {
      type: 'button', class: 'chip', 'aria-pressed': String(formSections.has(s.id)),
      onClick: () => { formSections.has(s.id) ? formSections.delete(s.id) : formSections.add(s.id); renderChips(); },
    }, s.label)));
}

function startEdit(c) {
  editingId = c.id;
  form.title.value = c.title;
  form.speaker.value = c.speaker;
  form.date.value = c.conf_date;
  form.time.value = c.conf_time.slice(0, 5);
  form.room.value = c.room;
  form.seats.value = c.seats;
  formSections.clear(); c.sections.forEach((s) => formSections.add(s));
  renderChips();
  $('form-title').textContent = 'Modifier la conférence';
  $('f-submit').textContent = 'Enregistrer';
  $('f-cancel').classList.remove('hidden');
  form.scrollIntoView({ behavior: 'smooth' });
}

function resetForm() {
  editingId = null;
  form.reset();
  formSections.clear();
  renderChips();
  $('form-title').textContent = 'Publier une conférence';
  $('f-submit').textContent = 'Publier';
  $('f-cancel').classList.add('hidden');
  $('form-error').classList.add('hidden');
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('form-error');
  const row = {
    title: form.title.value.trim(),
    speaker: form.speaker.value.trim(),
    sections: [...formSections],
    conf_date: form.date.value,
    conf_time: form.time.value,
    room: form.room.value.trim(),
    seats: Number(form.seats.value),
  };
  let problem = '';
  if (row.title.length < 3) problem = 'Le titre doit faire au moins 3 caractères.';
  else if (row.sections.length === 0) problem = 'Choisis au moins une section.';
  else if (!row.conf_date || !row.conf_time) problem = 'Indique la date et l’heure.';
  else if (!(row.seats >= 1 && row.seats <= 2000)) problem = 'Le nombre de places doit être entre 1 et 2000.';
  if (problem) { err.textContent = problem; err.classList.remove('hidden'); return; }

  $('f-submit').disabled = true;
  const { error } = editingId
    ? await supabase.from('conferences').update(row).eq('id', editingId)
    : await supabase.from('conferences').insert(row);
  $('f-submit').disabled = false;
  if (error) { err.textContent = 'Échec de l’enregistrement. Réessaie.'; err.classList.remove('hidden'); return; }
  resetForm();
  load();
});

async function remove(c, taken) {
  const ok = await confirmBox({
    title: 'Supprimer cette conférence ?',
    who: c.title,
    text: taken
      ? `${taken} élève${taken > 1 ? 's' : ''} inscrit${taken > 1 ? 's' : ''} perdr${taken > 1 ? 'ont' : 'a'} cette conférence de leur billet. Cette action est irréversible.`
      : 'Cette action est irréversible.',
  });
  if (!ok) return;
  const { error } = await supabase.from('conferences').delete().eq('id', c.id);
  if (error) return alertBox('Échec de la suppression. Réessaie.');
  if (filterConference === c.id) filterConference = null;
  load();
}

// ---------- Export for Excel (real .xlsx file) ----------
const localIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

async function exportFile(btn, options) {
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Préparation…';
  try {
    await downloadXlsx(options);
  } catch (e) {
    alertBox('L’export n’a pas marché. Vérifie ta connexion internet et réessaie.');
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

function exportCsv() {
  const head = ['N° billet', 'Nom', 'Prénom', 'Section', 'Date de naissance', 'Téléphone', 'CIN', 'E-mail', 'Conférences', 'Billet'];
  const rows = visibleStudents().map((r) => [
    Number(r.ticket_no) || r.ticket_no, r.nom, r.prenom, (sectionById(r.section) || {}).label || r.section,
    { date: r.date_naissance }, r.telephone, r.cin, r.email,
    r.registration_conferences.map((x) => confTitle(x.conference_id)).join(' | '), statusOf(r).text,
  ]);
  const suffix = filterConference ? '-' + confTitle(filterConference).slice(0, 30).replace(/[^\p{L}\p{N}]+/gu, '-').replace(/-+$/, '') : '';
  exportFile($('export'), { head, rows, sheet: 'Élèves inscrits', filename: `inscrits-forum-bac${suffix}.xlsx`,
    widths: [10, 18, 16, 22, 16, 16, 12, 30, 60, 14] });
}

// ---------- Closing date for sign-ups ----------
const longDate = (d) => d.toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(':', 'h');
// Date -> value for <input type="datetime-local"> (local time)
const toInput = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

async function refreshCloseState() {
  const { data, error } = await supabase.rpc('registration_status');
  const badge = $('close-badge');
  if (error || !data) { $('close-state').textContent = 'Impossible de lire l’état des inscriptions.'; return; }
  const when = data.close_at ? new Date(data.close_at) : null;
  badge.textContent = data.open ? 'Ouvertes' : 'Fermées';
  badge.className = 'badge' + (data.open ? '' : ' done');
  $('close-state').textContent = !when
    ? 'Les inscriptions sont ouvertes, sans date de clôture. Choisissez une date, ou fermez-les quand vous voulez.'
    : data.open
      ? `Les inscriptions fermeront automatiquement le ${longDate(when)}.`
      : `Les inscriptions sont fermées depuis le ${longDate(when)}. Les élèves voient le message « Oups ! La date des inscriptions est dépassée ». Les billets restent valables pour le forum.`;
  $('close-at').value = when ? toInput(when) : '';
}

async function setCloseAt(date, okText) {
  const msg = $('close-msg');
  const { error } = await supabase.rpc('set_close_at', { p_close_at: date ? date.toISOString() : null });
  msg.className = error ? 'notice error' : 'notice';
  msg.textContent = error ? 'Échec de l’enregistrement. Réessayez.' : okText;
  refreshCloseState();
}

function saveCloseAt(e) {
  e.preventDefault();
  const v = $('close-at').value;
  if (!v) { $('close-msg').className = 'notice error'; $('close-msg').textContent = 'Choisissez une date et une heure.'; return; }
  const d = new Date(v);
  setCloseAt(d, `Date enregistrée : les inscriptions fermeront le ${longDate(d)}.`);
}

async function closeNow() {
  const ok = await confirmBox({
    title: 'Fermer les inscriptions maintenant ?',
    text: 'Les élèves et les enseignants ne pourront plus s’inscrire. Vous pourrez rouvrir ensuite.',
    okText: 'Oui, fermer',
  });
  if (!ok) return;
  setCloseAt(new Date(), 'Inscriptions fermées.');
}

// ---------- Teachers ----------
const teacherTalks = (t) => t.teacher_conferences.map((x) => confTitle(x.conference_id)).join(', ');

function renderTeachers() {
  if (teachers.length === 0) {
    $('t-rows').replaceChildren(el('tr', {}, el('td', { colspan: '9', style: 'color: #4D5B6E' }, 'Aucun enseignant inscrit pour le moment.')));
    return;
  }
  $('t-rows').replaceChildren(...teachers.map((t) => el('tr', {},
    el('td', { style: 'font-weight: 600' }, t.nom),
    el('td', {}, t.prenom),
    el('td', { class: 'wrap' }, t.etablissement),
    el('td', {}, t.matiere),
    el('td', { style: 'white-space: nowrap' }, t.telephone || '—'),
    el('td', {}, t.attend_forum ? el('span', { class: 'badge done' }, 'Oui') : '—'),
    el('td', { class: 'wrap' }, teacherTalks(t) || '—'),
    el('td', {}, new Date(t.created_at).toLocaleDateString('fr-FR')),
    el('td', {}, el('button', { type: 'button', class: 'link-btn danger', onClick: () => removeTeacher(t) }, 'Supprimer')))));
}

async function removeTeacher(t) {
  const ok = await confirmBox({
    title: 'Supprimer cet enseignant ?',
    who: `${t.prenom} ${t.nom}`,
    detail: t.etablissement,
    text: 'Son inscription sera supprimée définitivement. Cette action est irréversible.',
  });
  if (!ok) return;
  const { error } = await supabase.from('teacher_registrations').delete().eq('id', t.id);
  if (error) return alertBox('Échec de la suppression. Réessaie.');
  load();
}

function exportTeachersCsv() {
  const head = ['Nom', 'Prénom', 'Établissement', 'Matière', 'Téléphone', 'Présence au forum', 'Conférences', 'Inscrit le'];
  const rows = teachers.map((t) => [t.nom, t.prenom, t.etablissement, t.matiere, t.telephone, t.attend_forum ? 'Oui' : 'Non',
    teacherTalks(t).replace(/, /g, ' | '), { date: localIso(new Date(t.created_at)) }]);
  exportFile($('t-export'), { head, rows, sheet: 'Enseignants', filename: 'enseignants-forum-bac.xlsx',
    widths: [18, 16, 30, 18, 16, 18, 50, 14] });
}

async function refreshCodeState() {
  const { data, error } = await supabase.rpc('teacher_code_is_set');
  $('t-code-state').textContent = error ? '' : data
    ? 'Inscriptions enseignants ouvertes. Vous pouvez changer le code à tout moment.'
    : 'Aucun code pour l’instant : les inscriptions enseignants sont fermées. Choisissez un code ci-dessous.';
}

async function saveTeacherCode(e) {
  e.preventDefault();
  const msg = $('t-code-msg');
  const value = $('t-code').value.trim();
  msg.className = 'notice';
  if (value.length < 8) {
    msg.className = 'notice error';
    msg.textContent = 'Le code doit contenir au moins 8 caractères.';
    return;
  }
  $('t-code-save').disabled = true;
  const { error } = await supabase.rpc('set_teacher_code', { p_code: value });
  $('t-code-save').disabled = false;
  if (error) { msg.className = 'notice error'; msg.textContent = errorText(error); return; }
  msg.textContent = `Code enregistré : « ${value} ». Communiquez-le aux enseignants. L’ancien code ne fonctionne plus.`;
  $('t-code').value = '';
  refreshCodeState();
}

function alertBox(text) {
  const p = el('p', { class: 'notice error', role: 'alert' }, text);
  document.querySelector('.main').prepend(p);
  setTimeout(() => p.remove(), 6000);
}

// ---------- Start ----------
function setup() {
  $('edition-line').textContent = `Forum du Bac Djerba · édition ${EDITION}`;
  const sel = $('filter-section');
  sel.replaceChildren(el('option', { value: '' }, 'Toutes les sections'),
    ...SECTIONS.map((s) => el('option', { value: s.id }, 'Bac ' + s.label)));
  sel.addEventListener('change', () => { filterSection = sel.value; renderConfList(); renderTable(); });
  $('search').addEventListener('input', renderTable);
  $('export').addEventListener('click', exportCsv);
  $('copy-emails').addEventListener('click', copyEmails);
  $('clear-sel').addEventListener('click', () => { selected.clear(); $('copy-msg').classList.add('hidden'); renderTable(); });
  $('check-all').addEventListener('change', (e) => {
    visibleStudents().forEach((r) => (e.target.checked ? selected.add(r.id) : selected.delete(r.id)));
    renderTable();
  });
  $('f-cancel').addEventListener('click', resetForm);
  $('new-btn').addEventListener('click', resetForm);
  $('logout').addEventListener('click', logout);
  $('t-export').addEventListener('click', exportTeachersCsv);
  $('t-code-form').addEventListener('submit', saveTeacherCode);
  $('close-form').addEventListener('submit', saveCloseAt);
  $('close-now').addEventListener('click', closeNow);
  $('close-clear').addEventListener('click', () => setCloseAt(null, 'Date retirée : les inscriptions sont ouvertes.'));
  renderChips();
}

setup();
requireRole(['prof'], async () => {
  const { data: { user } } = await supabase.auth.getUser();
  const { data } = await supabase.from('staff').select('name').eq('user_id', user.id).maybeSingle();
  $('hello').textContent = data && data.name ? `Bonjour, ${data.name}` : 'Bonjour';
  load();
  refreshCodeState();
  refreshCloseState();
});
