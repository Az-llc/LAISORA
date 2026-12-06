export interface ListenerSet<A extends unknown[] = []> {
  subscribe(listener: (...args: A) => void): () => void;
  notify(...args: A): void;
}

export function listenerSet<A extends unknown[] = []>(): ListenerSet<A> {
  const listeners = new Set<(...args: A) => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    notify(...args) {
      for (const listener of listeners) listener(...args);
    },
  };
}
