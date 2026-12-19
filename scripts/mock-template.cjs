const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const KIT = path.join(root, "packages", "den-ui");
const NAMES = ["tokens", "base"];
const BLOCK = (name) =>
  new RegExp(`<style data-den-ui="${name}">[\\s\\S]*?</style>`);

function css(name) {
  return fs.readFileSync(path.join(KIT, "src", `${name}.css`), "utf8");
}

function block(name) {
  return `<style data-den-ui="${name}">\n${css(name).trimEnd()}\n    </style>`;
}

function render(html) {
  let out = html;
  for (const name of NAMES) out = out.replace(BLOCK(name), () => block(name));
  return out;
}

module.exports = { NAMES, BLOCK, block, css, render, KIT };

if (require.main === module) {
  const file = path.join(root, "docs", "den-mock-template.html");
  fs.writeFileSync(file, render(fs.readFileSync(file, "utf8")));
}
