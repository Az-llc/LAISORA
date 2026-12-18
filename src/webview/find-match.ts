export interface FindSegment { readonly part: number; readonly from: number; readonly to: number; readonly match: number }

const FIND_BLOCKS = "div, p, li, td, th, pre, summary, blockquote, section, details, dd, dt, button";

export function findSegments(parts: readonly string[], query: string, firstMatch = 0): FindSegment[] {
  const lowerQuery = query.toLowerCase();
  if (lowerQuery === "") return [];
  const lower = parts.join("").toLowerCase();
  const segments: FindSegment[] = [];
  let match = firstMatch;
  let first = 0;
  let firstStart = 0;
  for (let at = lower.indexOf(lowerQuery); at !== -1; at = lower.indexOf(lowerQuery, at + query.length)) {
    const end = at + query.length;
    while (first < parts.length && firstStart + parts[first].length <= at) firstStart += parts[first++].length;
    for (let part = first, start = firstStart; part < parts.length && start < end; start += parts[part++].length) {
      const from = Math.max(at - start, 0);
      const to = Math.min(end - start, parts[part].length);
      if (from < to) segments.push({ part, from, to, match });
    }
    match++;
  }
  return segments;
}

function textRuns(root: Element, unsearched: string): Text[][] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode(node: Node): number {
      if (node.nodeType === Node.ELEMENT_NODE) return node.nodeName === "BR" ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      return node.parentElement !== null && node.parentElement.closest(unsearched) === null ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  const runs: Text[][] = [];
  let runBlock: Element | null = null;
  let broken = true;
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node.nodeType !== Node.TEXT_NODE) {
      broken = true;
      continue;
    }
    const block = node.parentElement?.closest(FIND_BLOCKS) ?? null;
    if (broken || block !== runBlock) runs.push([]);
    runs[runs.length - 1].push(node as Text);
    runBlock = block;
    broken = false;
  }
  return runs;
}

export function markMatches(root: Element, query: string, unsearched: string): HTMLElement[][] {
  const marks: HTMLElement[][] = [];
  for (const run of textRuns(root, unsearched)) {
    const segments = findSegments(run.map((node) => node.data), query, marks.length);
    for (let index = 0; index < segments.length;) {
      const { part } = segments[index];
      const node = run[part];
      const text = node.data;
      const frag = document.createDocumentFragment();
      let lastIdx = 0;
      for (; index < segments.length && segments[index].part === part; index++) {
        const { from, to, match } = segments[index];
        if (from > lastIdx) frag.appendChild(document.createTextNode(text.slice(lastIdx, from)));
        const mark = document.createElement("mark");
        mark.className = "find-match";
        mark.textContent = text.slice(from, to);
        frag.appendChild(mark);
        (marks[match] ??= []).push(mark);
        lastIdx = to;
      }
      if (lastIdx < text.length) frag.appendChild(document.createTextNode(text.slice(lastIdx)));
      node.replaceWith(frag);
    }
  }
  return marks;
}

export function unwrapMarks(marks: readonly HTMLElement[][]): void {
  const parents = new Set<Node>();
  for (const mark of marks.flat()) {
    const parent = mark.parentNode;
    if (parent === null) continue;
    parents.add(parent);
    mark.replaceWith(...Array.from(mark.childNodes));
  }
  parents.forEach((parent) => parent.normalize());
}
