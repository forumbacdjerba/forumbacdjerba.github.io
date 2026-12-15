// Teacher sign-up: code -> form (name, school, subject, participation) -> done
import { supabase, el, formatDate, formatTime, store, redirectIfClosed } from './common.js';

redirectIfClosed();

const $ = (id) => document.getElementById(id);
let code = store.get('teacher_code');   // kept only while the tab is open
let talks = [];
let attendForum = false;
const picked = new Set();

// Messages for teachers (with "vous")
const MESSAGES = {
  CODE_INVALIDE: 'Code enseignant incorrect.',
  AUCUN_CHOIX: 'Cochez au moins une participation.',
  ENSEIGNANT_DEJA_INSCRIT: 'Vous êtes déjà inscrit(e) avec ce nom et cet établissement.',
  NOM_INVALIDE: 'Vérifiez votre nom et votre prénom (2 lettres minimum).',
  ETABLISSEMENT_INVALIDE: 'Vérifiez le nom de l’établissement.',
  MATIERE_INVALIDE: 'Vérifiez la matière enseignée.',
  TEL_INVALIDE: 'Vérifiez votre numéro de téléphone : 8 chiffres (ex : 22 123 456).',
  CHOIX_INVALIDE: 'Ce choix n’est plus disponible. Rechargez la page.',
  COMPLET: 'Une des conférences choisies est complète. Décochez-la et réessayez.',
  INSCRIPTIONS_FERMEES: 'Les inscriptions sont terminées.',
};
const message = (error) => {
  const m = (error && error.message) || '';
  const key = Object.keys(MESSAGES).find((k) => m.includes(k));
  if (key) return MESSAGES[key];
  if (/fetch|network/i.test(m)) return 'Pas de connexion internet. Réessayez dans un instant.';
  return 'Une erreur est survenue. Réessayez dans un instant.';
};
const cleanPhone = (v) => v.replace(/[\s.\-()]/g, '').replace(/^00216/, '+216');
const showError = (box, text) => { $(box).textContent = text; $(box).classList.remove('hidden'); };

// ---------- Step 1: code ----------
$('show').addEventListener('click', () => {
  const input = $('tcode');
  const visible = input.type === 'text';
  input.type = visible ? 'password' : 'text';
  $('show').textContent = visible ? 'Afficher' : 'Masquer';
  $('show').setAttribute('aria-pressed', String(!visible));
});

$('step-code').addEventListener('submit', async (e) => {
  e.preventDefault();
  const typed = $('tcode').value.trim();
  if (!typed) return $('tcode').focus();
  $('code-error').classList.add('hidden');
  $('code-submit').disabled = true;
  $('code-submit').textContent = 'Vérification…';
  const { data, error } = await supabase.rpc('check_teacher_code', { p_code: typed });
  $('code-submit').disabled = false;
  $('code-submit').textContent = 'Continuer';
  if (error) return showError('code-error', message(error));
  if (!data.open) return showError('code-error', 'Les inscriptions des enseignants ne sont pas encore ouvertes.');
  if (!data.ok) { $('tcode').select(); return showError('code-error', 'Code enseignant incorrect.'); }
  code = typed;
  store.set('teacher_code', code);
  openForm();
});

// ---------- Step 2: form ----------
const tick = () => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('width', '16'); s.setAttribute('height', '16'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = '<path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>';
  return s;
};

function choiceCard({ on, locked, title, lines, onToggle }) {
  return el('button', {
    type: 'button', class: 'conf-card' + (locked ? ' locked' : ''), 'aria-pressed': String(on),
    'aria-disabled': locked ? 'true' : null, onClick: () => { if (!locked || on) onToggle(); },
  },
    el('span', { class: 'checkbox' }, tick()),
    el('span', { class: 'conf-body' },
      el('span', { class: 'conf-title' }, title),
      lines));
}

function renderChoices() {
  const cards = [
    choiceCard({
      on: attendForum, locked: false,
      title: 'J’assisterai au forum avec les élèves',
      lines: el('span', { class: 'conf-speaker' }, 'Être présent(e) aux côtés des élèves pendant les conférences.'),
      onToggle: () => { attendForum = !attendForum; renderChoices(); },
    }),
    ...talks.map((c) => {
      const on = picked.has(c.id);
      const full = c.taken >= c.seats && !on;
      return choiceCard({
        on, locked: full, title: c.title,
        lines: [
          c.speaker ? el('span', { class: 'conf-speaker' }, 'Intervenant : ' + c.speaker) : null,
          el('span', { class: 'tags' },
            el('span', { class: 'tag' }, `${formatDate(c.conf_date)} · ${formatTime(c.conf_time)}`),
            c.room ? el('span', { class: 'tag grey' }, c.room) : null,
            full ? el('span', { class: 'tag full' }, 'Complet') : el('span', { class: 'tag grey' }, `${c.seats - c.taken} places`)),
        ],
        onToggle: () => { on ? picked.delete(c.id) : picked.add(c.id); renderChoices(); },
      });
    }),
  ];
  $('choices').replaceChildren(...cards);
}

async function openForm() {
  const { data, error } = await supabase.rpc('list_teacher_conferences', { p_code: code });
  if (error) {
    store.set('teacher_code', null);
    code = null;
    return showError('code-error', message(error));
  }
  talks = data;
  $('step-code').classList.add('hidden');
  $('step-form').classList.remove('hidden');
  $('form-bar').classList.remove('hidden');
  $('title').textContent = 'Votre participation';
  $('sub').textContent = 'Indiquez vos informations et cochez ce à quoi vous participerez.';
  renderChoices();
}

$('step-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('form-error').classList.add('hidden');
  const f = e.target;
  const v = (name) => f[name].value.trim();
  let problem = '';
  if (v('nom').length < 2 || v('prenom').length < 2) problem = MESSAGES.NOM_INVALIDE;
  else if (v('etablissement').length < 2) problem = MESSAGES.ETABLISSEMENT_INVALIDE;
  else if (v('matiere').length < 2) problem = MESSAGES.MATIERE_INVALIDE;
  else if (!/^(\+216)?[0-9]{8}$/.test(cleanPhone(v('tel')))) problem = MESSAGES.TEL_INVALIDE;
  else if (!attendForum && picked.size === 0) problem = MESSAGES.AUCUN_CHOIX;
  if (problem) return showError('form-error', problem);

  $('form-submit').disabled = true;
  const { error } = await supabase.rpc('register_teacher', {
    p_code: code, p_nom: v('nom'), p_prenom: v('prenom'),
    p_etablissement: v('etablissement'), p_matiere: v('matiere'), p_telephone: cleanPhone(v('tel')),
    p_attend_forum: attendForum, p_conferences: [...picked],
  });
  $('form-submit').disabled = false;
  if (error) {
    showError('form-error', message(error));
    $('form-error').scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (/COMPLET/.test(error.message)) openForm();
    return;
  }

  // ---------- Step 3: done ----------
  store.set('teacher_code', null);
  $('step-form').classList.add('hidden');
  $('form-bar').classList.add('hidden');
  $('step-done').classList.remove('hidden');
  $('title').textContent = 'C’est noté !';
  $('sub').textContent = 'Merci pour votre participation au Forum du Bac Djerba.';
  $('done-name').textContent = `Merci, ${v('prenom')} ${v('nom')} !`;
  const items = [];
  if (attendForum) items.push('Présence au forum avec les élèves');
  talks.filter((c) => picked.has(c.id)).forEach((c) =>
    items.push(`${c.title} — ${formatDate(c.conf_date)} · ${formatTime(c.conf_time)}${c.room ? ' · ' + c.room : ''}`));
  $('done-list').replaceChildren(...items.map((t) => el('li', {}, t)));
});

// Coming back in the same tab with a code already accepted
if (code) openForm();
