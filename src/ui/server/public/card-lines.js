const MARK = "\u0000";

export function cardLines(a, lines) {
  const keys = a?.detailKeys ?? [];
  const marked = keys.map((k) =>
    k?.vars?.settings ? { ...k, vars: { ...k.vars, settings: MARK } } : k,
  );
  const [word] = lines({ details: [""], detailKeys: [{ key: "n.settings" }] });
  return lines({ ...a, detailKeys: marked }).map((line, i) => {
    const [before, after] = line.split(MARK);
    if (after === undefined) return [before];
    const { id, project } = keys[i].vars;
    const href = `/?settings=project-agents.reads.${encodeURIComponent(id)}&project=${encodeURIComponent(project)}`;
    return [before, { href, text: word }, after];
  });
}

const link = ({ href, text }) =>
  Object.assign(document.createElement("a"), { href, textContent: text });

function watchMore(el) {
  const mark = () =>
    el.toggleAttribute(
      "data-more",
      el.scrollHeight - el.scrollTop - el.clientHeight > 1,
    );
  if (!el.dataset.watched) {
    el.dataset.watched = "1";
    el.addEventListener("scroll", mark, { passive: true });
    new ResizeObserver(mark).observe(el);
  }
  mark();
}

export function fillCardLines(el, a, lines) {
  el.replaceChildren(
    ...cardLines(a, lines).flatMap((parts, i) => [
      ...(i ? ["\n"] : []),
      ...parts.map((x) => (x.href ? link(x) : x)),
    ]),
  );
  watchMore(el);
}
