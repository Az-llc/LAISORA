import { randomUUID } from "node:crypto";
import { evictOldestOver } from "./evict-oldest";

export interface CursorPosition<P> {
  scopeKey: string;
  position: P;
}

export interface ScopedCursors<R, P extends string | number> {
  readonly scopes: ReadonlyMap<string, R>;
  readonly cursorCount: () => number;
  register(scopeKey: string, registration: R, scopeMax: number): void;
  release(scopeKey: string): void;
  has(scopeKey: string): boolean;
  touch(scopeKey: string): R;
  cursorFor(scopeKey: string, position: P): string;
  cursorAt(token: string): CursorPosition<P> | undefined;
  clear(): void;
}

export function createScopedCursors<R, P extends string | number>(cursorMax: number, unavailable: () => Error): ScopedCursors<R, P> {
  const scopes = new Map<string, R>();
  const cursors = new Map<string, CursorPosition<P>>();
  const cursorTokens = new Map<string, string>();
  const dedupeKey = (scopeKey: string, position: P): string => `${scopeKey} ${position}`;
  const forgetCursorToken = (token: string, state: CursorPosition<P>): void => {
    const key = dedupeKey(state.scopeKey, state.position);
    if (cursorTokens.get(key) === token) cursorTokens.delete(key);
  };
  const dropCursor = (token: string): void => {
    const state = cursors.get(token);
    cursors.delete(token);
    if (state !== undefined) forgetCursorToken(token, state);
  };
  const dropScopeCursors = (scopeKey: string): void => {
    for (const [token, state] of cursors) {
      if (state.scopeKey === scopeKey) dropCursor(token);
    }
  };
  const dropScope = (scopeKey: string): void => {
    scopes.delete(scopeKey);
    dropScopeCursors(scopeKey);
  };
  return {
    scopes,
    cursorCount: () => cursors.size,
    register(scopeKey, registration, scopeMax) {
      scopes.delete(scopeKey);
      scopes.set(scopeKey, registration);
      evictOldestOver(scopes, scopeMax, dropScopeCursors);
    },
    release: dropScope,
    has: (scopeKey) => scopes.has(scopeKey),
    touch(scopeKey) {
      const registration = scopes.get(scopeKey);
      if (registration === undefined) throw unavailable();
      scopes.delete(scopeKey);
      scopes.set(scopeKey, registration);
      return registration;
    },
    cursorFor(scopeKey, position) {
      const key = dedupeKey(scopeKey, position);
      const existing = cursorTokens.get(key);
      if (existing !== undefined && cursors.has(existing)) return existing;
      const token = randomUUID();
      cursors.set(token, { scopeKey, position });
      cursorTokens.set(key, token);
      evictOldestOver(cursors, cursorMax, forgetCursorToken);
      return token;
    },
    cursorAt: (token) => cursors.get(token),
    clear() {
      scopes.clear();
      cursors.clear();
      cursorTokens.clear();
    },
  };
}
