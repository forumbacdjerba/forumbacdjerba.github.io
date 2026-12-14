// Step 3/4 — personal details, then registration
import { supabase, store, errorText, redirectIfClosed } from './common.js';

redirectIfClosed();

const section = store.get('section');
const chosen = store.get('conferences') || [];
if (!section) location.replace('section.html');
else if (chosen.length === 0) location.replace('conferences.html');

const n = chosen.length;
document.getElementById('sub').textContent =
  `Pour valider ton inscription ${n > 1 ? `aux ${n} conférences choisies` : 'à la conférence choisie'}.`;

const form = document.getElementById('form');
const submit = document.getElementById('submit');
const errorBox = document.getElementById('error');

// Latest allowed birth date: 12 years ago
const maxBirth = new Date();
maxBirth.setFullYear(maxBirth.getFullYear() - 12);
form.naissance.max = maxBirth.toISOString().slice(0, 10);

// Same rules as the database
const cleanPhone = (v) => v.replace(/[\s.\-()]/g, '').replace(/^00216/, '+216');
const RULES = {
  nom:       (v) => v.trim().length >= 2 || 'Au moins 2 lettres.',
  prenom:    (v) => v.trim().length >= 2 || 'Au moins 2 lettres.',
  naissance: (v) => {
    if (!v) return 'Indique ta date de naissance.';
    if (v > new Date().toISOString().slice(0, 10)) return 'Cette date est dans le futur : vérifie l’année.';
    if (v > form.naissance.max) return 'Vérifie l’année : tu dois avoir au moins 12 ans.';
    if (v < '1990-01-01') return 'Vérifie l’année de naissance.';
    return true;
  },
  // optional: empty is fine, otherwise exactly 8 digits
  cin:       (v) => v.trim() === '' || /^[0-9]{8}$/.test(v.trim()) || '8 chiffres (ou laisse vide).',
  tel:       (v) => /^(\+216)?[0-9]{8}$/.test(cleanPhone(v)) || '8 chiffres (ex. 22 123 456).',
  // optional: empty is fine, but if something is typed it must be a real address
  email:     (v) => v.trim() === '' || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.trim()) || 'Adresse e-mail invalide (ou laisse le champ vide).',
};

function check(name) {
  const input = form[name];
  const result = RULES[name](input.value);
  const ok = result === true;
  input.setAttribute('aria-invalid', String(!ok));
  let hint = input.parentElement.querySelector('.hint');
  if (!ok) {
    if (!hint) { hint = document.createElement('span'); hint.className = 'hint'; input.after(hint); }
    hint.textContent = result;
  } else if (hint) hint.remove();
  return ok;
}
Object.keys(RULES).forEach((name) => {
  form[name].addEventListener('blur', () => check(name));
  // once a field is marked wrong, re-check it while the student types
  form[name].addEventListener('input', () => {
    if (form[name].getAttribute('aria-invalid') === 'true') check(name);
  });
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  errorBox.classList.add('hidden');
  const allOk = Object.keys(RULES).map(check).every(Boolean);
  if (!allOk) {
    form.querySelector('[aria-invalid="true"]').focus();
    return;
  }

  submit.disabled = true;
  submit.firstChild.textContent = 'Validation… ';
  const { data, error } = await supabase.rpc('register', {
    p_section: section,
    p_conferences: chosen.map((c) => c.id),
    p_nom: form.nom.value.trim(),
    p_prenom: form.prenom.value.trim(),
    p_date_naissance: form.naissance.value,
    p_telephone: cleanPhone(form.tel.value),
    p_cin: form.cin.value.trim() || null,
    p_email: form.email.value.trim() || null,
  });

  if (error) {
    errorBox.textContent = errorText(error);
    errorBox.classList.remove('hidden');
    errorBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
    submit.disabled = false;
    submit.firstChild.textContent = 'Valider mon inscription ';
    return;
  }

  store.clear();
  // The secret code goes after "#" so it is never sent to the web server
  location.href = 'billet.html#' + data.token;
});
