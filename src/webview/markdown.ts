import { vscode } from "./dom";
import { bindMarkdownHost } from "./markdown-render";

bindMarkdownHost(vscode);

export * from "./markdown-render";
