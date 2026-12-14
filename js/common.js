// Shared code used by every page
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY, EDITION } from './config.js';

export { EDITION };
// The login is kept only while the browser tab is open (sessionStorage):
// closing the tab or the browser logs out automatically.
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { storage: window.sessionStorage, persistSession: true },
});

// The bac sections. "id" is what is saved in the database.
export const SECTIONS = [
  { id: 'let',   code: 'L',  ticket: 'LET', label: 'Lettres' },
  { id: 'math',  code: 'M',  ticket: 'MAT', label: 'Mathématiques' },
  { id: 'sc',    code: 'SE', ticket: 'SCE', label: 'Sciences expérimentales' },
  { id: 'eco',   code: 'EG', ticket: 'ECO', label: 'Économie et gestion' },
  { id: 'tech',  code: 'ST', ticket: 'TEC', label: 'Sciences techniques' },
  { id: 'info',  code: 'SI', ticket: 'INF', label: 'Sciences de l’informatique' },
  { id: 'sport', code: 'SP', ticket: 'SPO', label: 'Sport' },
];
// Talks for teachers are marked with this extra "section"
export const TEACHER_SECTION = { id: 'ens', code: 'EN', ticket: 'ENS', label: 'Enseignants' };
export const ALL_SECTIONS = [...SECTIONS, TEACHER_SECTION];
export const sectionById = (id) => ALL_SECTIONS.find((s) => s.id === id);

// "2027-02-16" -> "mar. 16 févr."
export function formatDate(isoDate) {
  const d = new Date(isoDate + 'T00:00:00');
  return d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
}
// "09:00:00" -> "9h00"
export function formatTime(t) {
  const [h, m] = String(t).split(':');
  return `${Number(h)}h${m}`;
}
// 124, "let" -> "FB27-LET-000124"
export function ticketNumber(no, sectionId) {
  const s = sectionById(sectionId);
  return `FB${EDITION.slice(-2)}-${s ? s.ticket : 'XXX'}-${String(no).padStart(6, '0')}`;
}

// Saves the student's choices between pages (cleared when the tab closes)
export const store = {
  get(key) { try { return JSON.parse(sessionStorage.getItem('fb_' + key)); } catch { return null; } },
  set(key, value) { try { sessionStorage.setItem('fb_' + key, JSON.stringify(value)); } catch {} },
  clear() { try { Object.keys(sessionStorage).filter((k) => k.startsWith('fb_')).forEach((k) => sessionStorage.removeItem(k)); } catch {} },
};

// Builds an HTML element safely (text is never read as HTML).
// el('p', { class: 'note' }, 'Bonjour', el('strong', {}, 'toi'))
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') node.className = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

// Sign-up pages call this: once sign-ups are closed, back to the home page
// (which shows the "Oups !" message)
export async function redirectIfClosed() {
  const { data, error } = await supabase.rpc('registration_status');
  if (!error && data && data.open === false) location.replace('index.html');
}

// Turns a database error code into a sentence for the user
const MESSAGES = {
  CHOIX_INVALIDE: 'Ton choix de conférences n’est pas valide. Reviens à l’étape précédente.',
  SECTION_INVALIDE: 'Section inconnue. Reviens au début.',
  NOM_INVALIDE: 'Vérifie ton nom et ton prénom.',
  DATE_INVALIDE: 'Vérifie ta date de naissance.',
  TEL_INVALIDE: 'Le numéro de téléphone doit contenir 8 chiffres.',
  CIN_INVALIDE: 'Le numéro de CIN doit contenir 8 chiffres.',
  EMAIL_INVALIDE: 'Vérifie ton adresse e-mail.',
  ELEVE_DOUBLON: 'Tu es déjà inscrit(e) : un élève avec ce nom, ce prénom et cette date de naissance existe déjà. Si tu as perdu ton billet, contacte l’organisateur.',
  CIN_DEJA_INSCRITE: 'Cette CIN est déjà inscrite. Si tu as perdu ton billet, contacte l’organisateur.',
  COMPLET: 'Une des conférences choisies vient d’être complète. Reviens à l’étape précédente pour en choisir une autre.',
  NON_AUTORISE: 'Ce compte n’a pas accès à cette fonction.',
  INSCRIPTIONS_FERMEES: 'Les inscriptions sont terminées.',
  MEME_HORAIRE: 'Deux de tes conférences ont lieu à la même heure. Reviens à l’étape précédente pour en changer une.',
  CODE_INVALIDE: 'Code enseignant incorrect.',
  AUCUN_CHOIX: 'Cochez au moins une participation.',
  ENSEIGNANT_DEJA_INSCRIT: 'Vous êtes déjà inscrit(e) avec ce nom et cet établissement.',
  ETABLISSEMENT_INVALIDE: 'Vérifiez le nom de l’établissement.',
  MATIERE_INVALIDE: 'Vérifiez la matière enseignée.',
  CODE_TROP_COURT: 'Le code doit contenir au moins 8 caractères.',
};
export function errorText(error) {
  const msg = (error && error.message) || '';
  const code = Object.keys(MESSAGES).find((c) => msg.includes(c));
  if (code) return MESSAGES[code];
  if (/fetch|network/i.test(msg)) return 'Pas de connexion internet. Réessaie dans un instant.';
  return 'Une erreur est survenue. Réessaie dans un instant.';
}
