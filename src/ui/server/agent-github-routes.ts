import type * as http from "http";
import {
  ISSUE_WRITE_PATH,
  handleIssueWriteRoute,
  type IssueWriteDeps,
} from "../../github/issue-write-routes.js";
import {
  REVIEW_OK_PATH,
  handleReviewOkRoute,
} from "../../github/review-ok-routes.js";
import type { ReviewOkDeps } from "../../github/review-ok.js";
import { recordAction } from "../../logs-audit/audit.js";
import { auditActorOf, principalOf } from "../../sign-in/request-guard.js";
import { getStateDir } from "../../shared/paths.js";
import { runGh } from "../../reports/report-routes.js";

function reviewOkDeps(
  req: http.IncomingMessage,
  issue: IssueWriteDeps,
): ReviewOkDeps {
  return {
    stateDir: getStateDir(),
    agentOf: issue.agentOf,
    projectExists: issue.projectExists,
    projectRepos: issue.projectRepos,
    gh: runGh,
    audit: (e) => {
      try {
        recordAction(
          auditActorOf(req),
          {
            verb: "review_ok",
            detail: e.summary,
            ...(e.refused ? { outcome: "refused" as const } : {}),
            ...(e.reason ? { reason: e.reason } : {}),
          },
          principalOf(req),
        );
      } catch {
        return;
      }
    },
  };
}

export async function handleAgentGithubWrites(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  issue: IssueWriteDeps,
): Promise<boolean> {
  if (pathname === ISSUE_WRITE_PATH)
    return handleIssueWriteRoute(req, res, pathname, issue);
  if (pathname === REVIEW_OK_PATH)
    return handleReviewOkRoute(req, res, pathname, reviewOkDeps(req, issue));
  return false;
}
