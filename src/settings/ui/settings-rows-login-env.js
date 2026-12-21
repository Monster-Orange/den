import { drawLoginEnvRead } from "./settings-ui-login-env.js";

export const LOGIN_ENV_ROWS = [
  {
    id: "server.login_env",
    category: "server",
    label: "Commands use your shell profile",
    description:
      "On, the commands __DEN_TITLE__ runs get your login shell's environment, also when it runs in the background. __DEN_CLI__ config services.login_env=true",
    keywords: [
      "environment",
      "shell",
      "profile",
      "zshrc",
      "variables",
      "login",
    ],
    scope: "user",
    keys: ["command_login_env"],
    control: { type: "toggle" },
    read: (ctx) => ctx.data.command_login_env !== false,
    write: (v, ctx) => ctx.post({ command_login_env: !!v }),
  },
  {
    id: "server.login_env_skip",
    category: "server",
    label: "Variables never taken from your shell",
    description:
      "Comma-separated names that commands never get from your shell profile. __DEN_CLI__ config services.login_env_skip=NAME,OTHER",
    keywords: ["environment", "shell", "deny", "skip", "exclude", "variables"],
    scope: "user",
    keys: ["command_login_env_skip"],
    control: { type: "text" },
    read: (ctx) => ctx.data.command_login_env_skip ?? "",
    write: (v, ctx) =>
      ctx.post({ command_login_env_skip: String(v ?? "").trim() || null }),
  },
  {
    id: "server.login_env_read",
    category: "server",
    label: "Read your shell profile again",
    description:
      "__DEN_TITLE__ reads it when it starts. Read it again after you change a variable.",
    keywords: ["environment", "shell", "profile", "reload", "refresh"],
    scope: "user",
    control: { type: "custom", render: drawLoginEnvRead },
    read: () => null,
  },
];
