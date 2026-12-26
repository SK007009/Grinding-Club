/**
 * All personal browser data (attempt history, mistakes, custom papers, active
 * test sessions, notebooks, difficulty tags) lives on one device, so it must
 * belong to ONE account. Every storage key and IndexedDB name is derived from
 * the signed-in user id. Guests keep the plain legacy keys, so guest data can
 * never be read by a signed-in account and two accounts never share a bucket.
 */
let scope: string | null = null;
const listeners = new Set<() => void>();

export function setAccountScope(userId: string | null | undefined): void {
  const next = typeof userId === "string" && userId.trim() ? userId.trim() : null;
  scope = next;
}

export function getAccountScope(): string | null {
  return scope;
}

export function subscribeAccountScope(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Call AFTER the new scope is committed so subscribers re-read their data. */
export function notifyAccountScope(): void {
  for (const listener of [...listeners]) listener();
}

/** localStorage key for this account; guests keep the legacy key. */
export function accountStorageKey(base: string): string {
  return scope ? `${base}:u:${scope}` : base;
}

/** IndexedDB database name for this account; guests keep the legacy name. */
export function accountDbName(base: string): string {
  return scope ? `${base}:u:${scope}` : base;
}
