import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { getCloudflareEnv } from "@/lib/cloudflare/env";
import { runDirectTrendSearch } from "./direct";
import { buildTrendEngineEnv, getTrendEngineSettings } from "./settings";
import type { TrendEngagementMap, TrendItem, TrendReport, TrendRunMode } from "./types";

const execFileAsync = promisify(execFile);

const DEFAULT_SKILL_DIR = "/Users/likang/geminicode/xy/last30days-skill";
const DEFAULT_TIMEOUT_MS = 300_000;

interface RawTopicResult {
  title?: string;
  source?: string;
  url?: string;
  published_at?: string;
  summary?: string;
  engagement?: Record<string, number>;
  relevance_score?: number;
  cluster?: number;
}

interface RawTopicReport {
  schema_version?: string;
  query?: string;
  generated_at?: string;
  window_days?: number;
  source_status?: Record<string, string>;
  clusters?: Array<{
    title: string;
    summary: string;
    sources: string[];
    engagement_total: number;
  }>;
  results?: RawTopicResult[];
}

function engagementTotal(map: TrendEngagementMap): number {
  return Object.values(map).reduce(
    (sum, counters) => sum + Object.values(counters).reduce((a, b) => a + b, 0),
    0,
  );
}

export function trendsEngineConfig() {
  const skillDir = process.env.TRENDS_SKILL_DIR ?? DEFAULT_SKILL_DIR;
  const timeoutMs = Number(process.env.TRENDS_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS);
  return {
    skillDir,
    scriptPath: path.join(skillDir, "skills/last30days/scripts/last30days.py"),
    timeoutMs,
  };
}

export async function runTrendResearch(mode: TrendRunMode, topic: string): Promise<TrendReport> {
  if (getCloudflareEnv()) {
    throw new Error("热点引擎依赖本地 last30days CLI，仅支持本地运行");
  }

  if (mode === "discover") {
    return runDirectTrendSearch(topic);
  }

  const settings = await getTrendEngineSettings();
  const configuredSkillDir = settings.trends_skill_dir?.trim();
  const configuredTimeout = Number(settings.trends_timeout_ms);
  const { skillDir: defaultSkillDir, timeoutMs: defaultTimeoutMs } = trendsEngineConfig();
  const skillDir = configuredSkillDir || defaultSkillDir;
  const scriptPath = path.join(skillDir, "skills/last30days/scripts/last30days.py");
  const timeoutMs = Number.isFinite(configuredTimeout) && configuredTimeout > 0 ? configuredTimeout : defaultTimeoutMs;
  const engineEnv = await buildTrendEngineEnv();
  const workDir = await mkdtemp(path.join(tmpdir(), "hb-trends-"));
  const outputPath = path.join(workDir, "report.json");

  try {
    const args = [scriptPath];
    args.push(topic);
    args.push("--emit=json", `--output=${outputPath}`, `--save-dir=${workDir}`);

    await execFileAsync("python3", args, {
      timeout: timeoutMs,
      maxBuffer: 32 * 1024 * 1024,
      cwd: skillDir,
      env: { ...process.env, ...engineEnv },
    });

    const raw = JSON.parse(await readFile(outputPath, "utf8"));
    return normalizeTopic(raw, topic);
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function normalizeTopic(raw: RawTopicReport, topic: string): TrendReport {
  const clusters = raw.clusters ?? [];
  const results = raw.results ?? [];
  const items: TrendItem[] = clusters.map((cluster, index) => {
    const clusterResults = results.filter((result) => result.cluster === index);
    const representative = clusterResults[0];
    const engagement: TrendEngagementMap = {};
    for (const result of clusterResults) {
      if (result.source && result.engagement) {
        engagement[result.source] = { ...engagement[result.source], ...result.engagement };
      }
    }
    return {
      kind: "cluster",
      rank: index + 1,
      title: cluster.title,
      summary: cluster.summary,
      sources: cluster.sources ?? [],
      url: representative?.url ?? null,
      engagement,
      engagementTotal: cluster.engagement_total ?? engagementTotal(engagement),
      momentum: null,
      velocityScore: null,
      score: representative?.relevance_score ?? null,
      publishedAt: representative?.published_at ?? null,
    };
  });

  return {
    mode: "topic",
    topic,
    windowDays: raw.window_days ?? 30,
    sourceStatus: raw.source_status ?? {},
    items,
  };
}
