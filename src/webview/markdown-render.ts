import * as l10n from "@vscode/l10n";
import type { VsCodeWebviewApi } from "./dom";
import { renderAsk, renderGoal, type AskRenderContext } from "./ask-view";
import { renderSummary } from "./summary-view";
import { fileLinkDisplayKind, parseHostFileLinkTarget, parseMarkdown, type MdNode } from "../markdown-ast";
import { placeReplyFigure } from "./reply-figures";
import { assembleCodeBlock, captureCodeFocus, CODE_CONTROL_CLASSES, codeActionIcon, codeBlockKey, copyCodeBlockLabel, restoreCodeFocus, type CodeBlockDeps } from "./markdown-codeblock";
import { buttonElement, decorativeSvg, element, inlineCodeElement, roundStroke, setTitleAndAriaLabel, svgElement } from "./element";

let boundHost: VsCodeWebviewApi | undefined;

export function bindMarkdownHost(next: VsCodeWebviewApi): void {
  boundHost = next;
}

function host(): VsCodeWebviewApi {
  if (boundHost === undefined) throw new Error("markdown-render: bindMarkdownHost was not called");
  return boundHost;
}

const artifactIds = new WeakMap<HTMLElement, string[]>();

const codeDeps: CodeBlockDeps = {
  createCopyButton,
  wrapDefault: {
    get: () => host().getState()?.codeWrap !== false,
    set: (wrapped) => host().setState({ ...(host().getState() ?? { activeTabId: null }), codeWrap: wrapped }),
  },
};

const COPY_REVERT_MS = 2000;

export function createCopyButton(
  className: string,
  idleTitle: string,
  source: () => string | Promise<string>
): { button: HTMLButtonElement; status: HTMLElement } {
  return createCopyAction(className, idleTitle, async () => navigator.clipboard.writeText(await source()));
}

const COPY_FILE_PATH_TIMEOUT_MS = 10_000;
let copyFilePathSeq = 0;
const pendingCopyFilePath = new Map<number, (ok: boolean) => void>();

export function handleCopyFilePathResult(reqId: number, ok: boolean): void {
  pendingCopyFilePath.get(reqId)?.(ok);
}

function copyFilePathOnHost(tabId: string, target: string): Promise<void> {
  const reqId = ++copyFilePathSeq;
  return new Promise<void>((resolve, reject) => {
    const settle = (ok: boolean): void => {
      clearTimeout(timer);
      pendingCopyFilePath.delete(reqId);
      if (ok) resolve();
      else reject(new Error("copyFilePath refused"));
    };
    const timer = setTimeout(() => settle(false), COPY_FILE_PATH_TIMEOUT_MS);
    pendingCopyFilePath.set(reqId, settle);
    host().postMessage({ type: "copyFilePath", tabId, target, reqId });
  });
}

function createCopyAction(
  className: string,
  idleTitle: string,
  write: () => Promise<void>
): { button: HTMLButtonElement; status: HTMLElement } {
  const button = buttonElement(className);
  const status = document.createElement("span");
  status.className = "code-copy-status";
  status.setAttribute("role", "status");
  const show = (icon: Parameters<typeof codeActionIcon>[0], state: "copied" | "failed" | undefined, statusText: string, title: string): void => {
    button.replaceChildren(codeActionIcon(icon));
    if (state === undefined) delete button.dataset.copyState;
    else button.dataset.copyState = state;
    status.textContent = statusText;
    setTitleAndAriaLabel(button, title);
  };
  show("copy", undefined, "", idleTitle);
  let revertTimer: ReturnType<typeof setTimeout> | undefined;
  const revert = (): void => {
    revertTimer = undefined;
    show("copy", undefined, "", idleTitle);
  };
  let inFlight = false;
  button.addEventListener("click", async () => {
    if (inFlight) return;
    inFlight = true;
    if (revertTimer !== undefined) clearTimeout(revertTimer);
    button.setAttribute("aria-busy", "true");
    try {
      await write();
      show("check", "copied", l10n.t("Copied"), l10n.t("Copied"));
    } catch {
      show("error", "failed", l10n.t("Copy failed"), l10n.t("Copy failed") + ". " + l10n.t("Select the text and copy it manually, or try again."));
    } finally {
      button.removeAttribute("aria-busy");
      inFlight = false;
      revertTimer = setTimeout(revert, COPY_REVERT_MS);
    }
  });
  return { button, status };
}

function linkKindIcon(kind: "file" | "folder" | "app" | "web" | "mail"): SVGSVGElement {
  const paths = {
    file: "M3 1.75h6l4 4v8.5H3zM9 1.75v4h4",
    folder: "M1.75 4V2.75h4.5l1.5 1.5h6.5v9H1.75z",
    app: "M3 6V1.75h6l4 4v8.5H8M9 1.75v4h4M1.75 10h6m-2.5-2.5L7.75 10l-2.5 2.5",
    web: "M8 1.75a6.25 6.25 0 1 0 0 12.5 6.25 6.25 0 0 0 0-12.5ZM1.9 8h12.2M8 1.75c1.55 1.7 2.35 3.78 2.35 6.25S9.55 12.55 8 14.25M8 1.75C6.45 3.45 5.65 5.53 5.65 8s.8 4.55 2.35 6.25",
    mail: "M2 3.25h12v9.5H2zM2.5 4 8 8.25 13.5 4",
  } as const;
  const svg = svgElement("svg");
  svg.classList.add("link-kind-icon", `link-kind-icon-${kind}`);
  decorativeSvg(svg, "0 0 16 16");
  const path = svgElement("path");
  path.setAttribute("d", paths[kind]);
  path.setAttribute("stroke", "currentColor");
  roundStroke(path, "1.35");
  svg.appendChild(path);
  return svg;
}

export function externalLinkElement(href: string, kind: "web" | "mail"): HTMLAnchorElement {
  const a = document.createElement("a");
  a.href = href;
  a.rel = "noopener noreferrer";
  a.appendChild(linkKindIcon(kind));
  return a;
}

function externalLinkCopyText(url: URL): string {
  if (url.protocol !== "mailto:") return url.href;
  try {
    return decodeURIComponent(url.pathname);
  } catch {
    return url.pathname;
  }
}

function appendLinkCopyButton(target: HTMLElement, idleTitle: string, write: () => Promise<void>): void {
  const { button, status } = createCopyAction("link-copy-button", idleTitle, write);
  target.appendChild(button);
  target.appendChild(status);
}

let todoSplitRenderer: ((item: string, reason: string, tabId: string | undefined) => HTMLElement) | null = null;

export function setTodoSplitRenderer(render: ((item: string, reason: string, tabId: string | undefined) => HTMLElement) | null): void {
  todoSplitRenderer = render;
}

export function renderMarkdownInto(container: HTMLElement, src: string, tabId?: string, askContext?: AskRenderContext, options?: { collapseCode?: boolean; replyFigures?: boolean }): void {
  const collapseCode = options?.collapseCode ?? true;
  const replyFigures = options?.replyFigures === true;
  const codeReply = tabId !== undefined && askContext !== undefined && askContext.replyId !== "" ? { tabId, replyId: askContext.replyId, offset: askContext.offset ?? 0 } : undefined;
  const codeFocus = captureCodeFocus(container);
  container.textContent = "";
  const containerArtifactIds = artifactIds.get(container) ?? [];
  artifactIds.set(container, containerArtifactIds);
  let fencedIndex = 0;

  const nodes = parseMarkdown(src);

  function renderAskInline(text: string, target: HTMLElement): void {
    text.split("\n").forEach((line, index) => {
      if (index > 0) target.append("\n");
      const parsed = parseMarkdown(line);
      const only = parsed.length === 1 ? parsed[0] : undefined;
      if (only?.type === "paragraph") for (const child of only.children) renderNode(child, target);
      else target.append(line);
    });
  }

  function placed(node: MdNode, block: HTMLElement, target: HTMLElement): HTMLElement {
    return replyFigures && target === container ? placeReplyFigure(node, block, renderInline) : block;
  }

  function renderWrapped(wrapper: HTMLElement, children: readonly MdNode[], target: HTMLElement, figureSource?: MdNode): void {
    for (const child of children) renderNode(child, wrapper);
    target.appendChild(figureSource === undefined ? wrapper : placed(figureSource, wrapper, target));
  }

  function renderNode(node: MdNode, target: HTMLElement): void {
    switch (node.type) {
      case "plan": {
        target.appendChild(renderGoal(node.goal, node.offset, askContext));
        fencedIndex++;
        break;
      }
      case "ask": {
        target.appendChild(renderAsk(node.ask, node.offset, askContext, node.rejected === true, renderAskInline));
        if (node.plain !== true) fencedIndex++;
        break;
      }
      case "summary": {
        target.appendChild(renderSummary(node.summary, renderAskInline));
        fencedIndex++;
        break;
      }
      case "todoSplit": {
        const card = todoSplitRenderer?.(node.item, node.reason, tabId) ?? null;
        if (card) target.appendChild(card);
        else renderNode({ type: "code_block", fenced: true, closed: true, lang: "json", value: JSON.stringify({ item: node.item, reason: node.reason }), offset: node.offset }, target);
        break;
      }
      case "heading": {
        const level = Math.min(Math.max(node.level, 1), 6);
        renderWrapped(element("div", `md-h md-h${level}`), node.children, target);
        break;
      }
      case "paragraph": {
        if (node.tight) {
          for (const child of node.children) renderNode(child, target);
        } else {
          renderWrapped(element("div", "md-line"), node.children, target);
        }
        break;
      }
      case "text": {
        target.append(node.value);
        break;
      }
      case "strong": {
        renderWrapped(document.createElement("strong"), node.children, target);
        break;
      }
      case "em": {
        renderWrapped(document.createElement("em"), node.children, target);
        break;
      }
      case "del": {
        renderWrapped(document.createElement("del"), node.children, target);
        break;
      }
      case "code_inline": {
        target.appendChild(inlineCodeElement(node.value));
        break;
      }
      case "code_block": {
        const pre = document.createElement("pre");
        pre.className = "codeblock has-code-actions";
        const lang = node.lang;
        if (lang) pre.dataset.lang = lang;
        const codeEl = document.createElement("code");
        const content = node.value;

        const actions = document.createElement("div");
        actions.className = "artifact-preview-actions";
        const { button: copy, status } = createCopyButton(CODE_CONTROL_CLASSES.copy, copyCodeBlockLabel(), () => content);
        actions.appendChild(copy);
        actions.appendChild(status);
        assembleCodeBlock(pre, codeEl, actions, lang, content, codeDeps, {
          collapsible: collapseCode,
          closed: node.closed,
          key: codeReply === undefined ? undefined : codeBlockKey(codeReply.tabId, codeReply.replyId, codeReply.offset + node.offset),
        });

        if (node.fenced) {
          if (lang === "html" || lang === "svg") {
            const artifactId = containerArtifactIds[fencedIndex] ?? crypto.randomUUID();
            containerArtifactIds[fencedIndex] = artifactId;
            pre.classList.add("has-artifact-preview");
            const preview = buttonElement(CODE_CONTROL_CLASSES.preview);
            preview.appendChild(codeActionIcon("preview"));
            preview.title = l10n.t("Preview {0}", lang.toUpperCase());
            preview.setAttribute("aria-label", preview.title);
            preview.addEventListener("click", () => {
              host().postMessage({ type: "artifact/preview", lang, content, artifactId });
            });
            actions.appendChild(preview);
          }
          fencedIndex++;
        }
        target.appendChild(pre);
        break;
      }
      case "list": {
        const listEl = document.createElement(node.ordered ? "ol" : "ul");
        if (node.ordered) {
          (listEl as HTMLOListElement).start = node.start;
        }
        renderWrapped(listEl, node.children, target, node);
        break;
      }
      case "list_item": {
        const li = document.createElement("li");
        if (node.checked !== undefined) {
          li.className = "md-task";
          const input = document.createElement("input");
          input.type = "checkbox";
          input.disabled = true;
          if (node.checked) input.checked = true;
          li.appendChild(input);
        }
        renderWrapped(li, node.children, target);
        break;
      }
      case "blockquote": {
        renderWrapped(element("blockquote", "md-quote"), node.children, target);
        break;
      }
      case "hr": {
        const hr = document.createElement("hr");
        hr.className = "md-hr";
        target.appendChild(hr);
        break;
      }
      case "link": {
        let externalUrl: URL | undefined;
        try {
          const url = new URL(node.href);
          if (url.protocol === "http:" || url.protocol === "https:" || url.protocol === "mailto:") {
            externalUrl = url;
          }
        } catch {
          externalUrl = undefined;
        }
        const fileTarget = externalUrl === undefined && tabId !== undefined ? parseHostFileLinkTarget(node.href) : null;
        if (externalUrl !== undefined) {
          const a = externalLinkElement(node.href, externalUrl.protocol === "mailto:" ? "mail" : "web");
          if (node.title) a.title = node.title;
          renderWrapped(a, node.children, target);
          const copyText = externalLinkCopyText(externalUrl);
          appendLinkCopyButton(target, l10n.t("Copy link"), () => navigator.clipboard.writeText(copyText));
        } else if (tabId !== undefined && fileTarget !== null) {
          const button = buttonElement("file-link");
          if (node.title) button.title = node.title;
          button.addEventListener("click", () => {
            host().postMessage({ type: "openFile", tabId, target: node.href });
          });
          const kind = fileLinkDisplayKind(node.href);
          button.dataset.linkKind = kind;
          button.appendChild(linkKindIcon(kind));
          renderWrapped(button, node.children, target);
          appendLinkCopyButton(target, l10n.t("Copy path"), () => copyFilePathOnHost(tabId, node.href));
        } else {
          for (const child of node.children) renderNode(child, target);
        }
        break;
      }
      case "table": {
        const table = document.createElement("table");
        table.className = "md-table";
        table.tabIndex = 0;
        const thead = document.createElement("thead");
        const headerTr = document.createElement("tr");
        const renderCells = (cells: typeof node.head.children, tag: "th" | "td", rowEl: HTMLElement): void => {
          cells.forEach((cell, idx) => {
            const cellEl = document.createElement(tag);
            const align = cell.align ?? node.align[idx];
            if (align) cellEl.style.textAlign = align;
            renderWrapped(cellEl, cell.children, rowEl);
          });
        };
        renderCells(node.head.children, "th", headerTr);
        thead.appendChild(headerTr);
        table.appendChild(thead);

        if (node.body.length > 0) {
          const tbody = document.createElement("tbody");
          for (const row of node.body) {
            const tr = document.createElement("tr");
            renderCells(row.children, "td", tr);
            tbody.appendChild(tr);
          }
          table.appendChild(tbody);
        }
        target.appendChild(placed(node, table, target));
        break;
      }
      case "softbreak":
      case "hardbreak": {
        target.appendChild(document.createElement("br"));
        break;
      }
      default: {
        if ("value" in node && typeof (node as any).value === "string") {
          target.append((node as any).value);
        } else if ("children" in node && Array.isArray((node as any).children)) {
          for (const child of (node as any).children) renderNode(child, target);
        }
        break;
      }
    }
  }

  function renderInline(children: readonly MdNode[], into: HTMLElement): void {
    for (const child of children) renderNode(child, into);
  }

  for (const node of nodes) {
    renderNode(node, container);
  }
  restoreCodeFocus(container, codeFocus);
}
