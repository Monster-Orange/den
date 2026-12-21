type Entry = {
  methods: readonly "POST"[];
  path: string;
  cls: "mutating";
  why: string;
};

const M = (path: string, why: string): Entry => ({
  methods: ["POST"],
  path,
  cls: "mutating",
  why,
});

export const SERVER_ENV_ROUTES: readonly Entry[] = [
  M(
    "/api/keep-running-after-logout",
    "re-installs Den's launchd jobs in the chosen mode",
  ),
  M("/api/login-env/read", "reads the person's login shell environment again"),
];
