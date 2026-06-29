// Annotation intent-type auto-detection.
//
// PRD §6.6 requires annotation type recognition. We use a lightweight
// rule-based classifier that inspects keywords and structure. The detected
// type is recorded with `detected_by: 'auto'` and a confidence score so the
// UI can offer corrections.
//
// This is intentionally rule-based (not LLM) for MVP: it's fast, deterministic,
// and offline-capable. An LLM-based detector can be layered on later by
// swapping this function for a call to a small model.

import type { AnnotationIntentType } from "@/lib/dsl/types";

interface DetectionResult {
  type: AnnotationIntentType;
  confidence: number;
}

// Keyword → intent type, ordered by priority (first match wins).
const RULES: Array<{ type: AnnotationIntentType; keywords: RegExp; weight: number }> = [
  // Constraint — hard limits / prohibitions
  { type: "constraint", keywords: /(不允许|不能|不要|不可|禁止|must not|don't|never|不能超过|最多|最少|上限|下限)/i, weight: 0.9 },
  // Goal — desired outcomes
  { type: "goal", keywords: /(目标是|希望|想要|为了|达到|实现|goal:|target:|aim to|in order to)/i, weight: 0.85 },
  // Task — imperative actions
  { type: "task", keywords: /(生成|创建|实现|完成|修改|补充|拆解|分析|生成一下|做一份|整理|生成 prd|生成架构)/i, weight: 0.8 },
  // Question
  { type: "question", keywords: /\?|？|为什么|怎么|如何|是否|能不能|可以吗|what|how|why|whether/i, weight: 0.75 },
  // Idea — speculative suggestions
  { type: "idea", keywords: /(想法|建议|或许|可以尝试|也许|idea:|suggest|maybe|perhaps|might)/i, weight: 0.6 },
];

export function detectIntentType(text: string): DetectionResult {
  const trimmed = text.trim();
  if (!trimmed) return { type: "comment", confidence: 0 };

  for (const rule of RULES) {
    if (rule.keywords.test(trimmed)) {
      return { type: rule.type, confidence: rule.weight };
    }
  }

  // Default: comment (no executable intent detected)
  return { type: "comment", confidence: 0.4 };
}

/** Map display labels for intent types (used by UI). */
export const INTENT_LABELS: Record<AnnotationIntentType, string> = {
  goal: "目标",
  constraint: "约束",
  idea: "想法",
  task: "任务",
  question: "问题",
  comment: "评论",
};

/** Color tokens per intent type (matches tailwind config). */
export const INTENT_COLORS: Record<AnnotationIntentType, string> = {
  goal: "bg-blue-500",
  constraint: "bg-red-500",
  idea: "bg-amber-500",
  task: "bg-emerald-500",
  question: "bg-violet-500",
  comment: "bg-slate-500",
};
