import { runCreate } from "../distribution/create.js";

const cwd = process.env.DEN_INVOKE_CWD?.trim() || process.cwd();
process.exit(
  await runCreate(process.argv.slice(2), cwd, undefined, undefined, {
    env: process.env,
  }),
);
