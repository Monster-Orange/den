
import * as fs from "fs";
import * as path from "path";
import { discoverRepos } from "../smoke/discover.js";
import { loadJourneySpec } from "./spec/loader.js";
import {
  parseJourneysAppConfig,
  type JourneysAppConfig,
} from "./app-config.js";
import type { JourneySpec } from "./spec/schema.js";
import type { DiscoveredRepo } from "../../../shared/types/index.js";

import { product } from "../../../shared/product.js";

export interface DiscoveredJourneySpec {
  repoName: string;
  repoPath: string;
  specPath: string;
  spec: JourneySpec;
  app: JourneysAppConfig;
}


export function globToRegExp(pattern: string): RegExp {
  let out = "";
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i];
    if (ch === "*") {
      if (pattern[i + 1] === "*") {
        if (pattern[i + 2] === "/") {
          out += "(?:[^/]+/)*";
          i += 3;
        } else {
          out += ".*";
          i += 2;
        }
      } else {
        out += "[^/]*";
        i += 1;
      }
    } else if (ch === "?") {
      out += "[^/]";
      i += 1;
    } else {
      out += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
      i += 1;
    }
  }
  return new RegExp(`^${out}$`);
}

function walkFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkFiles(abs));
    } else if (entry.isFile()) {
      files.push(abs);
    }
  }
  return files;
}


export function discoverJourneySpecs(
  repos: DiscoveredRepo[] = discoverRepos(),
): DiscoveredJourneySpec[] {
  const results: DiscoveredJourneySpec[] = [];

  const sortedRepos = [...repos].sort((a, b) =>
    a.repoName.localeCompare(b.repoName),
  );

  for (const repo of sortedRepos) {
    const journeys = repo.manifest.journeys;
    if (!journeys) continue;

    const testDir = path.resolve(repo.repoPath, journeys.testDir);
    if (!fs.existsSync(testDir)) {
      throw new Error(
        `Journeys testDir "${journeys.testDir}" declared in ${repo.repoName}'s ` +
          `manifest does not exist at ${testDir}. ` +
          `Check the journeys: block in its ${product().manifestYml} or re-register the repo.`,
      );
    }

    const app = parseJourneysAppConfig(
      journeys.app,
      `${repo.repoName}'s manifest`,
    );

    const matcher = globToRegExp(journeys.testMatch);
    const specPaths = walkFiles(testDir)
      .filter((abs) =>
        matcher.test(path.relative(testDir, abs).split(path.sep).join("/")),
      )
      .sort((a, b) => a.localeCompare(b));

    for (const specPath of specPaths) {
      const spec = loadJourneySpec(specPath);
      results.push({
        repoName: repo.repoName,
        repoPath: repo.repoPath,
        specPath,
        spec,
        app,
      });
    }
  }

  return results;
}
