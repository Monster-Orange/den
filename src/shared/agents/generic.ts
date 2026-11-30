import {
  LaunchError,
  mcpConfigJson,
  mcpConfigPath,
  type LaunchOutput,
  type Runtime,
} from "./runtime.js";

export const GENERIC_ID = "generic";

export const generic: Runtime = {
  id: GENERIC_ID,
  label: "Generic command",
  detect: () => ({ available: true }),
  scrubEnv: [],
  inputPrompt: undefined,
  launch(input): LaunchOutput {
    const template = input.persona.argv;
    if (!template?.length)
      throw new LaunchError(
        `${GENERIC_ID}: persona ${input.persona.id} has no argv template (argv: [...] in its front matter)`,
      );
    const usesModel = template.some((a) => a.includes("{model}"));
    if (usesModel && !input.model)
      throw new LaunchError(
        `${GENERIC_ID}: persona ${input.persona.id}'s argv uses {model}; give --model or set model in the persona`,
      );
    const file = mcpConfigPath(input);
    const usesMcp = template.some((a) => a.includes("{mcp_config}"));
    const argv = template.map((a) =>
      a
        .split("{model}")
        .join(input.model ?? "")
        .split("{mcp_config}")
        .join(file),
    );
    return {
      argv,
      env: {},
      ...(usesMcp ? { files: { [file]: mcpConfigJson(input.mcp) } } : {}),
    };
  },
};
