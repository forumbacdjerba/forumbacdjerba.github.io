// Scanner at the door: reads a QR code and marks the ticket as used
import { supabase, sectionById, el, formatDate, formatTime, ticketNumber, errorText } from './common.js';
import { requireRole, logout } from './auth.js';

const $ = (id) => document.getElementById(id);
let conferences = [];
let scanner = null;     // the camera reader
let state = 'off';      // off | scanning | result
let busy = false;
let role = null;      // 'prof' or 'agent'

// ---------- Result card ----------
const icon = (ok) => {
  const span = el('span', { class: 'icon' });
  span.innerHTML = ok
    ? '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
    : '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  return span;
};
const hhmm = (iso) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', 'h');
const who = (r) => `${r.prenom} ${r.nom} · Bac ${(sectionById(r.section) || {}).label || ''}`;

function showWaiting() {
  $('result').replaceChildren(el('div', { class: 'result wait', role: 'status' },
    el('h2', {}, 'En attente d’un billet…'),
    el('div', { class: 'more' }, 'Chaque QR code ne peut être validé qu’une seule fois par conférence. Le résultat s’affiche ici.')));
}

function showResult(r) {
  let box;
  if (r.status === 'valide') {
    box = el('div', { class: 'result ok', role: 'status' }, icon(true), el('div', {},
      el('h2', {}, 'Billet valide · entrée autorisée'),
      el('div', { class: 'who' }, who(r)),
      el('div', { class: 'more' }, `N° ${ticketNumber(r.ticket_no, r.section)}` + (r.cin ? ` · CIN ${r.cin}` : ''), el('br'), `Entrée enregistrée à ${hhmm(r.scanned_at)}.`)));
  } else if (r.status === 'deja_utilise') {
    box = el('div', { class: 'result bad', role: 'status' }, icon(false), el('div', {},
      el('h2', {}, 'Billet déjà utilisé'),
      el('div', { class: 'who' }, who(r)),
      el('div', { class: 'more' }, `Déjà scanné pour cette conférence à ${hhmm(r.scanned_at)}.`, el('br'), 'Entrée refusée.')));
  } else if (r.status === 'pas_inscrit') {
    box = el('div', { class: 'result bad', role: 'status' }, icon(false), el('div', {},
      el('h2', {}, 'Pas inscrit(e) à cette conférence'),
      el('div', { class: 'who' }, who(r)),
      el('div', { class: 'more' }, 'Ce billet est valable pour d’autres conférences.', el('br'), 'Entrée refusée.')));
  } else {
    box = el('div', { class: 'result bad', role: 'status' }, icon(false), el('div', {},
      el('h2', {}, 'QR code inconnu'),
      el('div', { class: 'more' }, 'Ce QR code ne correspond à aucun billet du forum. Entrée refusée.')));
  }
  $('result').replaceChildren(box);
  if (navigator.vibrate) navigator.vibrate(r.status === 'valide' ? 120 : [80, 60, 80]);
}

function showError(text) {
  $('result').replaceChildren(el('p', { class: 'notice error', role: 'alert' }, text));
}

// ---------- Counter "Entrées validées : 37 / 60" ----------
async function refreshCount() {
  const id = $('conf').value;
  if (!id) return;
  const { data, error } = await supabase.rpc('scan_count', { p_conference: id });
  if (error || !data) return;
  $('count').textContent = `Entrées validées : ${data.scanned} / ${data.total} inscrits`;
}

function onConferenceChange() {
  const c = conferences.find((x) => x.id === $('conf').value);
  $('conf-line').textContent = c ? [c.title, c.room].filter(Boolean).join(' · ') : 'Choisis la conférence';
  refreshCount();
  if (state === 'result') resume();
}

// ---------- Camera ----------
async function onScan(text) {
  if (busy || state !== 'scanning') return;
  busy = true;
  try { scanner.pause(true); } catch {}
  // the camera library writes "Scanner paused" in English: put it in French
  setTimeout(() => document.querySelectorAll('#reader div').forEach((d) => {
    if (d.childElementCount === 0 && d.textContent.trim() === 'Scanner paused') d.textContent = 'Scan en pause';
  }), 50);
  state = 'result';
  $('action').textContent = 'Billet suivant';

  const { data, error } = await supabase.rpc('scan_ticket', { p_token: text.trim(), p_conference: $('conf').value });
  if (error) showError(errorText(error));
  else showResult(data);
  busy = false;
  refreshCount();
}

async function start() {
  if (!$('conf').value) return showError('Choisis d’abord la conférence contrôlée.');
  if (!window.Html5Qrcode) return showError('Le lecteur de QR code n’a pas pu se charger. Vérifie la connexion internet.');
  $('action').disabled = true;
  try {
    scanner = scanner || new window.Html5Qrcode('reader');
    await scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 220, height: 220 } }, onScan, () => {});
    $('placeholder').classList.add('hidden');
    state = 'scanning';
    $('action').textContent = 'Arrêter la caméra';
    showWaiting();
  } catch (e) {
    showError('Impossible d’ouvrir la caméra. Autorise l’accès à la caméra dans le navigateur, puis réessaie.');
  }
  $('action').disabled = false;
}

function resume() {
  try { scanner.resume(); } catch {}
  state = 'scanning';
  $('action').textContent = 'Arrêter la caméra';
  showWaiting();
}

async function stop() {
  try { await scanner.stop(); } catch {}
  state = 'off';
  $('placeholder').classList.remove('hidden');
  $('action').textContent = 'Démarrer la caméra';
  $('result').replaceChildren();
}

$('action').addEventListener('click', () => {
  if (state === 'off') start();
  else if (state === 'result') resume();
  else stop();
});

// ---------- Start ----------
requireRole(['prof', 'agent'], async (r) => {
  role = r;
  if (role === 'agent') {
    // the door agent has no teacher space: the top button logs out instead
    $('back').classList.add('hidden');
    $('quit').classList.remove('hidden');
    $('quit').addEventListener('click', logout);
    $('scan-head').textContent = 'AGENT · CONTRÔLE ENTRÉE';
  }
  const { data, error } = await supabase.from('conferences').select('id, title, room, conf_date, conf_time').order('conf_date').order('conf_time');
  if (error) return showError('Impossible de charger les conférences.');
  conferences = data;
  const sel = $('conf');
  sel.replaceChildren(el('option', { value: '' }, '— Choisir —'),
    ...data.map((c) => el('option', { value: c.id }, `${formatDate(c.conf_date)} ${formatTime(c.conf_time)} · ${c.title}`)));

  // Pre-select today's next talk if there is one
  const today = new Date().toISOString().slice(0, 10);
  const now = new Date().toTimeString().slice(0, 5);
  const todays = data.filter((c) => c.conf_date === today);
  const pick = todays.find((c) => c.conf_time.slice(0, 5) >= now) || todays[todays.length - 1];
  if (pick) sel.value = pick.id;
  sel.addEventListener('change', onConferenceChange);
  onConferenceChange();
});
