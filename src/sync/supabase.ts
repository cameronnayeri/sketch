import type { RemotePage, SyncAdapter } from './types';

/**
 * Supabase over plain REST (PostgREST + Storage + GoTrue), so no SDK ships in
 * the bundle. Schema and policies: docs/supabase.sql. Everything is scoped to
 * the signed-in user by row-level security and storage policies.
 */
export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

export interface Session {
  access_token: string;
  refresh_token: string;
  expires_at: number; // seconds
  user: { id: string; email?: string };
}

const SESSION_KEY = 'sketch.supabase.session';
const BUCKET = 'sketch';

export function loadSession(): Session | null {
  try {
    const s = localStorage.getItem(SESSION_KEY);
    return s ? (JSON.parse(s) as Session) : null;
  } catch {
    return null;
  }
}

function saveSession(s: Session | null) {
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  } catch {}
}

/** Send a magic sign-in link. The link returns to this page with tokens in the hash. */
export async function sendMagicLink(cfg: SupabaseConfig, email: string, redirectTo: string) {
  const r = await fetch(`${cfg.url}/auth/v1/otp`, {
    method: 'POST',
    headers: { apikey: cfg.anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, create_user: true, gotrue_meta_security: {}, options: { emailRedirectTo: redirectTo } }),
  });
  if (!r.ok) throw new Error(`magic link failed: ${r.status} ${await r.text()}`);
}

/** Pick up tokens from a magic-link redirect, if present. */
export async function consumeRedirect(cfg: SupabaseConfig): Promise<Session | null> {
  const h = new URLSearchParams(location.hash.replace(/^#/, ''));
  const access = h.get('access_token');
  const refresh = h.get('refresh_token');
  if (!access || !refresh) return null;
  history.replaceState(null, '', location.pathname + location.search);
  const user = await fetch(`${cfg.url}/auth/v1/user`, { headers: { apikey: cfg.anonKey, Authorization: `Bearer ${access}` } }).then((r) => r.json());
  const s: Session = {
    access_token: access,
    refresh_token: refresh,
    expires_at: Number(h.get('expires_at')) || Math.floor(Date.now() / 1000) + Number(h.get('expires_in') || 3600),
    user: { id: user.id, email: user.email },
  };
  saveSession(s);
  return s;
}

export function signOut() {
  saveSession(null);
}

export class SupabaseAdapter implements SyncAdapter {
  constructor(
    private cfg: SupabaseConfig,
    private session: Session,
  ) {}

  get userId() {
    return this.session.user.id;
  }

  private async token(): Promise<string> {
    if (this.session.expires_at - 60 > Date.now() / 1000) return this.session.access_token;
    const r = await fetch(`${this.cfg.url}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: this.cfg.anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: this.session.refresh_token }),
    });
    if (!r.ok) throw new Error(`session refresh failed: ${r.status}`);
    const j = await r.json();
    this.session = {
      access_token: j.access_token,
      refresh_token: j.refresh_token,
      expires_at: j.expires_at ?? Math.floor(Date.now() / 1000) + j.expires_in,
      user: { id: j.user?.id ?? this.session.user.id, email: j.user?.email ?? this.session.user.email },
    };
    saveSession(this.session);
    return this.session.access_token;
  }

  private async headers(extra: Record<string, string> = {}) {
    return { apikey: this.cfg.anonKey, Authorization: `Bearer ${await this.token()}`, ...extra };
  }

  async pull(since: number): Promise<RemotePage[]> {
    const q = `select=*&updated_at=gt.${since}&order=updated_at.asc`;
    const r = await fetch(`${this.cfg.url}/rest/v1/pages?${q}`, { headers: await this.headers() });
    if (!r.ok) throw new Error(`pull ${r.status}: ${await r.text()}`);
    const rows: any[] = await r.json();
    return rows.map((x) => ({
      id: x.id,
      rev: x.rev,
      updatedAt: Number(x.updated_at),
      deletedAt: x.deleted_at == null ? null : Number(x.deleted_at),
      title: x.title,
      width: x.width,
      height: x.height,
      background: x.background,
      createdAt: Number(x.created_at),
      layers: x.layers ?? [],
      activeIndex: x.active_index ?? 0,
      snapRects: x.snap_rects ?? [],
    }));
  }

  async push(p: RemotePage): Promise<void> {
    const body = {
      id: p.id,
      owner: this.userId,
      rev: p.rev,
      updated_at: p.updatedAt,
      deleted_at: p.deletedAt,
      title: p.title,
      width: p.width,
      height: p.height,
      background: p.background,
      created_at: p.createdAt,
      layers: p.layers,
      active_index: p.activeIndex,
      snap_rects: p.snapRects,
    };
    const r = await fetch(`${this.cfg.url}/rest/v1/pages?on_conflict=id`, {
      method: 'POST',
      headers: await this.headers({ 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`push ${r.status}: ${await r.text()}`);
  }

  private path(pageId: string, name: string) {
    return `${this.userId}/${pageId}/${name}`;
  }

  async putBlob(pageId: string, name: string, blob: Blob): Promise<void> {
    const r = await fetch(`${this.cfg.url}/storage/v1/object/${BUCKET}/${this.path(pageId, name)}`, {
      method: 'POST',
      headers: await this.headers({ 'x-upsert': 'true', 'Content-Type': blob.type || 'application/octet-stream' }),
      body: blob,
    });
    if (!r.ok) throw new Error(`upload ${r.status}: ${await r.text()}`);
  }

  async getBlob(pageId: string, name: string): Promise<Blob | null> {
    const r = await fetch(`${this.cfg.url}/storage/v1/object/authenticated/${BUCKET}/${this.path(pageId, name)}`, { headers: await this.headers() });
    if (r.status === 404 || r.status === 400) return null;
    if (!r.ok) throw new Error(`download ${r.status}`);
    return r.blob();
  }
}
