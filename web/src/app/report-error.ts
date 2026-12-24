export function reportError(scope: string, detail: string | undefined): void {
  console.error(`[xwechat:${scope}]`, detail ?? 'unknown error');
}
