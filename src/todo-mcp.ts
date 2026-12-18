import { z } from "zod";
import type * as Sdk from "@anthropic-ai/claude-agent-sdk" with { "resolution-mode": "import" };
import type { RootGate, RootGateScope } from "./root-gate";
import {
  isClaudeOwnChange, linkedTodoItem, TODO_LAISORA, liveChildren, memoStaleSince, parseTodoChangeId, TODO_ADD_MANY_MAX, TODO_CLAUDE_DEPTH_MAX, TODO_ADD_PLACEMENT_BASES, TODO_TIDY_KINDS, TODO_TIDY_STEPS_MAX, type TodoAddNode, todoAgentMarker,
  todoBindableFolder, todoFailureResultText, todoClaudeNeverReverts, TODO_STABLE_TOUCH_MS, TODO_STABLE_PIN_MS, TODO_STABLE_REMOVE_MS,
  todoConversationFolder, todoDoneTwin, todoLinkDoc, TODO_DOC_LABEL_MAX, TODO_DOC_TARGET_MAX, TODO_ESTIMATE_PATTERN, TODO_REPEAT_PATTERN, TODO_TAGS_MAX, TODO_WAITING_MAX, type TodoLinkProblem, todoFinishedIds, todoTidySignals, todoFolderGroup, todoGroupsOf, todoItemNumbers, todoItemPath, todoPlaceOf, todoPlaceText, todoWriteResultText, TODO_DUE_PATTERN, TODO_GROUP_MAX, TODO_GUESS_REASON_MAX, TODO_MEMO_TEXT_MAX,
  TODO_PRIORITIES, TODO_SERVER_NAME, TODO_STATE_BRACKETS, TODO_STATE_CHECKBOXES, TODO_STATE_SEPARATORS, TODO_STATE_TRAILING_WORDS, TODO_STATE_WORDS, TODO_TITLE_PARTICLES, todoTitlePlaceOf, todoTitleRepeat, TODO_TOOL_KINDS, todoToolName, type TodoToolKind, TODO_STATES, TODO_TITLE_MAX, TODO_WRITE_TOOLS, WORK_MEMO_SECTIONS, type WorkMemoSection, type TodoDocument, type TodoItem, type TodoMemoVersion,
  type TodoChange, type TodoOperation, type TodoOperationError, type TodoPlacementBasis, type TodoOperationFailure, type TodoOperationResult, type TodoRevertBlock, type TodoTidyStep,
} from "./todo-model";
import { describeTodoError, TodoStoreError, type TodoStore } from "./todo-store";
import { changeGeneration, TODO_CLAUDE_CHANGES_MAX, todoClaudeChangeUnits, todoClipped } from "./todo-change-view";
import { TODO_CHANGES_REQUEST_MAX } from "./protocol";
import { TODO_SPLIT_FENCE_INFO } from "./markdown-ast";
import { MIGRATION_CATEGORIES } from "./migration-categories";
import { CLAUDE_ENV_ENTRIES } from "./migration-plan";
import { todoGroupLabel } from "./todo-labels";

export { TODO_SERVER_NAME } from "./todo-model";
export const TODO_WRITE_TOOL_NAMES: readonly string[] = TODO_WRITE_TOOLS;
export const TODO_TOOL_NAMES = TODO_TOOL_KINDS.map(todoToolName);

const TODO_HOUR_MS = 60 * 60_000;
const TODO_DAY_MS = 24 * TODO_HOUR_MS;
const span = (ms: number) => ms % TODO_DAY_MS === 0 ? `${ms / TODO_DAY_MS} days` : `${ms / TODO_HOUR_MS} hours`;
const TODO_DEPTH_EXAMPLE = Array.from({ length: TODO_CLAUDE_DEPTH_MAX }, (_, level) => level === 0 ? "01" : Array.from({ length: level + 1 }, (_, at) => at + 1).join(".")).join(" / ");
const TODO_STABLE_RULE = `Items in progress (or holding one), items the user changed in the last ${span(TODO_STABLE_TOUCH_MS)} and items the user moved in the last ${span(TODO_STABLE_PIN_MS)} are not moved or retitled, and items you moved in the last ${span(TODO_STABLE_REMOVE_MS)} are not moved again, when you do it on your own initiative; with requested set because the user explicitly asked for this change, none of these rules apply.`;
const TODO_REQUESTED = z.literal(true).optional().describe("Set only when the user explicitly asked for this change in this conversation; it lifts every rule that keeps items in place or keeps their titles, and the change shows as done on request.");
export const TODO_LIST_ITEMS_MAX = 150;
export const TODO_LIST_CHANGES_MAX = 30;
const TODO_LIST_CHANGE_TEXT_MAX = 200;
const TODO_ASKED_REVERT = "Use it only when the user asks you to take back something you did in the ToDo list.";
const TODO_REVERT_REACH = "It takes back only your own changes; the user's own edits, the user's taking back of your changes and the items the user deleted stay with the user.";
const TODO_SCOPE = "The user's persistent TODO list: one per PC, shared by every LAISORA window and conversation, kept across restarts. It is not this conversation's plan: use TaskCreate/TaskUpdate (or TodoWrite) for the steps of the current request, and this TODO list only for items the user asks to keep or track beyond this conversation.";
const TODO_ROOT_ONLY = "Only the main conversation may change the TODO list; a subagent reports to the main conversation, which writes.";
const TODO_MIGRATION_TOOL_KINDS = ["export_migration", "import_migration", "rebind_migrated_folder"] as const;
export const TODO_ROOT_SCOPE: RootGateScope = { tools: [...TODO_WRITE_TOOL_NAMES, ...TODO_MIGRATION_TOOL_KINDS.map(kind => `mcp__${TODO_SERVER_NAME}__${kind}`)], denial: TODO_ROOT_ONLY };
const TODO_CHILD_GROUP_NOTE = "The group was not set: a sub-item follows the group of its top-level item. Set the group on the top-level item instead.";
const TODO_MEMO_STALE_NOTE = "A conversation linked to this item worked after the work memo was last written, so the memo may be out of date; check it against the current state and rewrite the sections that changed.";
const TODO_CASE_RULES = "A group is one case with its own lifetime (a product, a client case, a household area); words for a kind of list or work (roadmap, bugs, research, ideas) are never groups but top-level items inside the case. The case comes from, in this order: a case word in the request (and the aliases list returns in context), the group of the item this conversation is linked to, what the conversation is about and the folder of the files it read or edited (list's context). With any of these signals, place the item in the most likely case and tell the user in one line in their language with the path the result returns, e.g. \"<path> に入れました。違ったら言ってください\"; do not stop to ask. Use No group only when there is no signal at all. Items the user added themselves are often quick captures to be organized, not a structure to copy. In a conversation about several topics, only sub-tasks of the linked work go under the linked item; other cases go to their own group.";
const TODO_PATH_READING = "Read each item as one line: group › ancestors › title.";
const TODO_TITLE_COMPARE = "compared ignoring case, full/half width, spaces, punctuation and symbols";
const TODO_REPEAT_RULE = `${TODO_PATH_READING} A title adds only what that line does not already say. A title that obviously repeats the line (${TODO_TITLE_COMPARE}, it is its group's name or an ancestor's title, or begins with one followed by a space, punctuation, a symbol or one of ${TODO_TITLE_PARTICLES.join(" ")}) is not refused: the write result lists it under repeats with what to do, and list shows it as the repeatsPlace tidy signal.`;
const TODO_REPEAT_CHECKED: readonly TodoToolKind[] = ["add", "update", "move", "tidy"];
const TODO_REPEAT_FIX = "Each item in repeats has a title that its path already says (word = the repeated group name or ancestor title); rename it now (update or tidy rename) so the path reads as one line.";
const TODO_TITLE_SAME = `the same as another open item's title under the same parent (at the top level, in the same group), ${TODO_TITLE_COMPARE}`;
const TODO_STATE_MARKERS = `a state marker (case-sensitive): a leading ${TODO_STATE_CHECKBOXES.join(" ")}; ${TODO_STATE_WORDS.join(" ")} between any opening bracket ${TODO_STATE_BRACKETS.map(([open]) => open).join(" ")} and any closing bracket ${TODO_STATE_BRACKETS.map(([, close]) => close).join(" ")} at the start or end; or a trailing ${TODO_STATE_TRAILING_WORDS.join(" ")} after a space or ${TODO_STATE_SEPARATORS.join(" ")}`;
const TODO_MOVE_TITLE_RULE = `move, update changing a top-level item's group, and tidy move refuse the moved item when its title is ${TODO_TITLE_SAME} at the destination.`;
const TODO_TITLE_RULE = `${TODO_REPEAT_RULE} Refused with the reason: a title ${TODO_TITLE_SAME}; a title with ${TODO_STATE_MARKERS}; a title longer than ${TODO_TITLE_MAX} characters. ${TODO_MOVE_TITLE_RULE}`;
const TODO_TIDY_ADD_FOLD = `tidy add puts a node whose title matches an existing sub-item's (open or done, ${TODO_TITLE_COMPARE}) into that sub-item instead of adding it.`;
const TODO_ITEM_RULES = `A top-level item is a theme or deliverable worth its own conversation, a child is a task one sitting finishes, a grandchild is a step; items are at most ${TODO_CLAUDE_DEPTH_MAX} levels (${TODO_DEPTH_EXAMPLE}) and finer detail goes into the work memo. Titles state the outcome or action, one per item. ${TODO_TITLE_RULE} Reuse an item that already says the same thing instead of adding another. Set due and priority only when the source states them.`;
const TODO_NEW_GROUP_WHEN = "only when the request names a case that matches no existing group";
const TODO_NEAR_GROUP_RULE = "A name close to an existing group is not created, even with new_group.";
const TODO_TIDY_STEP_TEXT: Record<(typeof TODO_TIDY_KINDS)[number], { readonly step: string; readonly use: string }> = {
  move: { step: "put the item under parent (null = top level, then group names its case)", use: "file items into their case and parent" },
  merge: { step: "fold the item into the item into (its sub-items and memo text go there, the item goes to recently deleted)", use: "merge duplicates" },
  flatten: { step: "fold the only sub-item of the item into it", use: "fold a single-child parent" },
  foldDone: { step: "set the item done so it folds away", use: "set finished work done" },
  rename: { step: "rewrite the title as an outcome", use: "rewrite rough titles as outcomes, keeping the original wording" },
  add: { step: "add sub-items (a breakdown) under the item", use: "break an item down" },
};
const TODO_TIDY_USES = (() => {
  const uses = TODO_TIDY_KINDS.map(kind => `${TODO_TIDY_STEP_TEXT[kind].use} (${kind})`);
  return `${uses.slice(0, -1).join(", ")} and ${uses[uses.length - 1]}`;
})();
const TODO_IMPORT_RULES = "When turning material (a ledger, notes, an image) into items: first check which entries are still open in the source and add only those; build the skeleton first (the container and the themes the source has), and do not invent sub-items the source does not have (leave a leaf and write 分解する in its next section); write the source and how many entries you skipped and why into the parent's work memo. Decisions, questions and facts go into the work memo sections, not into items.";

export interface TodoLinkedItem {
  readonly id: string;
  readonly title: string;
  readonly parent?: { readonly id: string; readonly title: string };
}

export interface TodoConversationContext {
  readonly cwd: string;
  readonly files: readonly string[];
  readonly roots?: readonly string[];
  readonly home?: string;
}

let workspaceRoots: () => readonly string[] = () => [];

export function setTodoWorkspaceRoots(read: () => readonly string[]): void {
  workspaceRoots = read;
}

export function todoWorkspaceRoots(): readonly string[] {
  return workspaceRoots();
}

export function todoLinkedInstruction(item: TodoLinkedItem): string {
  const which = item.parent
    ? `the TODO sub-item "${item.title}" (id ${item.id}) of "${item.parent.title}" (id ${item.parent.id}); this is its child conversation`
    : `the TODO item "${item.title}" (id ${item.id}); this is its parent conversation`;
  return [
    `This conversation is linked to ${which}.`,
    `Keep that item's work memo current with ${todoToolName("write_memo")} as the work moves (where it stands, next steps, decisions, open points, files); the memo is how later conversations and handoffs pick the work up. Read the item and its memo with ${todoToolName("list")} (id ${item.id}); its text is not repeated in this prompt.`,
    item.parent
      ? `Read the parent's work memo by reference with ${todoToolName("list")} (id ${item.parent.id}); do not copy it into this item's memo.`
      : "Sub-items can run as background agents that report back here, and you write their results into the TODO list; the user can also split a sub-item into its own child conversation.",
    ...(item.parent ? [] : [
      `When you start a subagent (Agent tool) to work on one of this item's sub-items, end the Agent call's description with ${todoAgentMarker("<sub-item id>")}, for example "Draft the outline ${todoAgentMarker("a1b2c3d4")}"; put nothing after it and never put it at the start of the description.`,
      `When a sub-item would be better worked in its own child conversation than here, you may suggest that with a fenced code block whose info string is ${TODO_SPLIT_FENCE_INFO} and whose body is one JSON object {"item": "<sub-item id>", "reason": "<one short sentence>"}; the user decides whether to split it.`,
    ]),
    `Set the item's state with ${todoToolName("set_state")} when the work on it starts and when it is done.`,
  ].join(" ");
}

export const TODO_PARENT_DECISIONS_MAX = 4000;

export interface TodoDecisionsGiven {
  readonly parentId: string;
  readonly version: number;
}

export interface TodoParentDecisions {
  readonly id: string;
  readonly title: string;
  readonly decisions?: Pick<TodoMemoVersion, "version" | "text">;
}

export function todoParentDecisionsContext(given: TodoDecisionsGiven | undefined, parent: TodoParentDecisions | undefined): { readonly text?: string; readonly given: TodoDecisionsGiven | undefined } {
  const decisions = parent?.decisions;
  if (!parent || !decisions || decisions.text.trim() === "") return { given };
  if (given?.parentId === parent.id && decisions.version <= given.version) return { given };
  const cut = decisions.text.length > TODO_PARENT_DECISIONS_MAX;
  const text = [
    `LAISORA attached this note to the user's message; the user did not type it. Below is the decisions section of the work memo of the parent TODO item "${parent.title}" (id ${parent.id}) as it stands now; it replaces any earlier copy LAISORA attached in this conversation.`,
    `<parent-decisions>\n${todoClipped(decisions.text, TODO_PARENT_DECISIONS_MAX)}\n</parent-decisions>`,
    ...(cut ? [`The section was cut after ${TODO_PARENT_DECISIONS_MAX} characters; read the rest with ${todoToolName("list")} (id ${parent.id}).`] : []),
  ].join("\n\n");
  return { text, given: { parentId: parent.id, version: decisions.version } };
}

const id = z.string().min(1).describe("Item id as shown by list.");
const title = z.string().min(1).max(TODO_TITLE_MAX);
const memoPlainText = z.string().max(TODO_MEMO_TEXT_MAX, `A work memo section holds at most ${TODO_MEMO_TEXT_MAX} characters; keep the memo to what the next conversation needs.`);
const memoText = z.union([memoPlainText, z.object({ text: memoPlainText })]);
const due = z.string().regex(TODO_DUE_PATTERN).describe("Due date, YYYY-MM-DD.");
const group = z.string().min(1).max(TODO_GROUP_MAX).describe("Name of an existing group (the case); sub-items follow the group of their top-level item.");
const newGroup = z.literal(true).describe(`Create the group named in group; set it ${TODO_NEW_GROUP_WHEN}. ${TODO_NEAR_GROUP_RULE}`);
const position = z.number().int().min(0).optional().describe("0-based position among the new siblings; omitted = last.");
const start = z.string().regex(TODO_DUE_PATTERN).describe("Start date, YYYY-MM-DD.");
const priority = z.enum(TODO_PRIORITIES).describe("Priority: p0 = top, p1 high, p2 medium, p3 low.");
const waiting = z.string().min(1).max(TODO_WAITING_MAX).describe("Whose reply or what the item waits for.");
const repeat = z.string().regex(TODO_REPEAT_PATTERN).describe("Repeat mark: daily, weekly-0 to weekly-6 (0 = Sunday), monthly-first or monthly-last. It is only a mark: completing the item does not create the next one.");
const estimate = z.string().regex(TODO_ESTIMATE_PATTERN).describe("Estimated work time in hours, e.g. 1.5.");
const tags = z.string().min(1).max(TODO_TAGS_MAX).describe("Tags as free text.");
const reason = (field: string) => z.string().min(1).max(TODO_GUESS_REASON_MAX)
  .describe(`Set only when you estimated the ${field} yourself instead of being told it: the evidence in one short sentence. The user sees the ${field} marked as estimated with this reason until they change it.`);
const itemFields = { due: due.optional(), start: start.optional(), priority: priority.optional(),
  waiting: waiting.optional(), repeat: repeat.optional(), estimate: estimate.optional(), tags: tags.optional(),
  due_reason: reason("due date").optional(), priority_reason: reason("priority").optional(), group: group.optional(), new_group: newGroup.optional(),
  basis: z.enum(TODO_ADD_PLACEMENT_BASES).optional().describe("What decided the place: named = the request names it, linked = this conversation's linked item, files = the files this conversation worked on, folder = a folder binding, alias = words learned from the user's corrections, inbox = no signal (No group)."),
  imported: z.literal(true).optional().describe("Set when the item comes from material such as a ledger, notes or an image."),
  case_words: z.string().min(1).max(TODO_GROUP_MAX).optional().describe("The words of the request you took as naming the case or scope, as the user wrote them (e.g. \"laisora のバグ\"); when the user moves the item elsewhere, these words are remembered for that place.") };
const TODO_SINGLE_ADD_FIELDS = [...Object.keys(itemFields), "position"] as const;
export const TODO_ADD_PLACE_FIELDS = ["group", "new_group", "basis", "case_words"] as const satisfies readonly (keyof typeof itemFields)[];
export const TODO_ADD_SHARED_FIELDS = [...TODO_ADD_PLACE_FIELDS, "imported"] as const satisfies readonly (keyof typeof itemFields)[];
const addNode: z.ZodType = z.strictObject({ title, ...itemFields,
  get children() { return z.array(addNode).min(1).optional().describe("Sub-items of this item, in order."); } });
const tidyNode: z.ZodType = z.strictObject({ title, get children() { return z.array(tidyNode).min(1).optional(); } });
const tidyStep = z.strictObject({
  kind: z.enum(TODO_TIDY_KINDS).describe(`${TODO_TIDY_KINDS.map(kind => `${kind} = ${TODO_TIDY_STEP_TEXT[kind].step}`).join("; ")}.`),
  id,
  parent: id.nullable().optional().describe("move: new parent item id; null = top level."),
  group: group.optional().describe("move to the top level: the existing group to put it in."),
  position,
  into: id.optional().describe("merge: the item that stays."),
  title: title.optional().describe("rename: the new title."),
  items: z.array(tidyNode).min(1).optional().describe("add: the sub-items, each with optional children."),
  requested: TODO_REQUESTED,
});

const TODO_INPUTS = {
  list: { id: id.optional().describe("Read one item with its memos and subtree."),
    group: z.string().min(1).max(TODO_GROUP_MAX).optional().describe("Show this group's tree instead of the context group's."),
    all: z.literal(true).optional().describe("Show the tree of every group."),
    done: z.literal(true).optional().describe("Include done items in the tree."),
    changes: z.literal(true).optional().describe(`Instead of the tree, return your recent changes (newest first, at most ${TODO_LIST_CHANGES_MAX} entries from your last ${TODO_CLAUDE_CHANGES_MAX} changes; with id, only those to that item), each with the revision and change ids that revert takes, the item and its path, what changed (before and after), the reason it was placed, and whether it can still be taken back or what blocks it (your own take-backs show blocked: take-back).`) },
  add: { title: title.optional().describe("Title of the single item to add; omit when items is given."), parent: id.optional().describe("Nest under this item; omitted = top level."), ...itemFields, position,
    items: z.array(addNode).min(1).optional()
      .describe(`Several items to add in this one call, in order, each with optional nested children; instead of title and the single-item fields; ${TODO_ADD_SHARED_FIELDS.join(", ")} given beside items apply to each top-level item that does not set them, except that an item with its own group takes none of ${TODO_ADD_PLACE_FIELDS.join(", ")} from beside items. At most ${TODO_ADD_MANY_MAX} items in total.`) },
  update: { id, title: title.optional(), due: due.nullable().optional().describe("Due date, YYYY-MM-DD; null clears it."),
    start: start.nullable().optional().describe("Start date, YYYY-MM-DD; null clears it."), priority: priority.nullable().optional().describe("Priority; null clears it."),
    due_reason: reason("due date").optional(), priority_reason: reason("priority").optional(),
    group: group.nullable().optional().describe("Group name of a top-level item; null clears it."), new_group: newGroup.optional(), requested: TODO_REQUESTED,
    waiting: waiting.nullable().optional().describe("Whose reply or what the item waits for; null clears it."), repeat: repeat.nullable().optional().describe("Repeat mark as in add; null clears it."),
    estimate: estimate.nullable().optional().describe("Estimated work time in hours; null clears it."), tags: tags.nullable().optional().describe("Tags as free text; null clears it."),
    add_link: z.strictObject({ target: z.string().min(1).max(TODO_DOC_TARGET_MAX).describe("An http or https URL, or a file path (relative paths resolve against the first workspace folder)."),
      label: z.string().max(TODO_DOC_LABEL_MAX).optional().describe("The name shown instead of the target.") }).optional()
      .describe("Attach a link to the item's references. Images cannot be added through this tool."),
    remove_reference: id.optional().describe("Remove the reference (link or image) with this reference id from list."),
    label_reference: z.strictObject({ id: id.describe("Reference id from list."), label: z.string().max(TODO_DOC_LABEL_MAX).describe("The new name shown; empty clears it.") }).optional()
      .describe("Rename a reference (link or image).") },
  move: { id, parent: id.nullable().describe("New parent item id; null = top level."), position, requested: TODO_REQUESTED },
  set_state: { id, state: z.enum(TODO_STATES) },
  write_memo: { id, section: z.enum(WORK_MEMO_SECTIONS).optional().describe("The one section to rewrite; omit when sections is given."),
    text: memoText.optional().describe("Full new text of that section; replaces the current text."),
    sections: z.object(Object.fromEntries(WORK_MEMO_SECTIONS.map(section => [section, memoText.optional()]))).strict().optional()
      .describe("Several sections to rewrite in this one call, each with its full new text; instead of section and text.") },
  delete: { id },
  group: { action: z.enum(["create", "rename", "delete", "move"]), name: group.describe("The group to act on (create: the new name)."),
    to: z.string().min(1).max(TODO_GROUP_MAX).optional().describe("rename: the new name."),
    position: z.number().int().min(0).optional().describe("move: the group's new 0-based place in the group order.") },
  tidy: { steps: z.array(tidyStep).min(1).max(TODO_TIDY_STEPS_MAX).describe("The tidy-up, applied in this order.") },
  revert: { revisions: z.array(z.number().int().min(1)).min(1).max(TODO_CHANGES_REQUEST_MAX).optional().describe("Take back every change of yours written in these revisions (a write's revision from list changes or from the write's result); omit when changes is given."),
    changes: z.array(z.string().regex(/^[0-9]+\.[0-9]+$/)).min(1).max(TODO_CHANGES_REQUEST_MAX).optional().describe("Take back these changes (the ids of one entry of list changes); instead of revisions."),
    generation: z.string().regex(/^[0-9a-f]{1,64}$/).optional().describe("The generation given with those revisions or change ids (in the write's result or the list changes entry). Required once the ToDo has been replaced by a migration import: without it the take-back is then refused.") },
} satisfies Record<TodoToolKind, Record<string, z.ZodType>>;

const TODO_DESCRIPTIONS: Record<TodoToolKind, string> = {
  list: `Read the TODO list: every group first (display order, open and done counts, empty ones included, the folders bound to it), the conversation context (cwd, the folder of the files this conversation used, the group bound to it, and words learned from the user's corrections with the place they mean), then the open items of the context group as a tree with the numbers the user sees (${TODO_DEPTH_EXAMPLE}); when the conversation has no context group or that group has no open items, the open items of every group, shortened to about ${TODO_LIST_ITEMS_MAX} items with a note, and tidy signals (same titles among siblings, a parent with one child, crowded sibling lists, titles that repeat their group or an ancestor (repeatsPlace), open items waiting in No group: file them with tidy). Items marked by: ${TODO_LAISORA} are a guide LAISORA added for the user to tick off, not the user's notes: change, complete or delete them when the user asks, and do not tidy them on your own. ${TODO_PATH_READING} Use group, all or done for more; changes returns your recent changes for revert. Reading one item also returns its parent id, path, waiting-on, repeat mark, estimate and tags when set, the user's memo, your work memo (with a note when later work may have made it out of date) and the item's references, each with the id that update takes (links as URL or file path; images as a reference you cannot open). ${TODO_IMPORT_RULES} ${TODO_SCOPE}`,
  add: `Add an item, or several items with their sub-items through items, to the TODO list; the result gives each item's id and path. When adding more than one item, add them all in one call with items rather than one call per item. ${TODO_CASE_RULES} ${TODO_ITEM_RULES} ${TODO_SCOPE} ${TODO_ROOT_ONLY}`,
  update: `Change a TODO item: its title, due date, start date, priority, group, waiting-on, repeat mark, estimate or tags; or, instead of those fields, one change to its references: add a link (add_link), remove a link or image (remove_reference) or rename one (label_reference). Any item can be changed this way, the user's own included; the user sees each change and can take it back. The user's memo on the item is read-only to you. Set the state with set_state. ${TODO_TITLE_RULE} ${TODO_STABLE_RULE} ${TODO_ROOT_ONLY}`,
  move: `Move an item under another parent or to the top level of the TODO list; both parents' states are re-evaluated. Giving the same parent without position changes nothing. ${TODO_REPEAT_RULE} ${TODO_MOVE_TITLE_RULE} ${TODO_STABLE_RULE} ${TODO_ROOT_ONLY}`,
  set_state: `Set a TODO item's state (todo, doing, done). Set done when the work on the item is finished; finished items found while tidying can also be folded away with tidy foldDone. A child that starts makes not-started ancestors doing; when every child is done the parent becomes done, and it reopens when a child reopens unless it was set done directly. ${TODO_ROOT_ONLY}`,
  write_memo: `Rewrite one section of a TODO item's work memo, your own notes for the item (current = where the work stands, next = next steps, decisions = what was decided, open = unresolved points, files = files involved). The previous text goes to the section history. When rewriting more than one section, give them all in one call with sections rather than one call per section. The user's memo on the item is separate and read-only to you. ${TODO_ROOT_ONLY}`,
  delete: `Delete a TODO item together with all its sub-items, only when the user asks for it. They move to the user's recently deleted list, from which the user can restore them, and the user can take the deletion back from the conversation; when the user asks you to bring them back, use revert. ${TODO_ROOT_ONLY}`,
  group: `Create, rename, delete or reorder a group (a case). Create ${TODO_NEW_GROUP_WHEN}. A deleted group's items move to No group. The colour is the user's. Each change shows in the conversation and the user can take it back. ${TODO_ROOT_ONLY}`,
  tidy: `Tidy the TODO list now, as one change the user sees in the conversation as a before/after tree and can take back in one step: ${TODO_TIDY_USES}. Use it when list shows tidy signals, especially items waiting in No group. ${TODO_STABLE_RULE} Running the same steps again changes nothing; a move to the parent an item already has, with no position, changes nothing. Sub-items with the same title as one in the item that stays are merged into it. Done items are never merged away; a merged item goes to recently deleted. ${TODO_TITLE_RULE} ${TODO_TIDY_ADD_FOLD} ${TODO_ROOT_ONLY}`,
  revert: `Take back your own earlier ToDo changes, as the user taking them back would: a whole write by revisions, or one entry of list changes by its change ids. ${TODO_ASKED_REVERT} Taking back a deletion of yours, a tidy merge included, brings the item back from recently deleted with its sub-items, memos, references and conversations. ${TODO_REVERT_REACH} A change a later change has replaced, one already taken back, and a take-back itself are refused with the reason. The take-back is itself your change: it shows on the conversation's ToDo card and in the user's history, and the user can take it back. Pass the generation that came with the revisions or change ids; once the ToDo has been replaced by a migration import, a take-back without it is refused. ${TODO_ROOT_ONLY}`,
};

const REVERT_ERRORS: Record<TodoRevertBlock, string> = {
  "not-target": `That is not a change of yours, so it is not taken back. ${TODO_REVERT_REACH}`,
  unrevertible: "That change can no longer be taken back: the earlier version is no longer kept.",
  reverted: "That change was already taken back.",
  gone: "That change can no longer be taken back: the change, its item or its former place is no longer kept; read list with changes for the current ones.",
  superseded: "A later change to the same thing is in the way (the user's edit, or a change that replaced it), so nothing was taken back; tell the user.",
  "in-use": "The group that change created holds items now, so it is not removed.",
};

const TODO_TAKE_BACK_BLOCK = "take-back";
const TODO_TAKE_BACK_REFUSED = "That is one of your take-backs, and a take-back is not taken back again here: redoing what you took back stays with the user, who takes back your take-back. After the user has done that, you may take back the original change again when the user asks.";

const OPERATION_ERRORS: Record<TodoOperationError, string> = {
  "not-found": "No TODO item has that id; call list to get current ids.",
  deleted: "That TODO item is already deleted.",
  "invalid-parent": "The parent id does not name a live TODO item.",
  cycle: "An item cannot be moved under itself or its own descendant.",
  "empty-title": "The title is empty.",
  "title-too-long": `The title is longer than ${TODO_TITLE_MAX} characters; put details in the work memo.`,
  "author-not-allowed": "Only the user writes that; leave it to the user.",
  "doc-not-found": "That item has no reference with that id; read the item with list (id) for its current reference ids.",
  "group-exists": "A group with that name already exists.",
  "invalid-name": "The name is empty or too long.",
  "too-many": `At most ${TODO_ADD_MANY_MAX} items can be added in one call, and a tidy-up has at most ${TODO_TIDY_STEPS_MAX} steps; split them over several calls.`,
  "too-deep": `Items are at most ${TODO_CLAUDE_DEPTH_MAX} levels deep (${TODO_DEPTH_EXAMPLE}); put this detail in the work memo of its parent instead.`,
  "duplicate-title": "An item with the same title is already there; update or reuse it instead of adding another.",
  "title-state": `The title carries ${TODO_STATE_MARKERS}; set the state with set_state instead.`,
  "unknown-group": `No group has that name. Use an existing group, or pass new_group ${TODO_NEW_GROUP_WHEN}.`,
  "near-group": `The name is close to an existing group; use that group. ${TODO_NEAR_GROUP_RULE}`,
  "merge-done": "A done item is never merged away; done items stay and fold in the list.",
  "not-single-child": "flatten applies only to an item with exactly one sub-item.",
  "unstable": `${TODO_STABLE_RULE} Leave it where it is.`,
  ...REVERT_ERRORS,
};

const STORE_ERRORS: Record<TodoStoreError["code"], string> = {
  conflict: "The TODO list changed during the write; retry.",
  uncertain: "The TODO list changed many times while this write was in flight, so it is not known whether it applied; list the TODO list before retrying.",
  corrupt: "The TODO list file could not be read, so it was left unchanged. Tell the user.",
  io: "The TODO list could not be read or written. Tell the user.",
};

type Reply = { isError?: true; content: Array<{ type: "text"; text: string }> };
const reply = (text: string, isError = false): Reply => ({ ...(isError ? { isError: true as const } : {}), content: [{ type: "text", text }] });

interface ListView {
  readonly live: readonly TodoItem[];
  readonly numbers: ReadonlyMap<string, string>;
  readonly path: (itemId: string) => string;
}

function listView(document: TodoDocument): ListView {
  const live = document.items.filter(item => item.deletedAt === undefined);
  const numbers = todoItemNumbers(live, todoGroupsOf(document).map(entry => entry.name));
  return { live, numbers, path: itemId => todoPlaceText(todoPlaceOf(live, itemId, entry => numbers.get(entry) ?? ""), todoGroupLabel()) };
}

function shownChildren(view: ListView, parentId: string | null, hidden: ReadonlySet<string>): TodoItem[] {
  return liveChildren(view.live, parentId).filter(child => !hidden.has(child.id));
}

function itemView(view: ListView, item: TodoItem, detail: boolean, hidden: ReadonlySet<string> = new Set()): Record<string, unknown> {
  const children = shownChildren(view, item.id, hidden).map(child => itemView(view, child, false, hidden));
  return {
    id: item.id, number: view.numbers.get(item.id) ?? "", title: item.title, state: item.state, ...(item.by === TODO_LAISORA ? { by: TODO_LAISORA } : {}),
    ...(item.due ? { due: item.due } : {}), ...(item.start ? { start: item.start } : {}), ...(item.priority ? { priority: item.priority } : {}), ...(item.group ? { group: item.group } : {}),
    ...(detail ? {
      path: view.path(item.id),
      ...Object.fromEntries((["waiting", "repeat", "estimate", "tags"] as const).flatMap(field => item[field] ? [[field, item[field]]] : [])),
      ...(item.parentId !== null ? { parentId: item.parentId } : {}),
      userMemo: item.userMemo,
      workMemo: Object.fromEntries(WORK_MEMO_SECTIONS.flatMap(section => {
        const memo = item.workMemo[section];
        return memo ? [[section, { text: memo.text, writtenAt: new Date(memo.at).toISOString() }]] : [];
      })),
      ...(memoStaleSince(item) !== undefined ? { workMemoNote: TODO_MEMO_STALE_NOTE } : {}),
      ...(item.docs?.length ? { references: item.docs.map(doc => ({ id: doc.id,
        ...(doc.kind === "url" ? { url: doc.target } : doc.kind === "file" ? { path: doc.target } : { image: doc.target }),
        ...(doc.label ? { label: doc.label } : {}),
      })) } : {}),
    } : {}),
    ...(children.length ? { children } : {}),
  };
}

function groupViews(document: TodoDocument, view: ListView): Array<Record<string, unknown>> {
  const finished = todoFinishedIds(view.live);
  const tally = (key: string | null) => {
    const members = view.live.filter(item => (todoItemPath(view.live, item.id)[0]?.group ?? null) === key);
    return { open: members.filter(item => !finished.has(item.id)).length, done: members.filter(item => finished.has(item.id)).length };
  };
  const named = todoGroupsOf(document).map(entry => ({ name: entry.name, ...tally(entry.name), ...(entry.folders?.length ? { folders: entry.folders.map(folder => folder.path) } : {}) }));
  const loose = tally(null);
  return loose.open + loose.done > 0 ? [...named, { name: null, label: todoGroupLabel(), ...loose }] : named;
}

function contextView(document: TodoDocument, context: TodoConversationContext | undefined): Record<string, string> | undefined {
  if (!context) return undefined;
  const groups = todoGroupsOf(document);
  const files = todoConversationFolder(groups, context.files);
  const group = context.files.length ? files.group : todoFolderGroup(groups, context.cwd)?.group;
  return { cwd: context.cwd, ...(files.folder ? { filesFolder: files.folder } : {}), ...(group ? { group, groupFrom: context.files.length ? "files" : "folder" } : {}) };
}

function aliasViews(document: TodoDocument, view: ListView): Array<Record<string, string>> {
  return todoGroupsOf(document).flatMap(entry => (entry.aliases ?? []).map(alias => ({ words: alias.words, group: entry.name, ...(alias.basis ? { correctedBasis: alias.basis } : {}),
    ...(alias.parentId && view.live.some(item => item.id === alias.parentId) ? { parent: view.path(alias.parentId), parentId: alias.parentId } : {}) })));
}

function treeView(view: ListView, input: Record<string, unknown>, context: Record<string, string> | undefined, noGroupNames: readonly string[]): Record<string, unknown> {
  const finished = todoFinishedIds(view.live);
  const hidden: ReadonlySet<string> = input.done === true ? new Set() : finished;
  const roots = shownChildren(view, null, hidden).sort((a, b) => Number(view.numbers.get(a.id)) - Number(view.numbers.get(b.id)));
  const asked = typeof input.group === "string" ? (noGroupNames.includes(input.group) ? null : input.group) : undefined;
  const contextGroup = context?.group;
  const chosen: string | null | undefined = input.all === true ? undefined : asked !== undefined ? asked
    : contextGroup !== undefined && roots.some(item => (item.group ?? null) === contextGroup) ? contextGroup : undefined;
  const fallback = input.all !== true && asked === undefined && chosen === undefined;
  const picked = roots.filter(item => chosen === undefined || (item.group ?? null) === chosen);
  const size = (item: TodoItem): number => 1 + shownChildren(view, item.id, hidden).reduce((count, child) => count + size(child), 0);
  const shownRoots: TodoItem[] = [];
  let total = 0;
  for (const item of picked) {
    const next = size(item);
    if (fallback && shownRoots.length > 0 && total + next > TODO_LIST_ITEMS_MAX) break;
    shownRoots.push(item);
    total += next;
  }
  const omitted = picked.length - shownRoots.length;
  const waiting = liveChildren(view.live, null).filter(item => item.group === undefined && !finished.has(item.id) && item.by !== TODO_LAISORA).length;
  const signals = todoTidySignals(view.live.filter(item => !finished.has(item.id)), shownRoots.filter(item => !finished.has(item.id)), chosen === undefined ? "" : `group:${chosen ?? ""}`);
  const notes = [
    ...(fallback ? [contextGroup !== undefined ? `The context group "${contextGroup}" has no open items, so the open items of every group are shown.` : "This conversation gives no context group, so the open items of every group are shown."] : []),
    ...(omitted > 0 ? [`${omitted} top-level items were left out to keep this short; read one group with group.`] : []),
  ];
  return {
    shown: chosen === undefined ? "all groups" : todoGroupLabel(chosen), ...(input.done === true ? {} : { doneHidden: true }),
    items: shownRoots.map(item => itemView(view, item, false, hidden)),
    ...(notes.length ? { note: notes.join(" ") } : {}),
    ...(Object.values(signals).some(entries => entries.length) || waiting ? { signals: { ...signals, ...(waiting ? { noGroup: waiting } : {}) } } : {}),
  };
}

function changeUnitsView(document: TodoDocument, view: ListView, itemId: string | undefined): Record<string, unknown> {
  const units = todoClaudeChangeUnits(document).filter(unit => itemId === undefined || unit.changes[0].itemId === itemId);
  const shown = units.slice(0, TODO_LIST_CHANGES_MAX);
  const text = (value: string | null) => todoClipped(value, TODO_LIST_CHANGE_TEXT_MAX);
  return {
    changes: shown.map(unit => {
      const first = unit.changes[0];
      const raw = unit.changes.flatMap(entry => document.changes.find(change => change.id === entry.id) ?? []);
      const takesBack = raw.flatMap(change => change.revertOf ?? []);
      const claudeBlock = (block: string, takeBack: boolean) => block === "ok" && takeBack ? TODO_TAKE_BACK_BLOCK : block;
      const revert = claudeBlock(unit.revert, raw.some(todoClaudeNeverReverts));
      const write = unit.write === undefined ? undefined
        : claudeBlock(unit.write, document.changes.some(change => parseTodoChangeId(change.id).revision === unit.revision && isClaudeOwnChange(change) && todoClaudeNeverReverts(change)));
      const basis = unit.changes.find(entry => entry.basis !== undefined)?.basis;
      return {
        revision: unit.revision, ...changeGeneration(document, first.id), ids: unit.changes.map(entry => entry.id), at: new Date(first.at).toISOString(),
        ...(first.itemId === "" ? {} : view.live.some(entry => entry.id === first.itemId) ? { item: first.itemId, path: view.path(first.itemId) } : { item: first.itemId, title: first.itemTitle, deleted: true }),
        fields: unit.changes.map(entry => ({ field: entry.field, before: text(entry.before), after: text(entry.after) })),
        ...(basis ? { basis } : {}), ...(takesBack.length ? { takesBack } : {}),
        ...(revert === "ok" ? { revertible: true } : { blocked: revert }),
        ...(write !== undefined ? { wholeWrite: write === "ok" ? "revertible" : write } : {}),
      };
    }),
    ...(units.length > shown.length ? { omitted: units.length - shown.length, note: `Older units were left out; read one item's units with id. Only your last ${TODO_CLAUDE_CHANGES_MAX} changes are listed, with or without id.` } : {}),
  };
}

type AddInput = { readonly title?: string; readonly group?: string; readonly children?: readonly AddInput[] };

function itemFieldValuesOf(input: Record<string, unknown>) {
  const value = input as Record<string, never>;
  return { title: value.title, group: value.group, due: value.due, start: value.start, priority: value.priority,
    waiting: value.waiting, repeat: value.repeat, estimate: value.estimate, tags: value.tags,
    ...(value.new_group === true ? { newGroup: true as const } : {}),
    ...(value.due_reason !== undefined ? { dueReason: value.due_reason } : {}), ...(value.priority_reason !== undefined ? { priorityReason: value.priority_reason } : {}) };
}

function addNodeOf(input: Record<string, unknown>, sessionId: string | undefined, placedFrom: string | undefined): TodoAddNode {
  const value = input as Record<string, never>;
  return { ...itemFieldValuesOf(input),
    ...(placedFrom ? { placedFrom } : {}), ...(value.case_words !== undefined ? { caseWords: value.case_words } : {}), ...(value.basis !== undefined ? { basis: value.basis } : {}), ...(value.imported === true ? { imported: true } : {}),
    ...(sessionId ? { sourceSession: sessionId } : {}),
    ...(Array.isArray(input.children) ? { children: (input.children as Record<string, unknown>[]).map(child => addNodeOf(child, sessionId, placedFrom)) } : {}) };
}

export function addInputWithSharedFields(input: Record<string, unknown>): Record<string, unknown> {
  const shared = TODO_ADD_SHARED_FIELDS.filter(field => input[field] !== undefined);
  if (!Array.isArray(input.items) || shared.length === 0) return input;
  const rest = Object.fromEntries(Object.entries(input).filter(([field]) => !(shared as readonly string[]).includes(field)));
  return { ...rest, items: (input.items as Record<string, unknown>[]).map(item => ({ ...item, ...Object.fromEntries(shared
    .filter(field => item[field] === undefined && !(item.group !== undefined && (TODO_ADD_PLACE_FIELDS as readonly string[]).includes(field)))
    .map(field => [field, input[field]])) })) };
}

export function addInputWithoutRepeatedTitle(input: Record<string, unknown>): Record<string, unknown> {
  const first = Array.isArray(input.items) ? (input.items[0] as { readonly title?: unknown } | undefined) : undefined;
  if (typeof input.title !== "string" || typeof first?.title !== "string" || first.title.trim() !== input.title.trim()) return input;
  return Object.fromEntries(Object.entries(input).filter(([field]) => field !== "title"));
}

const memoPlain = (value: unknown): unknown => value !== null && typeof value === "object" && typeof (value as { text?: unknown }).text === "string" ? (value as { text: string }).text : value;

export function memoInputWithPlainText(input: Record<string, unknown>): Record<string, unknown> {
  const sections = input.sections as Record<string, unknown> | undefined;
  return { ...input, ...(input.text !== undefined ? { text: memoPlain(input.text) } : {}),
    ...(sections !== undefined && sections !== null && typeof sections === "object" ? { sections: Object.fromEntries(Object.entries(sections).map(([section, text]) => [section, memoPlain(text)])) } : {}) };
}

function addInputError(input: Record<string, unknown>): string | undefined {
  const items = input.items as readonly AddInput[] | undefined;
  if (items === undefined) return input.title === undefined ? "Give title for one item, or items for several." : undefined;
  const mixed = ["title", ...TODO_SINGLE_ADD_FIELDS].filter(field => input[field] !== undefined);
  return mixed.length ? `Give either title with its fields, or items with the fields inside each item, not both (${mixed.join(", ")}).` : undefined;
}

function memoInputError(input: Record<string, unknown>): string | undefined {
  const sections = input.sections as Record<string, unknown> | undefined;
  if (sections === undefined) return input.section === undefined || input.text === undefined ? "Give section and text for one section, or sections for several." : undefined;
  if (input.section !== undefined || input.text !== undefined) return "Give either section and text, or sections, not both.";
  return Object.values(sections).some(text => text !== undefined) ? undefined : "sections names no section.";
}

const GROUP_FIELDS: Record<string, readonly string[]> = { create: [], rename: ["to"], delete: [], move: ["position"] };

function groupInputError(input: Record<string, unknown>): string | undefined {
  if (!Object.hasOwn(GROUP_FIELDS, input.action as string)) return `Unknown action ${String(input.action)}.`;
  const needed = GROUP_FIELDS[input.action as string];
  const extra = ["to", "position"].filter(field => input[field] !== undefined && !needed.includes(field));
  const missing = needed.filter(field => input[field] === undefined);
  return missing.length ? `${String(input.action)} needs ${missing.join(", ")}.` : extra.length ? `${String(input.action)} takes no ${extra.join(", ")}.` : undefined;
}

function tidyInputError(input: Record<string, unknown>): string | undefined {
  const steps = input.steps as ReadonlyArray<Record<string, unknown>>;
  for (const [index, entry] of steps.entries()) {
    const fields = entry.kind === "move" ? ["parent", "group", "position", "requested"] : entry.kind === "merge" ? ["into", "requested"] : entry.kind === "flatten" ? ["requested"] : entry.kind === "rename" ? ["title", "requested"] : entry.kind === "add" ? ["items"] : [];
    const extra = ["parent", "group", "position", "into", "title", "items", "requested"].filter(field => entry[field] !== undefined && !fields.includes(field));
    if (extra.length) return `Step ${index + 1} (${String(entry.kind)}) takes no ${extra.join(", ")}.`;
    if (entry.kind === "move" && entry.parent === undefined) return `Step ${index + 1} (move) needs parent (null = top level).`;
    if (entry.kind === "merge" && entry.into === undefined) return `Step ${index + 1} (merge) needs into.`;
    if (entry.kind === "rename" && entry.title === undefined) return `Step ${index + 1} (rename) needs title.`;
    if (entry.kind === "add" && entry.items === undefined) return `Step ${index + 1} (add) needs items.`;
    if (entry.kind === "move" && entry.group !== undefined && entry.parent !== null) return `Step ${index + 1} (move) takes group only when parent is null.`;
  }
  return undefined;
}

function tidyStepOf(input: Record<string, unknown>): TodoTidyStep {
  const value = input as Record<string, never>;
  switch (value.kind as TodoTidyStep["kind"]) {
    case "move": return { kind: "move", id: value.id, parentId: value.parent ?? null, ...(value.group !== undefined ? { group: value.group } : {}), ...(value.position !== undefined ? { position: value.position } : {}), ...(value.requested === true ? { requested: true } : {}) };
    case "merge": return { kind: "merge", id: value.id, into: value.into, ...(value.requested === true ? { requested: true } : {}) };
    case "flatten": return { kind: "flatten", id: value.id, ...(value.requested === true ? { requested: true } : {}) };
    case "foldDone": return { kind: "foldDone", id: value.id };
    case "rename": return { kind: "rename", id: value.id, title: value.title, ...(value.requested === true ? { requested: true } : {}) };
    case "add": return { kind: "add", id: value.id, items: value.items };
  }
}

const groupBelowTop = (nodes: readonly AddInput[], nested: boolean): boolean =>
  nodes.some(node => (nested && typeof node.group === "string" && node.group.trim() !== "") || groupBelowTop(node.children ?? [], true));

function operationOf(kind: Exclude<TodoToolKind, "list">, input: Record<string, unknown>, sessionId: string | undefined, placedFrom: string | undefined, defaultGroup: string | undefined, defaultBasis: TodoPlacementBasis | undefined): TodoOperation {
  const value = input as Record<string, never>;
  const grouped = (node: Record<string, unknown>) => input.parent === undefined && node.group === undefined && defaultGroup !== undefined
    ? { ...node, group: defaultGroup, basis: node.basis ?? defaultBasis } : node;
  switch (kind) {
    case "add": return Array.isArray(input.items)
      ? { kind: "addMany", parentId: value.parent ?? null, items: (input.items as Record<string, unknown>[]).map(node => addNodeOf(grouped(node), sessionId, placedFrom)) }
      : { kind: "add", parentId: value.parent ?? null, position: value.position, ...addNodeOf(grouped({ ...input, children: undefined }), sessionId, placedFrom) };
    case "update": {
      const link = linkOf(input);
      const labelled = input.label_reference as { readonly id: string; readonly label: string } | undefined;
      if (link !== undefined && typeof link !== "string") return { kind: "addDoc", id: value.id, doc: link };
      if (typeof input.remove_reference === "string") return { kind: "removeDoc", id: value.id, docId: input.remove_reference };
      if (labelled) return { kind: "docLabel", id: value.id, docId: labelled.id, label: labelled.label };
      return { kind: "update", id: value.id, ...itemFieldValuesOf(input),
        ...(value.requested === true ? { basis: "requested" } : {}) };
    }
    case "move": return { kind: "move", id: value.id, parentId: value.parent ?? null, position: value.position, ...(value.requested === true ? { basis: "requested" } : {}) };
    case "set_state": return { kind: "setState", id: value.id, state: value.state };
    case "write_memo": return input.sections !== undefined
      ? { kind: "writeWorkMemos", id: value.id, sections: input.sections as Partial<Record<WorkMemoSection, string>> }
      : { kind: "writeWorkMemo", id: value.id, section: value.section, text: value.text };
    case "delete": return { kind: "delete", id: value.id };
    case "group": switch (value.action as string) {
      case "create": return { kind: "groupCreate", name: value.name };
      case "rename": return { kind: "groupRename", name: value.name, to: value.to };
      case "move": return { kind: "groupMove", name: value.name, position: value.position };
      default: return { kind: "groupDelete", name: value.name };
    }
    case "tidy": return { kind: "tidy", steps: (input.steps as Record<string, unknown>[]).map(tidyStepOf) };
    case "revert": {
      const generation = typeof input.generation === "string" ? { generation: input.generation } : {};
      return Array.isArray(input.revisions) ? { kind: "revert", mode: "claude", revisions: input.revisions as number[], ...generation } : { kind: "revert", mode: "claude", changeIds: input.changes as string[], ...generation };
    }
  }
}

function failureReply(failure: TodoOperationFailure, document: TodoDocument | undefined): Reply {
  return reply(todoFailureResultText(failure.error, failureText(failure, document), failure.error === "unstable" ? failure.detail?.word : undefined), true);
}

const existingGroupsText = (names: readonly string[]): string => `Existing groups: ${names.join(", ") || "none"}`;

function failureText(failure: TodoOperationFailure, document: TodoDocument | undefined): string {
  const base = failure.detail?.takeBack ? TODO_TAKE_BACK_REFUSED : OPERATION_ERRORS[failure.error] ?? STORE_ERRORS.io;
  const detail = failure.detail;
  const view = document ? listView(document) : undefined;
  const parts = [
    ...(detail?.step !== undefined ? [`Step ${detail.step + 1}:`] : []),
    ...(detail?.title !== undefined ? [`"${detail.title}":`] : []),
    base,
    ...(failure.error === "unknown-group" && document ? [`${existingGroupsText(todoGroupsOf(document).map(entry => entry.name))}.`] : []),
    ...(detail?.near?.length ? [`Close existing group: ${detail.near.join(", ")}.`] : []),
    ...(detail?.itemId !== undefined && view ? [`Existing item: ${view.path(detail.itemId)} (id ${detail.itemId}).`] : []),
  ];
  return parts.join(" ");
}

function addedReference(own: readonly TodoChange[]): { reference?: string } {
  const after = own.find(change => change.field === "docs" && change.before === null)?.after as { readonly id?: unknown } | undefined;
  return typeof after?.id === "string" ? { reference: after.id } : {};
}

function operationReply(kind: TodoToolKind, result: TodoOperationResult, input: Record<string, unknown>, document: TodoDocument | undefined): Reply {
  if (!result.ok) return failureReply(result, document);
  const view = listView(result.document);
  const item = view.live.find(entry => entry.id === result.itemId);
  const own = result.changed ? result.document.changes.filter(change => parseTodoChangeId(change.id).revision === result.document.revision && isClaudeOwnChange(change)) : [];
  const many = kind === "add" && Array.isArray(input.items);
  const groupIgnored = many ? groupBelowTop(input.items as readonly AddInput[], input.parent !== undefined)
    : (kind === "add" || kind === "update") && typeof input.group === "string" && input.group.trim() !== "" && item !== undefined && item.parentId !== null;
  const parentId = typeof input.parent === "string" ? input.parent : null;
  const added = own.flatMap(change => change.field === "item" ? view.live.filter(entry => entry.id === change.itemId && entry.parentId === parentId) : []);
  const twinWarning = (entry: TodoItem) => {
    const twin = todoDoneTwin(view.live, entry.id);
    return twin ? { warning: `A done item has the same title: ${view.path(twin.id)} (id ${twin.id}).` } : {};
  };
  const placed = (entry: TodoItem) => ({ path: view.path(entry.id), ...itemView(view, entry, false), ...twinWarning(entry) });
  const repeats = TODO_REPEAT_CHECKED.includes(kind) ? [...new Set(own.map(change => change.itemId))].flatMap(itemId => {
    const entry = view.live.find(candidate => candidate.id === itemId);
    const word = entry ? todoTitleRepeat(view.live, todoTitlePlaceOf(entry)) : undefined;
    return entry && word !== undefined ? [{ id: entry.id, path: view.path(entry.id), word }] : [];
  }) : [];
  const repeatPart = repeats.length ? { repeats, repeatNotice: TODO_REPEAT_FIX } : {};
  const body = kind === "tidy" && !result.changed ? { changed: 0, notice: "Nothing changed: every step was already in place." }
    : kind === "tidy" ? { tidy: result.itemId, steps: (input.steps as unknown[]).length, changed: own.length,
      notice: "Applied as one change. The user sees it on the conversation's ToDo card and can take it all back; tell them in one line what changed.", ...repeatPart }
    : many ? { items: added.map(placed), ...repeatPart }
    : kind === "add" && item ? { id: item.id, ...placed(item), ...repeatPart }
    : kind === "group" ? { ok: true, groups: todoGroupsOf(result.document).map(entry => entry.name) }
    : kind === "revert" ? { ok: true, takenBack: new Set(own.flatMap(change => change.revertOf ?? [])).size, ...(result.skipped ? { skipped: result.skipped } : {}),
      items: [...new Set(own.map(change => change.itemId).filter(Boolean))].map(itemId => view.live.some(entry => entry.id === itemId) ? { id: itemId, path: view.path(itemId) } : { id: itemId, deleted: true }),
      notice: "Taken back as one change of yours. The user sees it on the conversation's ToDo card and can take it back; tell them in one line what came back." }
    : kind === "delete" ? { ok: true, id: result.itemId, deleted: result.document.changes.filter(change => parseTodoChangeId(change.id).revision === result.document.revision && change.field === "deletedAt").length }
    : { ok: true, id: result.itemId, ...(item ? { path: view.path(item.id), ...((kind === "update" || kind === "move") ? twinWarning(item) : {}) } : {}), ...repeatPart, ...addedReference(own) };
  return reply(todoWriteResultText(result.changed ? result.document : null, groupIgnored ? { ...body, notice: TODO_CHILD_GROUP_NOTE } : body));
}

const TODO_REFERENCE_CHANGES = ["add_link", "remove_reference", "label_reference"] as const;

function linkOf(input: Record<string, unknown>): ReturnType<typeof todoLinkDoc> | undefined {
  const link = input.add_link as { readonly target: string; readonly label?: string } | undefined;
  return link ? todoLinkDoc(link.target, link.label, process.platform === "win32") : undefined;
}
const TODO_LINK_PROBLEMS: Record<TodoLinkProblem, string> = {
  "invalid-doc": "add_link takes an http or https URL, or a file path.",
  "link-too-long": `The link is longer than ${TODO_DOC_TARGET_MAX} characters.`,
};

function updateInputError(input: Record<string, unknown>): string | undefined {
  const references = TODO_REFERENCE_CHANGES.filter(field => input[field] !== undefined);
  const fields = Object.keys(input).filter(field => field !== "id" && input[field] !== undefined && !(TODO_REFERENCE_CHANGES as readonly string[]).includes(field));
  if (references.length > 1 || (references.length === 1 && fields.length > 0)) return `Give either the item's fields or one reference change (${TODO_REFERENCE_CHANGES.join(", ")}) in one call, not both (${[...references, ...fields].join(", ")}).`;
  const link = linkOf(input);
  return typeof link === "string" ? TODO_LINK_PROBLEMS[link] : undefined;
}

function revertInputError(input: Record<string, unknown>): string | undefined {
  return (input.revisions === undefined) === (input.changes === undefined) ? "Give either revisions or changes." : undefined;
}

function listInputError(input: Record<string, unknown>): string | undefined {
  const extra = ["group", "all", "done"].filter(field => input[field] !== undefined);
  return input.changes === true && extra.length ? `changes takes only id, not ${extra.join(", ")}.` : undefined;
}

function inputError(kind: TodoToolKind, input: Record<string, unknown>): string | undefined {
  switch (kind) {
    case "list": return listInputError(input);
    case "revert": return revertInputError(input);
    case "add": return addInputError(input);
    case "update": return updateInputError(input);
    case "write_memo": return memoInputError(input);
    case "group": return groupInputError(input);
    case "tidy": return tidyInputError(input);
    default: return undefined;
  }
}

export interface TodoMigrationTools {
  export(input: { categories?: readonly string[]; output: string }): Promise<{ text: string; isError: boolean }>;
  import(path: string): Promise<{ text: string; isError: boolean }>;
  rebind(input: { dirName: string; newCwd: string; oldCwd?: string }, runningCwd?: string): Promise<{ text: string; isError: boolean }>;
}

const MIGRATION_EXPORT_DESCRIPTION = "Write the user's LAISORA migration ZIP, the same export as the Migration tab of LAISORA's settings: the latest ToDo with its images, the LAISORA settings the user set, the Claude environment (" + CLAUDE_ENV_ENTRIES.join(", ") + " and the user's MCP servers of ~/.claude.json, never login credentials), the conversation records of every work folder and Claude's memory of every work folder. Use it only when the user asks to export or move to another PC; the user confirms the destination and categories in a VS Code dialog first. The result lists what went in, the size of the conversation records and memory and a warning naming (never showing) the MCP servers and settings entries that look like keys and went in; tell the user. The ZIP holds LAISORA-MIGRATION.md, which explains the import and what to finish by hand on the new PC.";
const MIGRATION_IMPORT_DESCRIPTION = "Import a LAISORA migration ZIP the user names (the Migration tab's import starts a conversation that uses this tool): the user confirms in a VS Code dialog listing the categories and counts before anything is placed. Use it only when the user asks to import that ZIP. The result starts with error, the work folders not found on this PC (unresolved; their records and memory stay under the old folder name), the path of the archive's LAISORA-MIGRATION.md copied to this PC (guide) and the backup folder (backups), then counts per category (claudeFiles, mcpServers, laisoraSettings, todo, and workFolders as totals across the work folders); only what failed or was not placed is named (claudeFiles.backedUpNotPlaced, mcpServers.notAdded, laisoraSettings.failed, todo.notPlaced). Re-bind each with rebind_migrated_folder after asking the user where it is now.";
const MIGRATION_REBIND_DESCRIPTION = "Re-bind one work folder that import_migration reported as not found on this PC (its unresolved list) to the folder where the project is now: moves its conversation records and memory from ~/.claude/projects/<dirName> to the place Claude Code reads for newCwd (never overwriting files already there), adds the new work folder to each moved record, changes LAISORA ToDo group bindings from the old folder to newCwd, and checks that each moved conversation now belongs to newCwd. It refuses a folder that already belongs to an existing work folder and the folder of this conversation; if it fails midway the result says what was moved and calling it again with the same arguments finishes the move. The user confirms in a VS Code dialog first. Ask the user for newCwd; do not guess it.";

export function createTodoMcpServer(sdk: Pick<typeof Sdk, "createSdkMcpServer" | "tool">, store: TodoStore, gate: RootGate, log: (message: string) => void,
  sessionOf: () => string | undefined = () => undefined, contextOf: () => TodoConversationContext | undefined = () => undefined, migration?: TodoMigrationTools) {
  const run = async (body: () => Promise<Reply>): Promise<Reply> => {
    try { return await body(); }
    catch (error) {
      log(`[todo] tool call failed: ${describeTodoError(error)}`);
      const code = error instanceof TodoStoreError ? error.code : "io";
      return reply(todoFailureResultText(`store-${code}`, STORE_ERRORS[code]), true);
    }
  };
  const rootRefusal = (extra: unknown): Reply | undefined => gate.consume(extra) ? undefined : reply(todoFailureResultText("root-only", TODO_ROOT_ONLY), true);
  const placement = async (kind: TodoToolKind, input: Record<string, unknown>): Promise<{ folder?: string; group?: string; basis?: TodoPlacementBasis; reason?: string }> => {
    if (kind !== "add") return {};
    const document = await store.read();
    const context = contextOf();
    const found = context?.files.length ? todoConversationFolder(todoGroupsOf(document), context.files).folder : undefined;
    const folder = found !== undefined && context && todoBindableFolder(found, { cwd: context.cwd, roots: context.roots ?? [], ...(context.home ? { home: context.home } : {}) }) ? found : undefined;
    const nodes = Array.isArray(input.items) ? input.items as AddInput[] : [input as AddInput];
    if (input.parent !== undefined || nodes.every(node => node.group !== undefined)) return { ...(folder ? { folder } : {}) };
    const live = document.items.filter(item => item.deletedAt === undefined);
    const linked = linkedTodoItem(live, sessionOf());
    const linkedGroup = linked ? todoItemPath(live, linked.id)[0]?.group : undefined;
    const bound = contextView(document, context);
    const group = linkedGroup ?? bound?.group;
    const basis: TodoPlacementBasis = linkedGroup ? "linked" : bound?.groupFrom === "files" ? "files" : "folder";
    return { ...(folder ? { folder } : {}), ...(group ? { group, basis, reason: linkedGroup ? "the group of the item this conversation is linked to" : "the group bound to this conversation's folder" } : {}) };
  };
  const migrationTools = migration ? [
    sdk.tool(TODO_MIGRATION_TOOL_KINDS[0], MIGRATION_EXPORT_DESCRIPTION, {
      categories: z.array(z.enum(MIGRATION_CATEGORIES)).min(1).optional().describe("What to export; omitted = all. conversations = the conversation records and memory = Claude's memory, each of every work folder under ~/.claude/projects."),
      output: z.string().min(1).describe("Absolute path of the ZIP to write; must not exist yet."),
    }, async (input: { categories?: string[]; output: string }, extra: unknown) => {
      const refused = rootRefusal(extra);
      if (refused) return refused;
      const result = await migration.export(input);
      return reply(result.text, result.isError);
    }),
    sdk.tool(TODO_MIGRATION_TOOL_KINDS[1], MIGRATION_IMPORT_DESCRIPTION, { path: z.string().min(1).describe("Absolute path of the migration ZIP.") },
      async (input: { path: string }, extra: unknown) => {
        const refused = rootRefusal(extra);
        if (refused) return refused;
        const result = await migration.import(input.path);
        return reply(result.text, result.isError);
      }),
    sdk.tool(TODO_MIGRATION_TOOL_KINDS[2], MIGRATION_REBIND_DESCRIPTION, {
      dirName: z.string().min(1).describe("The dirName of an unresolved entry in the import_migration result."),
      newCwd: z.string().min(1).describe("Absolute path of the existing folder where the project is now on this PC."),
      oldCwd: z.string().min(1).optional().describe("The cwd of the same unresolved entry; lets the tool re-bind ToDo groups even when called again after a partial move."),
    }, async (input: { dirName: string; newCwd: string; oldCwd?: string }, extra: unknown) => {
      const refused = rootRefusal(extra);
      if (refused) return refused;
      const result = await migration.rebind(input, contextOf()?.cwd);
      return reply(result.text, result.isError);
    }),
  ] : [];
  return sdk.createSdkMcpServer({ name: TODO_SERVER_NAME, tools: [...migrationTools, ...TODO_TOOL_KINDS.map(kind => sdk.tool(kind, TODO_DESCRIPTIONS[kind],
    TODO_INPUTS[kind] as Record<string, z.ZodType>,
    async (given: Record<string, unknown>, extra: unknown) => run(async () => {
      const refused = kind !== "list" ? rootRefusal(extra) : undefined;
      if (refused) return refused;
      const input = kind === "add" ? addInputWithSharedFields(addInputWithoutRepeatedTitle(given)) : kind === "write_memo" ? memoInputWithPlainText(given) : given;
      const invalid = inputError(kind, input);
      if (invalid !== undefined) return reply(todoFailureResultText("input", invalid), true);
      if (kind !== "list") {
        const place = await placement(kind, input);
        const result = await store.apply(operationOf(kind, input, sessionOf(), place.folder, place.group, place.basis), "claude");
        const reply = operationReply(kind, result, input, result.ok ? undefined : await store.read().catch(() => undefined));
        return place.reason && result.ok ? { ...reply, content: [...reply.content, { type: "text" as const, text: `Items given no group were placed in "${place.group}", ${place.reason}.` }] } : reply;
      }
      const document = await store.read();
      const view = listView(document);
      if (input.changes === true) return reply(JSON.stringify(changeUnitsView(document, view, typeof input.id === "string" ? input.id : undefined)));
      if (typeof input.id !== "string") {
        const noGroupNames = [todoGroupLabel(), "No group"];
        const names = todoGroupsOf(document).map(entry => entry.name);
        if (typeof input.group === "string" && !names.includes(input.group) && !noGroupNames.includes(input.group)) {
          return reply(todoFailureResultText("unknown-group", `No group is named "${input.group}". ${existingGroupsText(names)}; ${todoGroupLabel()} holds items without a group.`), true);
        }
        const context = contextView(document, contextOf());
        const aliases = aliasViews(document, view);
        return reply(JSON.stringify({ groups: groupViews(document, view), ...(context || aliases.length ? { context: { ...context, ...(aliases.length ? { aliases } : {}) } } : {}), ...treeView(view, input, context, noGroupNames) }));
      }
      const item = view.live.find(entry => entry.id === input.id);
      return item ? reply(JSON.stringify(itemView(view, item, true))) : reply(todoFailureResultText("not-found", OPERATION_ERRORS["not-found"]), true);
    })))] });
}
