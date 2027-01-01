/** A knock in the hand on phones. The phone app listens for the message; browsers that can, vibrate. */
type Shell = { ReactNativeWebView?: { postMessage(message: string): void } };

/** Says something to the phone app around the page, if there is one. */
export function tellShell(message: object) {
  (window as unknown as Shell).ReactNativeWebView?.postMessage(JSON.stringify(message));
}

export function buzz(kind: 'light' | 'heavy' | 'long') {
  if ('ReactNativeWebView' in window) tellShell({ buzz: kind });
  else navigator.vibrate?.(kind === 'light' ? 10 : kind === 'heavy' ? 32 : [60, 40, 90]);
}
