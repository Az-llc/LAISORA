import { bindMarkdownHost, renderMarkdownInto } from "./markdown-render";
import type { VsCodeWebviewApi } from "./dom";
import { setReplyFiguresEnabled, swapReplyFigures } from "./reply-figures";
import { formatRenderedReply, formatReply, installReplyFormat } from "./reply-format";
import { replyFormatSample } from "./reply-format-sample";
import { element } from "./element";
import { installMarkProperties } from "./marks";
import { turnLabel } from "./user-label";
import { replyShapeLocale } from "../reply-shape";
import { DEFAULT_REPLY_FORMAT, type ReplyFormatSettings } from "../reply-format-settings";

export interface ReplyFormatPreview {
  readonly element: HTMLElement;
  render(settings: ReplyFormatSettings, figures: boolean): void;
}

const PREVIEW_HOST: VsCodeWebviewApi = { postMessage: () => undefined, getState: () => undefined, setState: () => undefined };

export function createReplyFormatPreview(): ReplyFormatPreview {
  bindMarkdownHost(PREVIEW_HOST);
  const host = element("div", "settings-reply-preview-host");
  const shadow = host.attachShadow({ mode: "open" });
  const chatCss = document.getElementById("settings-root")?.dataset.chatCss;
  const surface = element("div", "log-content reply-format-preview");
  const panel = element("div", "panel panel-conv active");
  const turn = element("div", "block assistant-turn");
  const seg = element("div", "assistant-seg");
  turn.append(turnLabel(element("span", "", "Claude")), seg);
  panel.appendChild(turn);
  surface.appendChild(panel);
  if (chatCss !== undefined) {
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = chatCss;
    shadow.appendChild(sheet);
  }
  shadow.appendChild(surface);
  installMarkProperties(surface);
  renderMarkdownInto(seg, replyFormatSample(replyShapeLocale(document.documentElement.lang)), undefined, undefined, { replyFigures: true });
  formatRenderedReply(seg, DEFAULT_REPLY_FORMAT);
  return {
    element: host,
    render(settings, figures) {
      installReplyFormat(surface, settings);
      setReplyFiguresEnabled(figures);
      swapReplyFigures(seg);
      formatReply(seg, settings);
    },
  };
}
