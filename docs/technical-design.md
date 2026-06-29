# Agent 协作画布 — 技术方案设计

> 版本：v1.0  
> 对应 PRD：`agent-collaboration-canvas-prd.md` v0.2  
> 目标：跑通 `Selection → Annotation → 专属 Agent → Output → 回到 Canvas` 的完整闭环，并打牢底座，便于后续多 Agent 协同、图片生成 / 编辑、工作流编排扩展。

---

## 1. 设计总原则

### 1.1 三层分离原则

整个系统严格遵循三层分离，这是产品不被画布库绑架、可长期演进的根本：

```
┌─────────────────────────────────────────────┐
│  UI 交互层 (tldraw)                          │
│  只负责：无限画布、拖拽、缩放、框选、渲染      │
└──────────────────┬──────────────────────────┘
                   │ Canvas Adapter (双向)
┌──────────────────▼──────────────────────────┐
│  领域模型层 (Canvas DSL)                     │
│  产品自己的数据模型，Agent 唯一消费的上下文    │
│  Object / Region / Relation / Selection      │
│  Annotation / Output / Agent                 │
└──────────────────┬──────────────────────────┘
                   │ Repository
┌──────────────────▼──────────────────────────┐
│  持久化层 (Prisma + SQLite/PG)              │
│  以 DSL 实体为存储单位，不存 tldraw 原始状态  │
└─────────────────────────────────────────────┘
```

**铁律**：
- Agent Runtime 永远不能 import tldraw 的任何类型。
- 数据库永远不存 tldraw `TLDraw` 原生 `StoreSnapshot`，只存 DSL 实体。
- tldraw 的 `Shape` 类型可以扩展，但必须在 Adapter 层就翻译成 DSL `Object`。

### 1.2 闭环优先原则

第一版的所有取舍都以「跑通核心闭环」为最高优先级。任何无法被闭环消费的能力（哪怕技术上很酷）都不进第一版。

闭环路径：
```
Object/Region
  → Selection (with Snapshot)
  → Annotation (with intent type + persistent flag)
  → 选择专属 Agent
  → Agent Context Builder (Selection + Annotation + Region + Relation + Persistent Constraints)
  → Agent 理解确认 (Understand Preview)
  → Agent Runtime 执行 (LLM + Structured Output)
  → Output (draft)
  → Output Tray
  → Accept / Insert / Relay
  → 回到 Canvas (建立 source relation)
```

### 1.3 可演进原则

底座要稳，但不为未来过度设计。具体体现：
- DSL 类型用 Zod schema 定义，未来扩展字段有标准路径。
- Agent Profile 用配置化数据 + 约定的 Runner 接口，新增 Agent 只加文件不改核心。
- Output Schema 用 JSON Schema 注册表，新增 Output 类型只注册不改运行时。
- 数据库用 Prisma，MVP 用 SQLite，迁移到 PostgreSQL 只改连接串。

---

## 2. 技术栈选型与理由

### 2.1 前端

| 类别 | 选型 | 理由 |
|---|---|---|
| 框架 | Next.js 15 (App Router) | 全栈一体，API Routes 直接做后端，减少部署复杂度 |
| 语言 | TypeScript 5 (strict) | DSL 类型必须严格，Zod + TS 双保险 |
| 画布 | tldraw 2.x | PRD 指定，无限画布 / 框选 / 自定义 Shape 成熟 |
| 状态 | Zustand + Immer | 画布状态频繁更新，Zustand 的细粒度订阅 + Immer 不可变更新 |
| 样式 | Tailwind CSS 4 | 与 shadcn/ui 配套，快速搭出有质感的 UI |
| 组件库 | shadcn/ui | 不锁定版本，源码进项目，便于定制 Agent Dock / Output Tray |
| 表单 | React Hook Form + Zod | Annotation 编辑、Agent 理解修改 |
| 富文本 | TipTap (按需) | Output 长文本预览，MVP 先用 Markdown 渲染 |

### 2.2 后端

| 类别 | 选型 | 理由 |
|---|---|---|
| API | Next.js Route Handlers | 与前端同仓，类型共享，部署简单 |
| ORM | Prisma 5 | 类型安全，迁移工具完善，DSL JSON 字段查询友好 |
| 数据库 | SQLite (dev) / PostgreSQL (prod) | MVP 用 SQLite 零配置，Prisma 切换无痛 |
| 文件存储 | 本地 `./storage` (dev) / S3/R2 (prod) | 用 Storage Service 抽象，迁移只换驱动 |
| 队列 | MVP 不引入，用 in-process async + DB 状态机 | PRD 允许同步执行；避免 BullMQ 引入的运维成本 |
| 校验 | Zod | 与 DSL schema 共享，API 边界统一校验 |

### 2.3 AI 层

| 类别 | 选型 | 理由 |
|---|---|---|
| LLM SDK | Vercel AI SDK 4 | 统一 OpenAI / Anthropic / Gemini 接口，streaming + tool calling |
| Structured Output | `generateObject` + Zod schema | 强类型输出，Output Schema 注册表直接复用 Zod |
| 多模态 | AI SDK 的 `image` content part | 图片局部理解走多模态 LLM |
| 模型 | 默认 `gpt-4o-mini` / `claude-haiku` | MVP 速度优先，可配置切换 |
| Prompt 模板 | 文件化 `src/lib/agents/prompts/*.ts` | 版本管理，A/B 友好 |

---

## 3. 项目结构

```
hb_agent/
├── package.json
├── tsconfig.json
├── next.config.ts
├── tailwind.config.ts
├── postcss.config.mjs
├── prisma/
│   ├── schema.prisma
│   └── migrations/
├── docs/
│   ├── technical-design.md          ← 本文档
│   ├── dsl-spec.md                  ← DSL 完整规范
│   ├── api-spec.md                  ← API 完整规范
│   └── architecture.md              ← 架构图与说明
├── storage/                          ← 本地文件存储 (dev)
│   └── images/
├── public/
└── src/
    ├── app/
    │   ├── layout.tsx
    │   ├── page.tsx                  ← 工作空间入口
    │   ├── canvas/[canvasId]/page.tsx
    │   └── api/
    │       ├── canvases/
    │       │   ├── route.ts          ← POST/GET canvases
    │       │   └── [id]/route.ts     ← GET/PATCH/DELETE one canvas
    │       ├── canvases/[id]/objects/route.ts
    │       ├── objects/[objectId]/route.ts
    │       ├── canvases/[id]/regions/route.ts
    │       ├── regions/[regionId]/route.ts
    │       ├── regions/[regionId]/members/route.ts
    │       ├── canvases/[id]/relations/route.ts
    │       ├── relations/[relationId]/route.ts
    │       ├── canvases/[id]/annotations/route.ts
    │       ├── annotations/[annotationId]/route.ts
    │       ├── annotations/[annotationId]/run/route.ts
    │       ├── agents/route.ts       ← GET agent profiles
    │       ├── agents/[agentId]/route.ts
    │       ├── agent-runs/route.ts   ← POST: create + dispatch
    │       ├── agent-runs/[runId]/route.ts
    │       ├── agent-runs/[runId]/confirm/route.ts  ← POST: confirm understanding
    │       ├── agent-runs/[runId]/cancel/route.ts
    │       ├── canvases/[id]/outputs/route.ts
    │       ├── outputs/[outputId]/route.ts
    │       ├── outputs/[outputId]/insert/route.ts
    │       ├── outputs/[outputId]/relay/route.ts
    │       └── upload/route.ts       ← 图片上传
    ├── components/
    │   ├── canvas/
    │   │   ├── CanvasBoard.tsx       ← tldraw 宿主
    │   │   ├── TldrawAdapter.ts      ← tldraw <-> DSL
    │   │   ├── custom-shapes/
    │   │   │   ├── AnnotationShape.tsx
    │   │   │   ├── OutputShape.tsx
    │   │   │   └── RegionShape.tsx
    │   │   └── toolbar/
    │   ├── annotation/
    │   │   ├── AnnotationPanel.tsx
    │   │   ├── AnnotationCard.tsx
    │   │   ├── AnnotationEditor.tsx
    │   │   └── ImageBboxEditor.tsx
    │   ├── agent/
    │   │   ├── AgentDock.tsx         ← Agent 选择栏
    │   │   ├── AgentCard.tsx
    │   │   ├── UnderstandingPreview.tsx  ← 执行前理解确认
    │   │   ├── RunProgress.tsx
    │   │   └── RunHistory.tsx
    │   ├── output/
    │   │   ├── OutputTray.tsx
    │   │   ├── OutputCard.tsx
    │   │   ├── OutputPreview.tsx
    │   │   └── InsertStrategyPicker.tsx
    │   ├── selection/
    │   │   └── SelectionIndicator.tsx
    │   ├── layout/
    │   │   ├── TopBar.tsx
    │   │   ├── LeftSidebar.tsx       ← Canvas / Region / History
    │   │   └── RightSidebar.tsx      ← Annotation / Agent / Output
    │   └── ui/                       ← shadcn/ui
    ├── lib/
    │   ├── db/
    │   │   ├── client.ts             ← Prisma client singleton
    │   │   └── repositories/
    │   │       ├── canvasRepo.ts
    │   │       ├── objectRepo.ts
    │   │       ├── regionRepo.ts
    │   │       ├── relationRepo.ts
    │   │       ├── annotationRepo.ts
    │   │       ├── selectionRepo.ts
    │   │       ├── agentRepo.ts
    │   │       ├── agentRunRepo.ts
    │   │       └── outputRepo.ts
    │   ├── dsl/                      ← DSL 核心领域层
    │   │   ├── types.ts              ← 全部 TS 类型
    │   │   ├── schemas.ts            ← 全部 Zod schema
    │   │   ├── ids.ts                ← ID 生成 (obj_xxx / ann_xxx ...)
    │   │   ├── factory.ts            ← 实体创建工厂
    │   │   ├── snapshot.ts           ← Selection Snapshot 生成
    │   │   ├── serializer.ts         ← Canvas <-> DSL JSON
    │   │   └── constants.ts          ← 枚举与常量
    │   ├── adapter/                  ← tldraw <-> DSL
    │   │   ├── tldrawToDsl.ts
    │   │   ├── dslToTldraw.ts
    │   │   ├── shape-registry.ts     ← 自定义 shape 注册
    │   │   └── asset-handler.ts      ← 图片资产
    │   ├── context/                  ← Agent Context Builder
    │   │   ├── builder.ts            ← 主入口
    │   │   ├── selection-resolver.ts ← Selection -> Objects/Regions
    │   │   ├── region-expander.ts    ← Region members 展开
    │   │   ├── relation-expander.ts  ← 一跳关系扩展
    │   │   ├── annotation-filter.ts  ← active + persistent 过滤
    │   │   └── agent-filter.ts       ← 按 Agent Profile 过滤
    │   ├── agents/                   ← Agent Runtime
    │   │   ├── types.ts              ← AgentRunner 接口
    │   │   ├── registry.ts           ← Agent 注册表
    │   │   ├── runner.ts             ← 通用执行流程
    │   │   ├── understanding.ts      ← 执行前理解生成
    │   │   ├── profiles/
    │   │   │   ├── product.ts
    │   │   │   ├── architecture.ts
    │   │   │   └── review.ts
    │   │   ├── prompts/
    │   │   │   ├── product.ts
    │   │   │   ├── architecture.ts
    │   │   │   └── review.ts
    │   │   └── schemas/              ← Output Zod schemas
    │   │       ├── requirement-spec.ts
    │   │       ├── architecture.ts
    │   │       ├── risk-list.ts
    │   │       └── index.ts          ← Output Schema Registry
    │   ├── llm/
    │   │   ├── client.ts             ← AI SDK 封装
    │   │   └── models.ts             ← 模型配置
    │   ├── storage/
    │   │   └── fileStorage.ts        ← 文件存储抽象
    │   └── utils/
    │       ├── crypto.ts
    │       ├── time.ts
    │       └── id.ts
    ├── stores/                       ← Zustand client stores
    │   ├── canvasStore.ts
    │   ├── selectionStore.ts
    │   ├── annotationStore.ts
    │   ├── agentStore.ts
    │   └── outputStore.ts
    └── types/
        └── api.ts                    ← API 请求/响应类型
```

---

## 4. Canvas DSL 规范

### 4.1 顶层结构

```ts
interface CanvasDSL {
  id: string            // canvas_xxx
  title: string
  objects: CanvasObject[]
  regions: Region[]
  relations: Relation[]
  annotations: Annotation[]
  selections: SelectionSnapshot[]   // 历史快照
  outputs: Output[]
  agents: AgentProfile[]            // 引用，不在此实例化
  metadata: CanvasMetadata
  version: number                    // 乐观锁
  created_at: string
  updated_at: string
}
```

### 4.2 Object

```ts
type ObjectType = 'text' | 'image' | 'diagram_node' | 'code' | 'file' | 'output' | 'shape'

interface CanvasObject {
  id: string                    // obj_xxx
  canvas_id: string
  type: ObjectType
  title: string
  content: ObjectContent        // 按 type 不同
  position: Position            // { x, y, width, height, rotation? }
  style?: ObjectStyle
  metadata: ObjectMetadata      // { created_by, source_output_id?, ... }
  created_at: string
  updated_at: string
}

type ObjectContent =
  | { kind: 'text'; text: string; format?: 'plain' | 'markdown' }
  | { kind: 'image'; url: string; width: number; height: number; bbox?: BBox }
  | { kind: 'code'; language: string; code: string }
  | { kind: 'diagram_node'; node_type: string; props: Record<string, unknown> }
  | { kind: 'file'; filename: string; url: string; mime: string; size: number }
  | { kind: 'output'; output_id: string; rendered: RenderedOutput }
  | { kind: 'shape'; shape_type: 'rect' | 'ellipse' | 'line'; props: Record<string, unknown> }
```

### 4.3 Region

```ts
interface Region {
  id: string                    // region_xxx
  canvas_id: string
  title: string
  member_object_ids: string[]
  member_region_ids: string[]   // 支持嵌套
  position: Position
  style?: RegionStyle           // 背景色 / 边框
  metadata: { status: 'draft' | 'active' | 'archived'; [k: string]: unknown }
  created_at: string
  updated_at: string
}
```

### 4.4 Relation

```ts
type RelationType =
  | 'connects_to' | 'depends_on' | 'contains' | 'references'
  | 'generates' | 'modifies' | 'conflicts_with' | 'derived_from'

interface Relation {
  id: string                    // rel_xxx
  canvas_id: string
  from_object_id: string
  to_object_id: string
  type: RelationType
  label?: string
  metadata?: Record<string, unknown>
  created_at: string
}
```

### 4.5 Selection (含 Snapshot)

**关键设计**：Selection 必须生成快照，避免 Agent 执行过程中上下文漂移。

```ts
interface SelectionSnapshot {
  id: string                    // sel_xxx
  canvas_id: string
  object_ids: string[]
  region_ids: string[]
  annotation_ids: string[]      // 当时关联的批注
  image_regions: ImageRegionRef[]   // 图片局部选区
  // 快照字段：执行时 freeze
  snapshot: {
    objects: CanvasObject[]     // 完整副本
    regions: Region[]
    relations: Relation[]       // 与本选区相关的关系
    annotations: Annotation[]
  }
  created_at: string
}

interface ImageRegionRef {
  object_id: string             // 图片对象 id
  bbox: BBox                    // { x, y, width, height }
}
```

### 4.6 Annotation

```ts
type AnnotationIntentType =
  | 'goal' | 'constraint' | 'idea' | 'task' | 'question' | 'comment'

type AnnotationStatus =
  | 'pending' | 'running' | 'done' | 'ignored' | 'failed'

type AnnotationTargetScope =
  | 'object' | 'region' | 'selection' | 'image_region' | 'canvas'

interface Annotation {
  id: string                    // ann_xxx
  canvas_id: string
  target: {
    scope: AnnotationTargetScope
    ids: string[]               // object_id / region_id / selection_id
    anchor?: AnnotationAnchor   // 图片 bbox / 文本范围
  }
  intent: {
    type: AnnotationIntentType
    text: string
    detected_by?: 'user' | 'auto'   // 类型识别来源
    confidence?: number             // 自动识别置信度
  }
  status: AnnotationStatus
  persistent: boolean           // true = 持久约束 / 上下文
  created_by: string
  resolved_by_agent_run_id?: string
  metadata?: Record<string, unknown>
  created_at: string
  updated_at: string
}

type AnnotationAnchor =
  | { type: 'whole'; value: null }
  | { type: 'bbox'; value: BBox }
  | { type: 'text_range'; value: { start: number; end: number } }
```

### 4.7 Output

```ts
type OutputType =
  | 'requirement_spec' | 'user_story_list' | 'user_flow' | 'gap_analysis'
  | 'architecture' | 'module_breakdown' | 'dependency_map'
  | 'risk_list' | 'contradiction_list' | 'missing_case_list' | 'review_report'
  | 'tradeoff_analysis'

type OutputStatus = 'draft' | 'accepted' | 'rejected' | 'inserted' | 'superseded'

interface Output {
  id: string                    // out_xxx
  canvas_id: string
  agent_run_id: string
  source: {
    selection_id: string
    annotation_id?: string
    agent_id: string
    context_ref_ids: string[]   // 用到的 context 摘要
  }
  type: OutputType
  title: string
  content: OutputContent        // 按 type 不同，由 schema registry 校验
  status: OutputStatus
  parent_output_id?: string     // 版本分支
  relations_generated?: string[]   // 插入时自动生成的 relation ids
  metadata?: Record<string, unknown>
  created_at: string
  updated_at: string
}

interface OutputContent {
  summary: string               // 一句话摘要
  body: Record<string, unknown>   // 结构化 body，按 OutputType schema
  markdown: string              // 渲染好的 markdown，便于预览
  suggested_relations?: SuggestedRelation[]
  suggested_annotations?: SuggestedAnnotation[]
}
```

### 4.8 Agent Profile

```ts
type AgentRole = 'product' | 'architecture' | 'review' | 'design' | 'writing' | 'research'

interface AgentProfile {
  id: string                    // agent_xxx
  name: string
  role: AgentRole
  description: string
  capabilities: string[]        // generate_architecture / review_architecture ...
  input_types: ObjectType[]
  output_types: OutputType[]
  default_actions: string[]
  system_prompt: string         // 从 prompts/ 加载
  output_schema_id: string      // 在 schema registry 注册
  model: string                 // 默认模型
  temperature?: number
  metadata?: Record<string, unknown>
}
```

### 4.9 Agent Run

```ts
type AgentRunStatus =
  | 'pending'           // 等待用户确认理解
  | 'confirmed'         // 用户已确认，准备执行
  | 'running'           // 执行中
  | 'succeeded'
  | 'failed'
  | 'cancelled'

interface AgentRun {
  id: string                    // run_xxx
  canvas_id: string
  agent_id: string
  selection_id: string
  annotation_id?: string
  understanding?: AgentUnderstanding   // 执行前理解
  context_summary?: AgentContextSummary
  status: AgentRunStatus
  progress?: RunProgressEntry[]
  output_id?: string            // 成功后生成的 output
  error?: string
  started_at?: string
  finished_at?: string
  created_at: string
  updated_at: string
}

interface AgentUnderstanding {
  task: string
  goal: string
  constraints: string[]
  used_context: { kind: string; id: string; label: string }[]
  expected_output: string[]
  model_generated_at: string
}

interface AgentContextSummary {
  object_count: number
  region_count: number
  annotation_count: number
  relation_count: number
  persistent_constraints: string[]
  token_estimate: number
}

interface RunProgressEntry {
  step: string                  // '读取上下文' / '分析目标与约束' / ...
  status: 'pending' | 'running' | 'done' | 'failed'
  started_at: string
  finished_at?: string
}
```

---

## 5. 数据库设计 (Prisma)

数据库表与 DSL 实体一一对应。JSON 字段用 `Json` 类型，由 Zod 在应用层校验。

```prisma
// prisma/schema.prisma
datasource db {
  provider = "sqlite"
  url      = "file:./dev.db"
}

generator client {
  provider = "prisma-client-js"
}

model Canvas {
  id        String   @id @default(cuid())
  title     String
  ownerId   String   @default("user_local")
  version   Int      @default(1)
  metadata  Json?
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  objects       CanvasObject[]
  regions       Region[]
  relations     Relation[]
  annotations   Annotation[]
  selections    SelectionSnapshot[]
  outputs       Output[]
  agentRuns     AgentRun[]
}

model CanvasObject {
  id          String   @id @default(cuid())
  canvasId    String
  canvas      Canvas   @relation(fields: [canvasId], references: [id], onDelete: Cascade)
  type        String
  title       String
  content     Json
  position    Json
  style       Json?
  metadata    Json     @default("{}")
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  @@index([canvasId])
}

model Region {
  id              String   @id @default(cuid())
  canvasId        String
  canvas          Canvas   @relation(fields: [canvasId], references: [id], onDelete: Cascade)
  title           String
  memberObjectIds Json     @default("[]")
  memberRegionIds Json     @default("[]")
  position        Json
  style           Json?
  metadata        Json     @default("{}")
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt

  @@index([canvasId])
}

model Relation {
  id            String   @id @default(cuid())
  canvasId      String
  canvas        Canvas   @relation(fields: [canvasId], references: [id], onDelete: Cascade)
  fromObjectId  String
  toObjectId    String
  type          String
  label         String?
  metadata      Json     @default("{}")
  createdAt     DateTime @default(now())

  @@index([canvasId])
  @@index([fromObjectId])
  @@index([toObjectId])
}

model Annotation {
  id          String   @id @default(cuid())
  canvasId    String
  canvas      Canvas   @relation(fields: [canvasId], references: [id], onDelete: Cascade)
  target      Json
  intent      Json
  status      String   @default("pending")
  persistent  Boolean  @default(false)
  createdBy   String   @default("user_local")
  resolvedByAgentRunId String?
  metadata    Json     @default("{}")
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  @@index([canvasId])
  @@index([status])
}

model SelectionSnapshot {
  id          String   @id @default(cuid())
  canvasId    String
  canvas      Canvas   @relation(fields: [canvasId], references: [id], onDelete: Cascade)
  objectIds   Json     @default("[]")
  regionIds   Json     @default("[]")
  annotationIds Json   @default("[]")
  imageRegions Json    @default("[]")
  snapshot    Json     // 完整快照，永不修改
  createdAt   DateTime @default(now())

  @@index([canvasId])
}

model AgentProfile {
  id            String   @id @default(cuid())
  name          String
  role          String
  description   String
  capabilities  Json     @default("[]")
  inputTypes    Json     @default("[]")
  outputTypes   Json     @default("[]")
  defaultActions Json    @default("[]")
  systemPrompt  String
  outputSchemaId String
  model         String   @default("gpt-4o-mini")
  temperature   Float    @default(0.7)
  metadata      Json     @default("{}")
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt

  @@unique([role])
}

model AgentRun {
  id              String   @id @default(cuid())
  canvasId        String
  canvas          Canvas   @relation(fields: [canvasId], references: [id], onDelete: Cascade)
  agentId         String
  selectionId     String
  annotationId    String?
  understanding   Json?
  contextSummary  Json?
  status          String   @default("pending")
  progress        Json     @default("[]")
  outputId        String?
  error           String?
  startedAt       DateTime?
  finishedAt      DateTime?
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt

  @@index([canvasId])
  @@index([agentId])
  @@index([status])
}

model Output {
  id                  String   @id @default(cuid())
  canvasId            String
  canvas              Canvas   @relation(fields: [canvasId], references: [id], onDelete: Cascade)
  agentRunId          String
  source              Json
  type                String
  title               String
  content             Json
  status              String   @default("draft")
  parentOutputId      String?
  relationsGenerated  Json     @default("[]")
  metadata            Json     @default("{}")
  createdAt           DateTime @default(now())
  updatedAt           DateTime @updatedAt

  @@index([canvasId])
  @@index([agentRunId])
  @@index([status])
}
```

---

## 6. API 设计

REST 风格，资源与 DSL 实体对应。所有响应统一信封：

```ts
type ApiResponse<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } }
```

### 6.1 Canvas

| Method | Path | 说明 |
|---|---|---|
| POST | `/api/canvases` | 创建画布 |
| GET | `/api/canvases` | 列出画布 |
| GET | `/api/canvases/:id` | 获取画布（含全部 DSL 实体，供前端初始化） |
| PATCH | `/api/canvases/:id` | 更新标题 / metadata |
| DELETE | `/api/canvases/:id` | 删除画布 |

### 6.2 Object

| Method | Path | 说明 |
|---|---|---|
| POST | `/api/canvases/:id/objects` | 创建 object |
| PATCH | `/api/objects/:objectId` | 更新（支持位置 / 内容 / 标题部分更新） |
| DELETE | `/api/objects/:objectId` | 删除 |

### 6.3 Region

| Method | Path | 说明 |
|---|---|---|
| POST | `/api/canvases/:id/regions` | 创建 region |
| PATCH | `/api/regions/:regionId` | 更新 |
| POST | `/api/regions/:regionId/members` | 添加成员 `{ objectIds, regionIds }` |
| DELETE | `/api/regions/:regionId/members` | 移除成员 |
| DELETE | `/api/regions/:regionId` | 删除 |

### 6.4 Relation

| Method | Path | 说明 |
|---|---|---|
| POST | `/api/canvases/:id/relations` | 创建 |
| PATCH | `/api/relations/:relationId` | 更新类型 / label |
| DELETE | `/api/relations/:relationId` | 删除 |

### 6.5 Annotation

| Method | Path | 说明 |
|---|---|---|
| POST | `/api/canvases/:id/annotations` | 创建（服务端自动识别 intent type） |
| PATCH | `/api/annotations/:annotationId` | 更新文本 / persistent / status |
| POST | `/api/annotations/:annotationId/run` | 用批注触发 Agent：body 含 `agentId`，自动构建 Selection 并发起 AgentRun |
| DELETE | `/api/annotations/:annotationId` | 删除 |

### 6.6 Agent

| Method | Path | 说明 |
|---|---|---|
| GET | `/api/agents` | 列出全部 Agent Profile |
| GET | `/api/agents/:agentId` | 获取单个 |

### 6.7 Agent Run

执行流程拆为两阶段，对应 PRD 的「理解确认」：

| Method | Path | 说明 |
|---|---|---|
| POST | `/api/agent-runs` | 创建并生成 Understanding（不执行）。Body：`{ canvasId, agentId, selectionId, annotationId? }`。返回 `status: 'pending'` + understanding |
| POST | `/api/agent-runs/:runId/confirm` | 用户确认理解，进入执行。Body 可带 `understandingOverrides` |
| POST | `/api/agent-runs/:runId/cancel` | 取消 |
| GET | `/api/agent-runs/:runId` | 查询状态 / 进度 / output |

**执行细节**：MVP 用 in-process async，不引入队列。`confirm` 接口立即返回 `status: 'running'`，后台任务更新 DB，前端通过轮询 `/agent-runs/:id` 获取进度。后续可平滑切换到 BullMQ / Inngest。

### 6.8 Output

| Method | Path | 说明 |
|---|---|---|
| GET | `/api/canvases/:id/outputs` | 列出画布的 outputs（支持 `?status=`） |
| GET | `/api/outputs/:outputId` | 获取单个 |
| PATCH | `/api/outputs/:outputId` | 更新 status（accept / reject） |
| POST | `/api/outputs/:outputId/insert` | 插入画布。Body：`{ strategy: 'branch' \| 'replace' \| 'region', targetObjectId?, targetRegionId? }`。返回新建的 object + relations |
| POST | `/api/outputs/:outputId/relay` | 接力给另一个 Agent。Body：`{ agentId, annotationText? }` |

### 6.9 Upload

| Method | Path | 说明 |
|---|---|---|
| POST | `/api/upload` | 上传图片，返回 `{ url, width, height }` |

---

## 7. Agent Context Builder 设计

这是技术难点 #1。Builder 必须把可视化上下文稳定转成 Agent 可执行上下文。

### 7.1 输入输出

```ts
interface BuildContextInput {
  canvasId: string
  selectionId: string
  annotationId?: string
  agentId: string
}

interface BuiltContext {
  agent_id: string
  task: {
    action: string                  // 来自 annotation.intent + agent.default_actions 推断
    instruction: string             // annotation.intent.text
  }
  selection: {
    objects: CanvasObject[]
    regions: Region[]
    image_regions: ImageRegionRef[]
  }
  active_annotations: Annotation[]  // 选中对象上的 active 批注
  persistent_constraints: Annotation[]   // 全画布 persistent=true 的约束
  relations: Relation[]             // 选中对象一跳关系
  output_schema: OutputSchemaDef
  token_estimate: number
}
```

### 7.2 组装规则（对应 PRD 7.8）

1. **Selection 优先**：用户选中的内容永远是核心。
2. **Region 补充**：如果 Selection 属于某个 Region，则读取该 Region 相关内容。
3. **Relation 扩展**：读取选中对象的一跳关系（`from` 或 `to` 任一端在选中集合内）。
4. **Persistent Annotation 注入**：持久约束必须参与任务（全画布范围，不限于 Region）。
5. **Agent Profile 过滤**：不同 Agent 读取不同上下文 — 例如 Review Agent 也会读取历史 Output，Product Agent 不会。

### 7.3 伪代码

```ts
async function buildAgentContext(input: BuildContextInput): Promise<BuiltContext> {
  const [agent, selection] = await Promise.all([
    agentRepo.getById(input.agentId),
    selectionRepo.getByIdWithSnapshot(input.selectionId),
  ])
  if (!agent || !selection) throw new ContextBuildError(...)

  const selectedObjectIds = new Set(selection.object_ids)
  const selectedRegionIds = new Set(selection.region_ids)

  // 1. Selection 优先：直接从 snapshot 取（防漂移）
  const selectedObjects = selection.snapshot.objects.filter(o => selectedObjectIds.has(o.id))
  const selectedRegions = selection.snapshot.regions.filter(r => selectedRegionIds.has(r.id))

  // 2. Region 补充：选中对象所属的 Region 的其他成员
  const regionsContainingSelected = selectedRegions.length
    ? selectedRegions
    : await regionRepo.findRegionsContainingAny(input.canvasId, [...selectedObjectIds])
  const expandedMemberIds = new Set<string>()
  for (const r of regionsContainingSelected) {
    for (const oid of r.member_object_ids) {
      if (!selectedObjectIds.has(oid)) expandedMemberIds.add(oid)
    }
  }
  const expandedObjects = expandedMemberIds.size
    ? await objectRepo.getByIds([...expandedMemberIds])
    : []

  // 3. Relation 扩展：一跳关系
  const allObjectIds = [...selectedObjectIds, ...expandedMemberIds]
  const relations = await relationRepo.findRelationsTouchingObjects(input.canvasId, allObjectIds)

  // 4. Persistent Annotation 注入：全画布 persistent=true
  const persistentConstraints = await annotationRepo.findPersistentByCanvas(input.canvasId)

  // 5. Active annotations：选中对象上的 active 批注（含本次触发的）
  const activeAnnotations = await annotationRepo.findActiveByTargets(
    input.canvasId,
    allObjectIds,
    selection.region_ids,
  )

  // 6. Agent Profile 过滤
  const filtered = filterContextForAgent({
    agent,
    selectedObjects,
    expandedObjects,
    selectedRegions,
    activeAnnotations,
    persistentConstraints,
    relations,
  })

  // 7. 推断 task action
  const action = inferAction(agent, selection, input.annotationId ? activeAnnotations.find(a => a.id === input.annotationId) : undefined)

  // 8. 加载 output schema
  const outputSchema = outputSchemaRegistry.get(agent.output_schema_id)

  return {
    agent_id: agent.id,
    task: { action, instruction: input.annotation?.intent.text ?? '' },
    selection: { objects: filtered.objects, regions: filtered.regions, image_regions: selection.image_regions },
    active_annotations: filtered.active_annotations,
    persistent_constraints: filtered.persistent_constraints,
    relations: filtered.relations,
    output_schema: outputSchema.def,
    token_estimate: estimateTokens(filtered),
  }
}
```

### 7.4 Token 预算

- 每个 Agent Profile 配 `max_context_tokens`（默认 8000）。
- 超预算时按优先级裁剪：`expandedObjects` → `relations` → `active_annotations`（保留 persistent）。
- 永远保留：`selectedObjects` + `persistentConstraints` + 触发批注本身。

---

## 8. Agent Runtime 设计

### 8.1 接口

```ts
interface AgentRunner {
  profile: AgentProfile
  buildUnderstanding(ctx: BuiltContext, annotation?: Annotation): Promise<AgentUnderstanding>
  execute(runId: string, ctx: BuiltContext, understanding: AgentUnderstanding): Promise<OutputContent>
}
```

### 8.2 通用执行流程

```
1. buildAgentContext()
2. runner.buildUnderstanding(ctx, annotation)
   → 用 LLM 生成 task/goal/constraints/used_context/expected_output
   → 写入 AgentRun.understanding, status = 'pending'
3. 等待用户 confirm
4. runner.execute(runId, ctx, understanding)
   → progress: 读取上下文 → 分析目标与约束 → 生成方案 → 结构化输出
   → 调 LLM generateObject({ schema: outputSchema, system: profile.systemPrompt, messages })
   → 生成 OutputContent (summary + body + markdown + suggested_relations)
   → 创建 Output (status: 'draft')
   → 更新 AgentRun.status = 'succeeded', output_id = ...
5. 失败：status = 'failed', error = ...
```

### 8.3 Understanding 生成

用一个轻量 LLM 调用（cheap model），输入是 context summary + annotation，输出 JSON：

```ts
const understandingSchema = z.object({
  task: z.string().describe('一句话描述 Agent 即将执行的任务'),
  goal: z.string().describe('任务目标'),
  constraints: z.array(z.string()).describe('识别出的约束'),
  used_context: z.array(z.object({
    kind: z.enum(['object', 'region', 'annotation', 'relation']),
    id: z.string(),
    label: z.string(),
  })),
  expected_output: z.array(z.string()).describe('预期输出的组成部分'),
})
```

### 8.4 Output Schema Registry

```ts
// src/lib/agents/schemas/index.ts
const registry = new Map<string, { def: OutputSchemaDef; zod: z.ZodType }>()

export function registerOutputSchema(def: OutputSchemaDef, zod: z.ZodType) {
  registry.set(def.id, { def, zod })
}

export function getSchema(id: string) {
  const entry = registry.get(id)
  if (!entry) throw new Error(`Output schema not found: ${id}`)
  return entry
}
```

每个 OutputType 注册自己的 Zod schema，Agent 执行时用 `generateObject({ schema: getSchema(profile.output_schema_id).zod })`。

---

## 9. Canvas Adapter 设计（tldraw <-> DSL）

### 9.1 职责边界

- tldraw 是 UI 交互层，只负责渲染和用户操作。
- DSL 是领域模型层，是存储和 Agent 消费的唯一来源。
- Adapter 双向同步，但 **DSL 是 source of truth**：tldraw 的所有 shape 都从 DSL 派生。

### 9.2 自定义 Shape 映射

| DSL Object type | tldraw Shape |
|---|---|
| `text` | `text` (内置) |
| `image` | `asset` (内置) + 自定义 wrapper |
| `code` | `code` (自定义) |
| `diagram_node` | `diagram_node` (自定义) |
| `file` | `file` (自定义) |
| `output` | `output` (自定义，渲染 Output 卡片) |
| `shape` | `draw` / `rectangle` / `ellipse` (内置) |

自定义 Shape 用 tldraw 的 `BaseBoxShapeUtil`，props 中存 `dslObjectId`，渲染时从 DSL store 拿数据。

### 9.3 同步策略

- **DSL → tldraw**：DSL 变更后，Adapter 计算 diff，调用 `editor.updateShape` / `deleteShape`。
- **tldraw → DSL**：监听 `editor.sideEffects`，把 shape 变更翻译成 DSL patch，发到后端。
- **批注 / Region**：作为 overlay 层渲染，不进入 tldraw shape tree（避免污染画布库），但仍由 DSL 驱动。

### 9.4 图片局部批注

图片 bbox 批注的实现：
- 图片 Object 在 tldraw 中是 asset shape。
- 用户进入「图片批注模式」时，在图片上叠加一个 Konva / 原生 canvas 层画 bbox。
- bbox 数据存到 `Annotation.target.anchor.value`。
- 渲染时在图片 shape 上叠加一个半透明矩形 + 边框，点击可编辑。

MVP 不用 Konva，用绝对定位的 div 即可，tldraw 已支持 camera 变换。

---

## 10. Selection Snapshot 策略

**关键决策（PRD 待确认问题 #4）**：Selection Snapshot **永久保存**，只要对应的 AgentRun 存在就不删除。

理由：
- Output 的 source 必须可追溯，任何时候点击 Output 都能还原「当时选了什么」。
- 用户可能在数天后回看，snapshot 是唯一可信来源。
- 存储成本可接受（JSON 字段，SQLite 单机够用）。

清理策略：
- Canvas 删除时级联删除 snapshot。
- 长期未来可加「归档」机制，把超过 N 天的 snapshot 压缩或移到冷存储。

---

## 11. 持久批注范围

**关键决策（PRD 待确认问题 #5）**：持久批注 **全画布生效**，不限于 Region。

理由：
- 用户写「不允许增加数据库」时，意图是整个项目约束，不是某个 Region。
- Region 内生效会让用户困惑（移出 Region 就失效？）。
- Context Builder 第 4 步直接 `findPersistentByCanvas` 即可，实现简单。

后续可扩展：persistent 批注上加 `scope: 'canvas' | 'region'` 字段，Region scope 时只在 Region 内注入。MVP 只做 canvas scope。

---

## 12. MVP 范围决策（回答 PRD 第 16 节待确认问题）

| 问题 | 决策 | 理由 |
|---|---|---|
| 1. 主画布用 tldraw？ | ✅ 是 | PRD 推荐，成熟稳定 |
| 2. 引入 React Flow？ | ❌ MVP 不引入 | 用基础节点 + Relation 表达，避免双画布库复杂度 |
| 3. Output Schema 校验多严格？ | 严格 — Zod + generateObject | 这是「专属 Agent 不退化为通用 Chat」的根本保障 |
| 4. Selection Snapshot 永久保存？ | ✅ 永久 | 见第 10 节 |
| 5. 持久批注全画布生效？ | ✅ 全画布 | 见第 11 节 |
| 6. 第一版优先验证哪个场景？ | 需求生成 + 架构设计 | 这两个最能体现「可视化上下文 + 专属 Agent」价值 |
| 7. Agent 同步还是异步？ | 假异步 — 接口立即返回，DB 轮询 | UX 友好，未来无痛切真队列 |
| 8. Output 插入支持替换？ | ✅ 支持分支 + 替换 + Region | 实现成本接近，多给用户选择 |
| 9. 图片生成进 MVP？ | ❌ 放到 Phase 6 | MVP 优先闭环，图片理解先做 |
| 10. 图片局部编辑进 MVP？ | ❌ 明确不进 | 见 PRD 第 13.1 节 |

---

## 13. 实施阶段（长任务拆分）

| Phase | 目标 | 关键交付 |
|---|---|---|
| **Phase 0** | 项目初始化 + 设计文档 | Next.js 项目、Tailwind、Prisma、tldraw、shadcn/ui 装好；本设计文档 |
| **Phase 1** | DSL 核心层 | `src/lib/dsl/*` 全部类型 + Zod schema + 工厂 + 序列化器 |
| **Phase 2** | 持久化层 | Prisma schema + 全部 Repository + 迁移脚本 + seed 数据 |
| **Phase 3** | API 层 | 全部 Route Handler + Zod 校验 + 统一错误处理 |
| **Phase 4** | Canvas UI + Adapter | tldraw 集成 + 自定义 Shape + 双向同步 + 基础工具栏 |
| **Phase 5** | Annotation 系统 | 全部入口 + 类型自动识别 + 状态流转 + 持久约束 + UI 面板 |
| **Phase 6** | Agent 模块 | 3 个 Profile + Context Builder + Understanding + Runner + Schema Registry |
| **Phase 7** | Output 系统 | Output Tray + 插入策略 + source relation + Agent 接力 |
| **Phase 8** | 端到端串联 + 文档 | 完整闭环走通 + README + API 文档 + demo 数据 |

---

## 14. 关键风险与对策

| 风险 | 对策 |
|---|---|
| tldraw state 与 DSL 不同步 | DSL 是 single source of truth；Adapter 单向写入 DSL，tldraw 从 DSL 派生 |
| LLM 输出不符 schema | 用 `generateObject` + Zod 严格校验；失败时记录原始输出到 `metadata.raw_llm_response`，状态置 `failed` |
| Snapshot 占用存储过大 | MVP 可接受；未来加压缩 / 归档 |
| Agent 执行黑盒 | Understanding 前置 + Progress 高层步骤 + Output 含 `used_context` |
| 画布污染 | Output 默认进 Tray；插入默认分支策略 |
| 上下文漂移 | Snapshot 在 AgentRun 创建时冻结；Context Builder 从 snapshot 读，不重新查当前 DB |

---

## 15. 不在本方案范围内（明确不做）

- 多人实时协作（未来 CRDT）
- 完整版本树（MVP 只做 parent_output_id 单链）
- 高级图片编辑 / Inpainting
- 视频批注
- 自动 Agent 编排
- 插件市场 / 自定义 Agent 创建器
- 复杂工作流引擎
- 用户系统 / 权限（MVP 单用户 `user_local`）

这些能力在 DSL 和数据模型上都预留了扩展点（如 `metadata` 字段、`AgentProfile.role` 枚举），未来加不会伤筋动骨。
