declare const __LAISORA_SDK_CLAUDE_CODE_VERSION__: string | undefined;

export function sdkClaudeCodeVersion(): string | undefined {
  return typeof __LAISORA_SDK_CLAUDE_CODE_VERSION__ === "string" ? __LAISORA_SDK_CLAUDE_CODE_VERSION__ : undefined;
}
