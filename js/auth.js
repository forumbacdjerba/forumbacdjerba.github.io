// Access to the private pages (teacher space and scanner).
// Logging in happens on prive.html with an access code.
import { supabase } from './common.js';
import { PROF_EMAIL, AGENT_EMAIL } from './config.js';

// 'prof', 'agent', or null when not logged in
export async function currentRole() {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return null;
  const { data: role, error } = await supabase.rpc('my_role');
  return error ? null : role;
}

export const homeOf = (role) => (role === 'agent' ? 'scanner.html' : 'prof.html');

// Shows the page only to the allowed roles, otherwise sends the person away
export async function requireRole(allowed, onReady) {
  const role = await currentRole();
  if (!role) {
    await supabase.auth.signOut();
    location.replace('prive.html');
    return;
  }
  if (!allowed.includes(role)) {
    location.replace(homeOf(role));
    return;
  }
  document.getElementById('app').classList.remove('hidden');
  onReady(role);
}

// Tries the code as the prof password, then as the agent password.
// Returns 'prof', 'agent', or an error word: 'wrong' | 'too_many' | 'network'
export async function loginWithCode(code) {
  for (const email of [PROF_EMAIL, AGENT_EMAIL]) {
    const { error } = await supabase.auth.signInWithPassword({ email, password: code });
    if (!error) {
      const role = await currentRole();
      if (role) return role;
      await supabase.auth.signOut();
      return 'wrong';
    }
    if (error.status === 429) return 'too_many';
    if (!error.status || /fetch|network/i.test(error.message)) return 'network';
  }
  return 'wrong';
}

export async function logout() {
  await supabase.auth.signOut();
  location.href = 'index.html';
}
