import { listenerSet } from "./listener-set";
import type { Session } from "./session";

const listeners = listenerSet<[s: Session]>();

export function onWaitNotifySignal(listener: (s: Session) => void): void {
  listeners.subscribe(listener);
}

export function signalWaitNotify(s: Session): void {
  listeners.notify(s);
}
