import { createRoot } from "react-dom/client";

export function mountSettings(el: HTMLElement): () => void {
  const root = createRoot(el);
  root.render(<div data-settings-island="" />);
  return () => root.unmount();
}
