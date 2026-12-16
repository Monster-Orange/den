import type { PermissionIntent } from "../shared/agents/permissions.js";

export type Perms = {
  permission?: PermissionIntent;
  allow?: string[];
  skillsOff?: string[];
};
