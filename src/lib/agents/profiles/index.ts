// Agent registry — three roles for multi-agent orchestration.

import type { AgentProfile } from "@/lib/dsl/types";
import { generalAgent } from "./general";
import { plannerAgent } from "./planner";
import { generatorAgent } from "./generator";
import { reviewerAgent } from "./reviewer";

export const BUILT_IN_AGENTS: AgentProfile[] = [
  generalAgent,
  plannerAgent,
  generatorAgent,
  reviewerAgent,
];

export function getBuiltInAgentByRole(role: string): AgentProfile | undefined {
  return BUILT_IN_AGENTS.find((a) => a.role === role);
}

export function getBuiltInAgentById(id: string): AgentProfile | undefined {
  return BUILT_IN_AGENTS.find((a) => a.id === id);
}
