const MARK = "\u0000";

export function cardLines(a, lines) {
  const keys = a?.detailKeys ?? [];
  const marked = keys.map((k) =>
    k?.vars?.settings ? { ...k, vars: { ...k.vars, settings: MARK } } : k,
  );
  const [word] = lines({ details: [""], detailKeys: [{ key: "n.settings" }] });
  return lines({ ...a, detailKeys: marked }).map((line, i) => {
    const hub = keys[i]?.vars?.hub;
    if (hub?.startsWith("https://")) return [{ href: hub, text: line }];
    const [before, after] = line.split(MARK);
    if (after === undefined) return [before];
    const { id, project } = keys[i].vars;
    const href = `/?settings=project-agents.reads.${encodeURIComponent(id)}&project=${encodeURIComponent(project)}`;
    return [before, { href, text: word }, after];
  });
}

const link = ({ href, text }) =>
  Object.assign(document.createElement("a"), { href, textContent: text });

const SKILL = "ap.det.hub_skill_allow.";
const LEAD = ["changed", "added", "changes"].map((k) => SKILL + k);

const make = (tag, textContent, className = "") =>
  Object.assign(document.createElement(tag), { textContent, className });

function withCode(text, files) {
  if (!files) return [text];
  const [before, after] = text.split(files);
  if (after === undefined) return [text];
  const names = files
    .split(", ")
    .flatMap((name, i) => [...(i ? [", "] : []), make("code", name)]);
  return [before, ...names, after];
}

function skillParagraphs(a, lines) {
  const out = [];
  let lead = null;
  cardLines(a, lines).forEach((parts, i) => {
    const { key, vars } = a.detailKeys[i];
    const nodes = parts.flatMap((x) =>
      x.href ? [link(x)] : withCode(x, vars?.files),
    );
    if (LEAD.includes(key) && lead) return lead.append(" ", ...nodes);
    const p = make("p", "", key === `${SKILL}here` ? "den-ap-here" : "");
    p.append(...nodes);
    if (LEAD.includes(key)) lead = p;
    out.push(p);
  });
  return out;
}

function paintSkillCard(el, a, skill) {
  const dlg = el.closest?.("dialog");
  if (!dlg) return;
  const mine = !!window.denOwnAsks?.[a.id];
  dlg.classList.toggle("den-ap-skill", skill);
  dlg.classList.toggle("den-ap-mine", mine);
  if (skill) el.hidden = false;
  if (mine)
    dlg.querySelector("#den-ap-dlg-h").textContent = window.denApWhat(a);
}

export function fillCardLines(el, a, lines) {
  const skill = a.action === "hub_skill_allow";
  paintSkillCard(el, a, skill);
  el.classList.toggle("den-ap-plain", skill);
  if (skill) return el.replaceChildren(...skillParagraphs(a, lines));
  el.replaceChildren(
    ...cardLines(a, lines).flatMap((parts, i) => [
      ...(i ? ["\n"] : []),
      ...parts.map((x) => (x.href ? link(x) : x)),
    ]),
  );
}
