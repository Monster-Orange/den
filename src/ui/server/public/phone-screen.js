export const TWO_SCREENS = "(pointer: coarse) and (max-width: 480px)";
const KEYBOARD_MIN = 120;

export const twoScreens = () => !!window.matchMedia?.(TWO_SCREENS).matches;

export function watchKeyboard(win = window) {
  const vv = win.visualViewport;
  if (!vv) return;
  const root = win.document.documentElement;
  const paint = () => {
    const typing = !!win.document.activeElement?.matches?.(
      "textarea, input, [contenteditable]",
    );
    const up =
      twoScreens() && typing && win.innerHeight - vv.height > KEYBOARD_MIN;
    if (up) {
      root.dataset.kbdUp = "";
      root.style.setProperty("--vv-h", `${vv.height}px`);
    } else {
      delete root.dataset.kbdUp;
      root.style.removeProperty("--vv-h");
    }
  };
  vv.addEventListener("resize", paint);
  win.document.addEventListener("focusin", paint);
  win.document.addEventListener("focusout", () => setTimeout(paint, 0));
  paint();
}
