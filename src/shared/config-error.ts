export interface ConfigIssue {
  file: string;
  key: string;
  message: string;
  text: string;
}

export class ConfigError extends Error {
  readonly code = "config_invalid";
  readonly issues: ConfigIssue[];

  constructor(issues: ConfigIssue[] | string) {
    const list = typeof issues === "string" ? [] : issues;
    super(
      typeof issues === "string"
        ? issues
        : list.map((i) => `${i.file}: ${i.text}`).join("\n"),
    );
    this.name = "ConfigError";
    this.issues = list;
  }
}

export function isConfigError(e: unknown): e is ConfigError {
  return e instanceof ConfigError;
}

export const CONFIG_ERROR_STATUS = 422;

export function configErrorBody(e: ConfigError): {
  ok: false;
  error: string;
  code: "config_invalid";
  issues: Array<{ file: string; key: string; message: string }>;
} {
  return {
    ok: false,
    error: e.message,
    code: e.code,
    issues: e.issues.map(({ file, key, message }) => ({ file, key, message })),
  };
}
