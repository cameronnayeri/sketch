import { S, setU, setArchiveTick, flash } from '../state';
import type { SyncEngine } from './engine';

let sync: SyncEngine | null = null;
let interval = 0;

export interface SyncHooks {
  flush: () => Promise<void>;
  openPageId: () => string;
  reloadOpenPage: () => Promise<void>;
  isDirty: () => boolean;
}

/** Start sync if it's configured and signed in. Loaded lazily so it costs nothing otherwise. */
export async function startSync(hooks: SyncHooks) {
  stopSync();
  const { url, anonKey } = S.sync;
  if (!url || !anonKey) return setU({ sync: 'off', syncUser: '' });
  const sb = await import('./supabase');
  const cfg = { url: url.replace(/\/+$/, ''), anonKey };
  const session = (await sb.consumeRedirect(cfg).catch(() => null)) ?? sb.loadSession();
  if (!session) return setU({ sync: 'off', syncUser: '' });
  const { SyncEngine } = await import('./engine');
  sync = new SyncEngine(new sb.SupabaseAdapter(cfg, session));
  setU({ syncUser: session.user.email ?? session.user.id.slice(0, 8) });
  sync.onStatus = (s) => setU({ sync: s, syncError: sync?.lastError ?? '' });
  sync.beforeRun = hooks.flush;
  sync.onPulled = async (id) => {
    setArchiveTick((n) => n + 1);
    if (id === hooks.openPageId() && !hooks.isDirty()) await hooks.reloadOpenPage();
  };
  window.addEventListener('online', onOnline);
  interval = window.setInterval(() => document.visibilityState === 'visible' && sync?.kick(0), 120e3);
  sync.run();
}

function onOnline() {
  sync?.kick(500);
}

export function stopSync() {
  clearInterval(interval);
  window.removeEventListener('online', onOnline);
  sync = null;
}

export function kickSync() {
  sync?.kick();
}

export async function syncNow() {
  if (!sync) return flash('SYNC NOT SET UP', 'warn');
  await sync.run();
  flash(sync.status === 'error' ? 'SYNC ERROR' : 'SYNCED');
}

export async function sendLink(email: string) {
  const { url, anonKey } = S.sync;
  const sb = await import('./supabase');
  await sb.sendMagicLink({ url: url.replace(/\/+$/, ''), anonKey }, email, location.origin + location.pathname);
}

export async function signOutSync() {
  const sb = await import('./supabase');
  sb.signOut();
  stopSync();
  setU({ sync: 'off', syncUser: '' });
}
