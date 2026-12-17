const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const KIT = path.join(root, "packages", "den-ui");
const NAMES = ["tokens", "fonts", "base"];
const BLOCK = (name) =>
  new RegExp(`<style data-den-ui="${name}">[\\s\\S]*?</style>`);

function version() {
  return JSON.parse(fs.readFileSync(path.join(KIT, "package.json"), "utf8"))
    .version;
}

function css(name) {
  const text = fs.readFileSync(path.join(KIT, "src", `${name}.css`), "utf8");
  if (name !== "fonts") return text;
  const base = `https://cdn.jsdelivr.net/npm/@monster-orange/den-ui@${version()}/src/`;
  return text.replace(
    /url\("(?!https?:)([^")]+)"\)/g,
    (_, u) => `url("${base}${u}")`,
  );
}

function block(name) {
  return `<style data-den-ui="${name}">\n${css(name).trimEnd()}\n    </style>`;
}

function render(html) {
  let out = html;
  for (const name of NAMES) out = out.replace(BLOCK(name), () => block(name));
  return out;
}

module.exports = { NAMES, BLOCK, block, css, render, version, KIT };

if (require.main === module) {
  const file = path.join(root, "docs", "den-mock-template.html");
  fs.writeFileSync(file, render(fs.readFileSync(file, "utf8")));
}
