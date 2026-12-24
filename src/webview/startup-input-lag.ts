export interface KeyDelay {
  start: number;
  toHandler: number;
  toPaint: number;
}

export interface Span {
  start: number;
  duration: number;
}

export interface MessageSpan extends Span {
  type: string;
}

const WATCH_MS = 30_000;
const WORST_SHOWN = 5;

const longestFirst = <T>(items: readonly T[], length: (item: T) => number): T[] =>
  [...items].sort((a, b) => length(b) - length(a)).slice(0, WORST_SHOWN);
const total = (spans: readonly Span[]): number => Math.round(spans.reduce((sum, span) => sum + span.duration, 0));
const listed = (items: readonly string[]): string => items.join(", ") || "none";

export function startupInputLagLine(
  typed: number, keys: readonly KeyDelay[], tasks: readonly Span[], messages: readonly MessageSpan[]
): string {
  const at = (start: number, duration: number): string => `@${Math.round(start)} ${Math.round(duration)}ms`;
  const slowKeys = longestFirst(keys, (key) => key.toPaint)
    .map((key) => `${at(key.start, key.toPaint)} (wait ${Math.round(key.toHandler)}ms)`);
  const slowTasks = longestFirst(tasks, (task) => task.duration).map((task) => at(task.start, task.duration));
  const slowMessages = longestFirst(messages, (message) => message.duration)
    .map((message) => `${message.type} ${at(message.start, message.duration)}`);
  return `typed=${typed}; slowest keys: ${listed(slowKeys)}; ` +
    `long tasks=${tasks.length} total ${total(tasks)}ms: ${listed(slowTasks)}; ` +
    `messages=${messages.length} total ${total(messages)}ms: ${listed(slowMessages)}`;
}

let messages: MessageSpan[] | null = null;

export function noteHostMessage(type: string, start: number): void {
  messages?.push({ type, start, duration: performance.now() - start });
}

export function watchStartupInputLag(report: (line: string) => void): void {
  let typed = 0;
  const keys: KeyDelay[] = [];
  const tasks: Span[] = [];
  const seen: MessageSpan[] = [];
  messages = seen;
  const onKey = (): void => { typed++; };
  const keyObserver = new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as PerformanceEventTiming[]) {
      if (entry.name === "keydown") {
        keys.push({ start: entry.startTime, toHandler: entry.processingStart - entry.startTime, toPaint: entry.duration });
      }
    }
  });
  const taskObserver = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) tasks.push({ start: entry.startTime, duration: entry.duration });
  });
  window.addEventListener("keydown", onKey, true);
  keyObserver.observe({ type: "event", buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
  taskObserver.observe({ type: "longtask", buffered: true });
  setTimeout(() => {
    messages = null;
    window.removeEventListener("keydown", onKey, true);
    keyObserver.disconnect();
    taskObserver.disconnect();
    report(startupInputLagLine(typed, keys, tasks, seen));
  }, WATCH_MS);
}
