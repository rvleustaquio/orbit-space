/**
 * Maps a before-input-event to an Orbit action. Runs on the main window and on every
 * <webview>, since keys typed inside a service never reach the renderer's window.
 * Quick switch avoids Ctrl+K: Slack, Discord, Gmail and GitHub use it for their own search.
 * @param {Electron.Input} input
 * @returns {string | null}
 */
function shortcutAction(input) {
  if (!input || input.type !== 'keyDown') return null;
  const mod = input.control || input.meta;
  const { key, code } = input;

  if (mod && key === 'Tab') return input.shift ? 'prev-service' : 'next-service';
  if (mod && input.shift && code === 'Space') return 'quick-switch';

  if (mod && !input.alt) {
    if (code === 'Equal' || code === 'NumpadAdd' || key === '+') return 'zoom-in';
    if (code === 'Minus' || code === 'NumpadSubtract' || key === '-') return 'zoom-out';
    if (!input.shift && (code === 'Digit0' || code === 'Numpad0')) return 'zoom-reset';
    if (code === 'KeyR') return input.shift ? 'hard-reload' : 'reload';
    if (code === 'KeyF' && !input.shift) return 'find';
  }
  if (!mod && !input.shift && !input.alt && key === 'F5') return 'reload';

  if (input.alt && !mod && !input.shift) {
    if (key === 'ArrowLeft') return 'back';
    if (key === 'ArrowRight') return 'forward';
  }
  return null;
}

module.exports = { shortcutAction };
