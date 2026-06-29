// DSL ID generation helpers.
// IDs are prefixed (e.g. `obj_abc123`) for human readability and to make
// debugging logs easier. Use cuid for storage-layer PKs, prefixed for DSL.

import { makeId } from "@/lib/utils/cn";
import type { IDPrefix } from "./constants";

/** Generate a prefixed DSL id, e.g. `obj_aB3xY9kLpQrZ`. */
export function genId(prefix: IDPrefix): string {
  return makeId(prefix, 12);
}

export const genCanvasId = () => genId("canvas");
export const genObjectId = () => genId("obj");
export const genRegionId = () => genId("region");
export const genRelationId = () => genId("rel");
export const genAnnotationId = () => genId("ann");
export const genSelectionId = () => genId("sel");
export const genOutputId = () => genId("out");
export const genAgentId = () => genId("agent");
export const genAgentRunId = () => genId("run");
export const genRunStepId = () => genId("step");
