// Selection Snapshot generator.
//
// Snapshots are the anti-context-drift mechanism: when an AgentRun is created,
// we freeze the current state of all selected objects / regions / relations /
// annotations so that even if the user edits the canvas mid-run, the Agent
// still sees exactly what was selected at the moment of dispatch.

import type {
  Annotation,
  CanvasObject,
  Region,
  Relation,
  SelectionSnapshot,
  SelectionSnapshotData,
} from "./types";
import { createSelectionSnapshot } from "./factory";

export interface BuildSnapshotInput {
  canvasId: string;
  objectIds: string[];
  regionIds?: string[];
  annotationIds?: string[];
  imageRegions?: SelectionSnapshot["image_regions"];
  // Live collections (current canvas state)
  objects: CanvasObject[];
  regions: Region[];
  relations: Relation[];
  annotations: Annotation[];
}

/**
 * Build a SelectionSnapshot from the current canvas state.
 *
 * The snapshot includes:
 *  - All directly selected objects/regions/annotations
 *  - All relations touching any selected object (one-hop)
 *  - All annotations targeting any selected entity (active + persistent)
 *
 * The frozen data is a deep copy; later canvas edits do not affect it.
 */
export function buildSelectionSnapshot(input: BuildSnapshotInput): SelectionSnapshot {
  const objectIdSet = new Set(input.objectIds);
  const regionIdSet = new Set(input.regionIds ?? []);

  // 1. Objects: only the selected ones
  const selectedObjects = input.objects.filter((o) => objectIdSet.has(o.id));

  // 2. Regions: only the selected ones (plus regions that contain selected objects,
  //    so the agent has the enclosing context)
  const selectedRegions = input.regions.filter((r) => regionIdSet.has(r.id));
  const containingRegions = input.regions.filter(
    (r) => !regionIdSet.has(r.id) && r.member_object_ids.some((oid) => objectIdSet.has(oid)),
  );
  const allRelevantRegions = [...selectedRegions, ...containingRegions];

  // 3. Relations: any relation whose from/to touches a selected object
  const allObjectIds = new Set<string>(objectIdSet);
  for (const r of containingRegions) {
    for (const oid of r.member_object_ids) allObjectIds.add(oid);
  }
  const selectedRelations = input.relations.filter(
    (r) => allObjectIds.has(r.from_object_id) || allObjectIds.has(r.to_object_id),
  );

  // 4. Annotations: any annotation targeting a selected object/region/selection
  const annotationIdSet = new Set(input.annotationIds ?? []);
  const selectedAnnotations = input.annotations.filter((a) => {
    if (annotationIdSet.has(a.id)) return true;
    if (a.target.scope === "object" && a.target.ids.some((id) => allObjectIds.has(id))) return true;
    if (a.target.scope === "region" && a.target.ids.some((id) => regionIdSet.has(id))) return true;
    // persistent constraints are always included
    if (a.persistent) return true;
    return false;
  });

  const snapshot: SelectionSnapshotData = {
    objects: deepClone(selectedObjects),
    regions: deepClone(allRelevantRegions),
    relations: deepClone(selectedRelations),
    annotations: deepClone(selectedAnnotations),
  };

  return createSelectionSnapshot({
    canvasId: input.canvasId,
    objectIds: input.objectIds,
    regionIds: input.regionIds,
    annotationIds: input.annotationIds,
    imageRegions: input.imageRegions,
    snapshot,
  });
}

function deepClone<T>(value: T): T {
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}
