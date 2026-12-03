// Teacher space: publish talks, see registrations, export
import { supabase, SECTIONS, sectionById, el, formatDate, formatTime, EDITION } from './common.js';
import { requireRole, logout } from './auth.js';

let conferences = [];
let registrations = [];
let filterSection = '';        // '' = all sections
let filterConference = null;   // id of a talk, or null
let editingId = null;
const formSections = new Set();

const $ = (id) => document.getElementById(id);
const form = $('publier');

// ---------- Loading ----------
async function load() {
  const [c, r] = await Promise.all([
    supabase.from('conferences').select('*').order('conf_date').order('conf_time'),
    supabase.from('registrations')
      .select('id, ticket_no, section, nom, prenom, date_naissance, telephone, cin, email, created_at, registration_conferences(conference_id, scanned_at)')
      .order('created_at', { ascending: false }),
  ]);
  if (c.error || r.error) {
    alertBox('Impossible de charger les données. Vérifie ta connexion puis recharge la page.');
    return;
  }
  conferences = c.data;
  registrations = r.data;
  renderAll();
}

const takenBy = (confId) =>
  registrations.filter((r) => r.registration_conferences.some((x) => x.conference_id === confId)).length;
const confTitle = (id) => (conferences.find((c) => c.id === id) || {}).title || '?';

function renderAll() {
  renderStats();
  renderConfList();
  renderTable();
}

// ---------- Numbers at the top ----------
function renderStats() {
  const scanned = registrations.reduce((n, r) => n + r.registration_conferences.filter((x) => x.scanned_at).length, 0);
  const left = conferences.reduce((n, c) => n + Math.max(0, c.seats - takenBy(c.id)), 0);
  $('s-confs').textContent = conferences.length;
  $('s-students').textContent = registrations.length;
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
    return [r.nom, r.prenom, r.cin, r.email, r.telephone].some((v) => String(v).toLowerCase().includes(q));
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
  if (rows.length === 0) {
    $('rows').replaceChildren(el('tr', {}, el('td', { colspan: '9', style: 'color: #4D5B6E' }, 'Aucun élève pour le moment.')));
    return;
  }
  $('rows').replaceChildren(...rows.map((r) => {
    const st = statusOf(r);
    return el('tr', {},
      el('td', { style: 'font-weight: 600' }, r.nom),
      el('td', {}, r.prenom),
      el('td', {}, (sectionById(r.section) || {}).label || r.section),
      el('td', {}, new Date(r.date_naissance + 'T00:00:00').toLocaleDateString('fr-FR')),
      el('td', {}, r.telephone),
      el('td', {}, r.cin),
      el('td', {}, r.email),
      el('td', { class: 'wrap' }, r.registration_conferences.map((x) => confTitle(x.conference_id)).join(', ')),
      el('td', {}, el('span', { class: 'badge' + (st.done ? ' done' : '') }, st.text)));
  }));
}

function showStudentsOf(id) {
  filterConference = id;
  renderTable();
  $('inscrits').scrollIntoView({ behavior: 'smooth' });
}

// ---------- Publish / edit / delete ----------
function renderChips() {
  $('f-sections').replaceChildren(...SECTIONS.map((s) =>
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
  const warning = taken
    ? `Supprimer « ${c.title} » ? ${taken} élève(s) inscrit(s) perdront cette conférence de leur billet.`
    : `Supprimer « ${c.title} » ?`;
  if (!confirm(warning)) return;
  const { error } = await supabase.from('conferences').delete().eq('id', c.id);
  if (error) return alertBox('Échec de la suppression. Réessaie.');
  if (filterConference === c.id) filterConference = null;
  load();
}

// ---------- Export for Excel (CSV) ----------
function exportCsv() {
  // A leading = + - @ could be run as a formula by Excel: neutralise it
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const head = ['N° billet', 'Nom', 'Prénom', 'Section', 'Date de naissance', 'Téléphone', 'CIN', 'E-mail', 'Conférences', 'Billet'];
  const lines = visibleStudents().map((r) => [
    r.ticket_no, r.nom, r.prenom, (sectionById(r.section) || {}).label || r.section,
    new Date(r.date_naissance + 'T00:00:00').toLocaleDateString('fr-FR'), r.telephone, r.cin, r.email,
    r.registration_conferences.map((x) => confTitle(x.conference_id)).join(' | '), statusOf(r).text,
  ]);
  const csv = '﻿' + [head, ...lines].map((l) => l.map(cell).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const suffix = filterConference ? '-' + confTitle(filterConference).slice(0, 30).replace(/[^\p{L}\p{N}]+/gu, '-') : '';
  a.download = `inscrits-forum-bac${suffix}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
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
  $('f-cancel').addEventListener('click', resetForm);
  $('new-btn').addEventListener('click', resetForm);
  $('logout').addEventListener('click', logout);
  renderChips();
}

setup();
requireRole(['prof'], async () => {
  const { data: { user } } = await supabase.auth.getUser();
  const { data } = await supabase.from('staff').select('name').eq('user_id', user.id).maybeSingle();
  $('hello').textContent = data && data.name ? `Bonjour, ${data.name}` : 'Bonjour';
  load();
});
