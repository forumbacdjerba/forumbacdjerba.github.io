// "Espace privé": one field for the access code.
// Prof code -> teacher space. Agent code -> scanner only.
import { homeOf, loginWithCode } from './auth.js';
import { supabase } from './common.js';

const form = document.getElementById('form');
const input = document.getElementById('code');
const submit = document.getElementById('submit');
const errorBox = document.getElementById('error');
const show = document.getElementById('show');

// Coming to "Espace privé" always asks for the code again:
// any previous login in this tab is closed first.
const signedOut = supabase.auth.signOut();

show.addEventListener('click', () => {
  const visible = input.type === 'text';
  input.type = visible ? 'password' : 'text';
  show.textContent = visible ? 'Afficher' : 'Masquer';
  show.setAttribute('aria-pressed', String(!visible));
});

const MESSAGES = {
  wrong: 'Code incorrect.',
  too_many: 'Trop d’essais. Réessaie dans quelques minutes.',
  network: 'Pas de connexion internet. Réessaie dans un instant.',
};

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = input.value;
  if (!code) { input.focus(); return; }
  errorBox.classList.add('hidden');
  submit.disabled = true;
  submit.textContent = 'Vérification…';

  await signedOut;
  const result = await loginWithCode(code);
  if (result === 'prof' || result === 'agent') {
    location.replace(homeOf(result));
    return;
  }
  errorBox.textContent = MESSAGES[result] || MESSAGES.wrong;
  errorBox.classList.remove('hidden');
  input.select();
  submit.disabled = false;
  submit.textContent = 'Entrer';
});
