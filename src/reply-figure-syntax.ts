export const STATUS_MARKS = { ok: "✓", ng: "✗", wait: "…" } as const;
export const FLOW_MARKS = { done: STATUS_MARKS.ok, now: "▶" } as const;
export const GRADE_MARKS = { best: "◎", good: "○", fair: "△", poor: "×" } as const;
export const CHANGE_ARROW = " → ";
export const NOTE_SEPARATOR = "：";
export const KV_KEY = /^(\s*[^:：。\n]{1,24}?[:：])(?![\d\\/])/;
export const RECOMMENDED_WORDS = ["おすすめ", "推奨", "recommended"] as const;

export function replyFiguresInstruction(): string {
  const recommended = `（${RECOMMENDED_WORDS[0]}）`;
  return [
    "Use these Markdown shapes only when the content really has that shape; LAISORA draws them as figures.",
    `Item states: a bullet list whose every item starts with ${STATUS_MARKS.ok}, ${STATUS_MARKS.ng} or ${STATUS_MARKS.wait} and a space, then name${NOTE_SEPARATOR}note.`,
    `Before and after: a bullet list of two or more items, each "A${CHANGE_ARROW}B" with exactly one arrow.`,
    `Comparing options: a table whose first column is the criterion and every other cell starts with ${Object.values(GRADE_MARKS).join(" ")} and a space; add ${recommended} to the recommended option's header.`,
    `Steps: a numbered list where done steps start with ${FLOW_MARKS.done} and a space, the current step with ${FLOW_MARKS.now} and a space, the rest unmarked.`,
  ].join("\n");
}
