
import { readFile, readdir } from "fs/promises";
import { resolve, join } from "path";
import type {
  TestResult,
  TestSummary,
  FlakyTest,
  TrendData,
  Pillar,
} from "../../shared/types/index.js";

export interface QueryFilters {
  pillar?: Pillar;
  environment?: string;
  dateFrom?: Date;
  dateTo?: Date;
  status?: "passed" | "failed" | "skipped";
  user?: string;
}

export class ResultReader {
  private resultsDir: string;

  constructor(resultsDir: string = "./results") {
    this.resultsDir = resolve(resultsDir);
  }

  async query(filters: QueryFilters = {}): Promise<TestResult[]> {
    const files = await this.getRelevantFiles(filters);
    const results: TestResult[] = [];

    for (const file of files) {
      try {
        const fileResults = await this.readJSONLFile(file);
        const filtered = fileResults.filter((r) =>
          this.matchesFilters(r, filters),
        );
        results.push(...filtered);
      } catch (error) {
        console.warn(
          `Failed to read file ${file}: ${(error as Error).message}`,
        );
      }
    }

    return results.sort(
      (a, b) =>
        new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
    );
  }

  async getSummary(
    pillar: Pillar,
    environment: string,
    days: number = 7,
  ): Promise<TestSummary> {
    const dateFrom = new Date();
    dateFrom.setDate(dateFrom.getDate() - days);

    const results = await this.query({ pillar, environment, dateFrom });

    const total = results.length;
    const passed = results.filter((r) => r.status === "passed").length;
    const failed = results.filter((r) => r.status === "failed").length;
    const skipped = results.filter((r) => r.status === "skipped").length;
    const duration = results.reduce((sum, r) => sum + r.duration, 0);
    const passRate = total > 0 ? (passed / total) * 100 : 0;

    return {
      pillar,
      environment,
      total,
      passed,
      failed,
      skipped,
      duration,
      passRate,
    };
  }

  async getFlakyTests(pillar: Pillar, days: number = 30): Promise<FlakyTest[]> {
    const dateFrom = new Date();
    dateFrom.setDate(dateFrom.getDate() - days);

    const results = await this.query({ pillar, dateFrom });

    const testGroups = results.reduce(
      (acc, r) => {
        if (!acc[r.test]) {
          acc[r.test] = [];
        }
        acc[r.test].push(r);
        return acc;
      },
      {} as Record<string, TestResult[]>,
    );

    const flakyTests: FlakyTest[] = [];

    for (const [testName, testResults] of Object.entries(testGroups)) {
      const runs = testResults.length;
      const failures = testResults.filter((r) => r.status === "failed").length;

      if (failures > 0 && failures < runs && runs >= 3) {
        flakyTests.push({
          test: testName,
          runs,
          failures,
          flakyRate: (failures / runs) * 100,
        });
      }
    }

    return flakyTests.sort((a, b) => b.flakyRate - a.flakyRate);
  }

  async getTrends(
    pillar: Pillar,
    environment: string,
    days: number = 30,
  ): Promise<TrendData[]> {
    const dateFrom = new Date();
    dateFrom.setDate(dateFrom.getDate() - days);

    const results = await this.query({ pillar, environment, dateFrom });

    const dateGroups = results.reduce(
      (acc, r) => {
        const date = r.timestamp.split("T")[0];
        if (!acc[date]) {
          acc[date] = [];
        }
        acc[date].push(r);
        return acc;
      },
      {} as Record<string, TestResult[]>,
    );

    const trends: TrendData[] = [];

    for (const [date, dayResults] of Object.entries(dateGroups)) {
      const total = dayResults.length;
      const passed = dayResults.filter((r) => r.status === "passed").length;
      const passRate = total > 0 ? (passed / total) * 100 : 0;
      const avgDuration =
        total > 0
          ? dayResults.reduce((sum, r) => sum + r.duration, 0) / total
          : 0;

      trends.push({
        date,
        passRate,
        avgDuration,
        totalTests: total,
      });
    }

    return trends.sort((a, b) => a.date.localeCompare(b.date));
  }

  private async readJSONLFile(filepath: string): Promise<TestResult[]> {
    const content = await readFile(filepath, "utf-8");
    const lines = content
      .trim()
      .split("\n")
      .filter((l) => l.length > 0);

    return lines
      .map((line) => {
        try {
          return JSON.parse(line) as TestResult;
        } catch (error) {
          console.warn(`Failed to parse line in ${filepath}: ${line}`);
          return null;
        }
      })
      .filter((r): r is TestResult => r !== null);
  }

  private async getRelevantFiles(filters: QueryFilters): Promise<string[]> {
    try {
      const files = await readdir(this.resultsDir);

      return files
        .filter((f) => f.endsWith(".jsonl"))
        .filter((f) => {
          if (filters.pillar && !f.startsWith(filters.pillar)) {
            return false;
          }

          if (filters.environment && !f.includes(`-${filters.environment}-`)) {
            return false;
          }

          return true;
        })
        .map((f) => join(this.resultsDir, f));
    } catch {
      return [];
    }
  }

  private matchesFilters(result: TestResult, filters: QueryFilters): boolean {
    if (filters.status && result.status !== filters.status) {
      return false;
    }

    if (filters.user && result.user !== filters.user) {
      return false;
    }

    if (filters.dateFrom) {
      const resultDate = new Date(result.timestamp);
      if (resultDate < filters.dateFrom) {
        return false;
      }
    }

    if (filters.dateTo) {
      const resultDate = new Date(result.timestamp);
      if (resultDate > filters.dateTo) {
        return false;
      }
    }

    return true;
  }
}

export const resultReader = new ResultReader();
