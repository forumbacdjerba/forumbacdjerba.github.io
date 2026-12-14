// Step 2/4 — tick up to 3 talks
import { supabase, sectionById, store, el, formatDate, formatTime, errorText, redirectIfClosed } from './common.js';

redirectIfClosed();

const MAX = 3;
const section = sectionById(store.get('section'));
if (!section) location.replace('section.html');

const list = document.getElementById('list');
const countEl = document.getElementById('count');
const next = document.getElementById('next');
document.getElementById('section-name').textContent = 'Bac ' + (section ? section.label : '');

let conferences = [];
let chosen = store.get('conferences') || [];   // [{id, title, conf_date, conf_time, room}]

const tick = () => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '16'); svg.setAttribute('height', '16'); svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>';
  return svg;
};

function toggle(c) {
  if (chosen.some((x) => x.id === c.id)) {
    chosen = chosen.filter((x) => x.id !== c.id);
  } else if (chosen.length < MAX) {
    chosen.push({ id: c.id, title: c.title, conf_date: c.conf_date, conf_time: c.conf_time, room: c.room });
  }
  store.set('conferences', chosen);
  render();
}

function render() {
  const full = chosen.length >= MAX;
  countEl.textContent = `${chosen.length}/${MAX}`;
  next.setAttribute('aria-disabled', String(chosen.length === 0));

  if (conferences.length === 0) {
    list.replaceChildren(el('p', { class: 'empty' }, 'Aucune conférence n’est encore publiée pour ta section. Reviens bientôt !'));
    return;
  }

  const cards = conferences.map((c) => {
    const on = chosen.some((x) => x.id === c.id);
    const complet = c.taken >= c.seats && !on;
    // another chosen talk starts at the same day and time
    const sameTime = !on && chosen.some((x) => x.conf_date === c.conf_date && x.conf_time === c.conf_time);
    const locked = (full && !on) || complet || sameTime;
    return el('button', {
      type: 'button',
      class: 'conf-card' + (locked ? ' locked' : ''),
      'aria-pressed': String(on),
      'aria-disabled': locked ? 'true' : null,
      onClick: () => { if (!locked || on) toggle(c); },
    },
      el('span', { class: 'checkbox' }, tick()),
      el('span', { class: 'conf-body' },
        el('span', { class: 'conf-title' }, c.title),
        c.speaker ? el('span', { class: 'conf-speaker' }, 'Intervenant : ' + c.speaker) : null,
        el('span', { class: 'tags' },
          el('span', { class: 'tag' }, `${formatDate(c.conf_date)} · ${formatTime(c.conf_time)}`),
          c.room ? el('span', { class: 'tag grey' }, c.room) : null,
          complet ? el('span', { class: 'tag full' }, 'Complet') : null,
          sameTime && !complet ? el('span', { class: 'tag full' }, 'Même horaire') : null)));
  });

  list.replaceChildren(
    full ? el('p', { class: 'notice', role: 'status' }, 'Maximum atteint : décoche une conférence pour en choisir une autre.') : '',
    ...cards);
}

async function load() {
  const { data, error } = await supabase.rpc('list_conferences', { p_section: section.id });
  if (error) {
    list.replaceChildren(el('p', { class: 'notice error' }, errorText(error)));
    return;
  }
  conferences = data;
  // forget choices that no longer exist (deleted by the teacher)
  chosen = chosen.filter((x) => conferences.some((c) => c.id === x.id));
  store.set('conferences', chosen);
  render();
}

if (section) load();
