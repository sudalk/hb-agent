import { z } from "zod";
import { llmGenerateObject, llmStubMode } from "@/lib/llm/client";
import type { SynthesizedCard, TrendReport } from "./types";

const synthesisSchema = z.object({
  cards: z.array(z.object({
    index: z.number(),
    title: z.string(),
    summary: z.string(),
    whyHot: z.string(),
  })),
});

function compactItems(report: TrendReport) {
  return report.items.map((item, index) => ({
    index,
    title: item.title,
    summary: item.summary,
    sources: item.sources,
    engagementTotal: item.engagementTotal,
    engagement: item.engagement,
    momentum: item.momentum,
    velocityScore: item.velocityScore,
  }));
}

export async function synthesizeTrendCards(report: TrendReport): Promise<SynthesizedCard[]> {
  if (!report.items.length) return [];

  const fallback: SynthesizedCard[] = report.items.map((item, index) => ({
    index,
    title: item.title,
    summary: item.summary,
    whyHot: item.momentum
      ? `${item.momentum} · 热度 ${Math.round(item.engagementTotal)}`
      : `热度 ${Math.round(item.engagementTotal)}`,
  }));

  if (llmStubMode()) return fallback;

  try {
    const { object } = await llmGenerateObject({
      system:
        "你是一个热点情报整理 Agent。输入是 last30days 搜索引擎的结构化结果（多平台社区数据，按热度排序）。" +
        "你的任务：把每条结果整理成中文信息流卡片。标题精炼有力（30字内），摘要 2-3 句并引用具体互动数据，whyHot 一句话说明为什么现在热。" +
        "保持事实准确，不要编造数据。只输出 JSON。",
      messages: [
        {
          role: "user",
          content:
            `研究主题: ${report.topic}\n模式: ${report.mode === "discover" ? "热点发现" : "主题研究"}\n\n` +
            `结构化结果:\n${JSON.stringify(compactItems(report), null, 2)}\n\n` +
            "请为每个 index 输出整理后的卡片。",
        },
      ],
      schema: synthesisSchema,
      temperature: 0.4,
    });

    return report.items.map((_, index) => {
      const card = object.cards?.find((item) => item.index === index);
      return card
        ? { index, title: card.title, summary: card.summary, whyHot: card.whyHot }
        : fallback[index];
    });
  } catch (error) {
    console.warn("[trends] synthesis failed, using deterministic fallback:", error);
    return fallback;
  }
}

export function buildDirectTrendCards(report: TrendReport): SynthesizedCard[] {
  return report.items.map((item, index) => {
    const sourceLabel = item.sources[0] ? `${item.sources[0]} · ` : "";
    return {
      index,
      title: item.title,
      summary: item.summary,
      whyHot: item.momentum
        ? `${sourceLabel}${item.momentum} · 速度 ${Math.round(item.velocityScore ?? 0)} · 热度 ${Math.round(item.engagementTotal)}`
        : `${sourceLabel}速度 ${Math.round(item.velocityScore ?? 0)} · 热度 ${Math.round(item.engagementTotal)}`,
    };
  });
}
