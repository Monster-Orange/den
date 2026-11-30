
import { execSync } from "child_process";

export interface DeployedRef {
  sha: string;
  ref: string;
  environment: string;
  deployedAt: string;
  deploymentId: number;
}

interface GhDeployment {
  id: number;
  sha: string;
  ref: string;
  environment: string;
  created_at: string;
  statuses_url: string;
}

interface GhDeploymentStatus {
  state: string;
}

function gh(args: string): string {
  try {
    return execSync(`gh ${args}`, {
      stdio: ["ignore", "pipe", "pipe"],
      encoding: "utf-8",
    }).trim();
  } catch (err) {
    const msg = (err as { stderr?: string }).stderr?.trim() ?? String(err);
    throw new Error(`gh command failed: ${msg}`);
  }
}

function getLatestDeploymentState(
  owner: string,
  repo: string,
  deploymentId: number,
): string | null {
  try {
    const raw = gh(
      `api "/repos/${owner}/${repo}/deployments/${deploymentId}/statuses?per_page=1"`,
    );
    const statuses: GhDeploymentStatus[] = JSON.parse(raw);
    return statuses[0]?.state ?? null;
  } catch {
    return null;
  }
}

export async function resolveDeployedRef(
  owner: string,
  repo: string,
  environment: string,
  limit = 20,
): Promise<DeployedRef> {
  try {
    gh("auth status --active");
  } catch {
    throw new Error("GitHub CLI is not authenticated. Run: gh auth login");
  }

  const raw = gh(
    `api "/repos/${owner}/${repo}/deployments?environment=${environment}&per_page=${limit}"`,
  );
  const deployments: GhDeployment[] = JSON.parse(raw);

  if (!deployments.length) {
    throw new Error(
      `No deployments found for ${owner}/${repo} on environment "${environment}". ` +
        `Has it been deployed via GitHub Actions?`,
    );
  }

  for (const d of deployments) {
    const state = getLatestDeploymentState(owner, repo, d.id);
    if (state === "success") {
      return {
        sha: d.sha,
        ref: d.ref,
        environment: d.environment,
        deployedAt: d.created_at,
        deploymentId: d.id,
      };
    }
  }

  const latest = deployments[0];
  console.warn(
    `  ⚠  No successful deployment found for ${owner}/${repo}@${environment} ` +
      `in the last ${limit} deploys. Using most recent (${latest.sha.slice(0, 8)}).`,
  );
  return {
    sha: latest.sha,
    ref: latest.ref,
    environment: latest.environment,
    deployedAt: latest.created_at,
    deploymentId: latest.id,
  };
}
