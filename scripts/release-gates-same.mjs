import { readFileSync } from "node:fs";

const NOT_IN_A_RELEASE = "tests";
const [mainFile, tagFile] = process.argv.slice(2);

function parse(file) {
  const jobs = {};
  const top = [];
  let inJobs = false;
  let name = "";
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (/^\s*(#.*)?$/.test(line)) continue;
    if (/^\S/.test(line)) inJobs = line.startsWith("jobs:");
    if (!inJobs) top.push(line.trimEnd());
    else if (/^ {2}[\w-]+:/.test(line)) {
      name = line.trim().split(":")[0];
      jobs[name] = [[]];
    } else if (name) {
      if (/^ {6}- /.test(line)) jobs[name].push([]);
      jobs[name].at(-1).push(line.trimEnd());
    }
  }
  return { jobs, top: top.join("\n") };
}

if (!mainFile || !tagFile) {
  console.error("usage_main_tag");
  process.exit(2);
}
const main = parse(mainFile);
const tag = parse(tagFile);
const names = [
  ...new Set([...Object.keys(main.jobs), ...Object.keys(tag.jobs)]),
];
if (!names.length) {
  console.error("no_gate_jobs");
  process.exit(2);
}

const title = (step) => JSON.stringify(step[0].replace(/^\s*(- )?/, ""));
let differences = 0;
const differ = (...lines) => {
  differences++;
  console.log(lines.join("\n"));
};
if (main.top !== tag.top) differ("gates_differ top_level");
for (const job of names) {
  if (!main.jobs[job] || !tag.jobs[job]) {
    differ(`gates_differ job=${job} only=${main.jobs[job] ? "main" : "tag"}`);
    continue;
  }
  if (job === NOT_IN_A_RELEASE) {
    main.jobs[job].length = 1;
    tag.jobs[job].length = 1;
  }
  const [m, t] = [main.jobs[job], tag.jobs[job]].map((steps) =>
    steps.map((s) => s.join("\n")),
  );
  if (m.join("\n") === t.join("\n")) continue;
  const only = (side, from, other) =>
    from
      .map((text, i) => ({ text, i }))
      .filter(({ text }) => !other.includes(text))
      .map(({ text, i }) =>
        i === 0
          ? `gates_differ job=${job} side=${side} settings`
          : `gates_differ job=${job} side=${side} step=${title(text.split("\n"))}`,
      );
  const lines = [...only("main", m, t), ...only("tag", t, m)];
  differ(...(lines.length ? lines : [`gates_differ job=${job} step_order`]));
}
if (differences)
  console.log(
    `::error::main's release-gates.yml is not this tag's in ${differences} place(s): the release would not build what the dry run built. Bring the two together.`,
  );
else console.log("gates_same");
process.exit(differences ? 1 : 0);
