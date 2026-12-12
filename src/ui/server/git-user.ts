import { execFileSync } from "child_process";

let gitUserKept: { name?: string; email?: string } | null = null;

export function gitUser(): { name?: string; email?: string } {
  if (gitUserKept) return gitUserKept;
  const get = (k: string) => {
    try {
      return (
        execFileSync("git", ["config", "--global", "--get", k], {
          encoding: "utf-8",
          timeout: 2000,
          stdio: ["ignore", "pipe", "ignore"],
        }).trim() || undefined
      );
    } catch {
      return undefined;
    }
  };
  gitUserKept = { name: get("user.name"), email: get("user.email") };
  return gitUserKept;
}
