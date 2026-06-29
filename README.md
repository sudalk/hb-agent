# Agent 协作画布 (Agent Collaboration Canvas)

> 通过 Canvas DSL 组织上下文，通过 Annotation 表达意图，通过专属 Agent 执行任务，将 Output 沉淀回画布的协作工作空间。

基于 [PRD v0.2](docs/technical-design.md) 实现，第一版跑通核心闭环：

```
Object / Region → Selection → Annotation → 专属 Agent → Output → 回到 Canvas
```

---

## 快速开始

### 1. 安装依赖

```bash
pnpm install
```

### 2. 配置环境变量

```bash
cp .env.example .env
# 编辑 .env，设置 OPENAI_API_KEY 或 ANTHROPIC_API_KEY
# 如果不设置，LLM 调用会进入 stub 模式（返回占位数据，可跑通完整流程但不产生真实内容）
```

### 3. 初始化数据库

```bash
pnpm db:setup
# 等价于: prisma generate && prisma migrate dev && prisma db seed
```

这会：
- 生成 Prisma Client
- 创建 SQLite 数据库 (`prisma/dev.db`)
- 种子 3 个专属 Agent (Product / Architecture / Review)
- 创建 demo 画布

### 4. 启动开发服务器

```bash
pnpm dev
```

打开 http://localhost:3000 会自动跳转到 demo 画布。

---

## 使用流程

### 完整闭环演示

1. **创建内容**：在左侧工具栏点击「+ 文本卡片」添加对象到画布
2. **选中内容**：在画布上点选对象（tldraw 原生交互）
3. **添加批注**：在右侧「批注」面板写下意图，例如：
   - `生成这个模块的高并发架构，但不要引入太多组件`（自动识别为 constraint）
   - `把这些整理成一份 PRD`（自动识别为 task）
   - `不允许增加数据库`（自动识别为 constraint）
4. **选择专属 Agent**：在底部 Agent Dock 选择 Product / Architecture / Review
5. **确认理解**：Agent 会先展示对任务的理解（task / goal / constraints / used_context / expected_output），用户可修改后确认
6. **查看进度**：高层步骤进度（读取上下文 → 分析 → 生成方案 → 结构化输出 → 完成）
7. **Output 沉淀**：产出进入右侧 Output Tray
8. **插入画布**：点击「插入画布 (分支)」将 Output 作为新对象放回画布，并建立 `derived_from` 关系
9. **Agent 接力**：在 Output 卡片选择另一个 Agent 接力（Product → Architecture → Review）

### API 测试

所有 API 都有统一的 `{ ok, data } | { ok: false, error }` 信封。例如：

```bash
# 列出 Agent
curl http://localhost:3000/api/agents

# 获取画布完整 DSL
curl http://localhost:3000/api/canvases/demo

# 创建对象
curl -X POST http://localhost:3000/api/canvases/demo/objects \
  -H "Content-Type: application/json" \
  -d '{"type":"text","title":"支付模块","content":{"kind":"text","text":"支付模块负责处理订单支付"},"position":{"x":100,"y":100,"width":280,"height":160}}'

# 创建批注（自动识别 intent type）
curl -X POST http://localhost:3000/api/canvases/demo/annotations \
  -H "Content-Type: application/json" \
  -d '{"target":{"scope":"object","ids":["obj_xxx"]},"text":"生成高并发架构，但不要引入太多组件"}'
```

完整 API 规范见 [`docs/technical-design.md`](docs/technical-design.md) §6。

---

## 架构总览

```
┌─────────────────────────────────────────────────┐
│  UI 交互层 (tldraw + React)                      │
│  只负责：无限画布、拖拽、缩放、框选、渲染         │
└──────────────────┬──────────────────────────────┘
                   │ Canvas Adapter (双向)
┌──────────────────▼──────────────────────────────┐
│  领域模型层 (Canvas DSL)                         │
│  产品自己的数据模型，Agent 唯一消费的上下文       │
│  Object / Region / Relation / Selection          │
│  Annotation / Output / Agent                     │
└──────────────────┬──────────────────────────────┘
                   │ Repository (Prisma)
┌──────────────────▼──────────────────────────────┐
│  持久化层 (SQLite / PostgreSQL)                  │
│  以 DSL 实体为存储单位，不存 tldraw 原始状态     │
└─────────────────────────────────────────────────┘
```

**铁律**：
- Agent Runtime 永远不能 import tldraw 的任何类型
- 数据库永远不存 tldraw 原生 `StoreSnapshot`，只存 DSL 实体
- tldraw 的 `Shape` 类型扩展在 Adapter 层就翻译成 DSL `Object`

---

## 核心概念

| 概念 | 说明 |
|---|---|
| **Canvas DSL** | 画布状态的结构化表达，Agent 理解上下文的唯一来源 |
| **Selection Snapshot** | 选区快照，防止 Agent 执行过程中上下文漂移 |
| **Annotation** | 可执行批注（Goal / Constraint / Idea / Task / Question / Comment），不是普通评论 |
| **Persistent Constraint** | 持久约束，全画布生效，所有 Agent 必须遵守 |
| **Agent Profile** | 专属 Agent 的配置（职责 / 能力 / 输入输出类型 / 系统提示词） |
| **Understanding** | Agent 执行前展示的任务理解，用户确认后才执行 |
| **Output** | Agent 结构化产出，进入 Tray，用户确认后插入画布 |

---

## 专属 Agent

第一版内置 3 个专属 Agent：

| Agent | 职责 | 输出类型 |
|---|---|---|
| **Product Agent** 📋 | 把想法变成需求、补充用户场景、拆用户流程、生成 PRD | requirement_spec / user_story_list / user_flow / gap_analysis |
| **Architecture Agent** 🏗️ | 系统设计、模块拆分、架构优化、技术风险识别 | architecture / module_breakdown / dependency_map / tradeoff_analysis |
| **Review Agent** 🔍 | 找风险、找矛盾、找遗漏、找不一致、提出反例 | risk_list / contradiction_list / missing_case_list / review_report |

每个 Agent 都有：
- 独立的 `system_prompt`（定义角色和工作原则）
- `output_schema_id`（在 Zod schema registry 注册，LLM 用 `generateObject` 严格输出）
- `input_types` / `output_types`（能力边界）
- `default_actions`（默认动作）

---

## 技术栈

| 层 | 选型 |
|---|---|
| 前端 | Next.js 15 (App Router) + React 19 + TypeScript 5 |
| 画布 | tldraw 5.x |
| 状态 | Zustand 5 |
| 样式 | Tailwind CSS 3 + 自建 shadcn-style 组件 |
| 后端 | Next.js Route Handlers |
| ORM | Prisma 5 |
| 数据库 | SQLite (dev) / PostgreSQL (prod) |
| LLM | Vercel AI SDK 4 + @ai-sdk/openai / @ai-sdk/anthropic |
| 校验 | Zod 3（DSL schema + API 边界 + LLM 结构化输出三用） |

---

## 项目结构

```
hb_agent/
├── docs/technical-design.md          完整技术方案
├── prisma/
│   ├── schema.prisma                 数据库 schema
│   └── seed.ts                       Agent 种子数据
└── src/
    ├── app/
    │   ├── canvas/[canvasId]/        工作空间页面
    │   └── api/                      全部 REST API
    ├── components/
    │   ├── canvas/                   tldraw 集成
    │   ├── annotation/               批注面板
    │   ├── agent/                    Agent Dock / Understanding / Progress
    │   ├── output/                   Output Tray
    │   └── ui/                       基础组件
    ├── lib/
    │   ├── dsl/                      DSL 类型 + Zod schema + 工厂 + 序列化
    │   ├── db/                       Prisma + repositories
    │   ├── api/                      响应封装 + API client
    │   ├── context/                  Agent Context Builder
    │   ├── agents/                   Agent profiles + runner + output schemas
    │   ├── llm/                      AI SDK 封装
    │   ├── annotations/              Intent type 检测器
    │   └── storage/                  文件存储
    └── stores/                       Zustand stores
```

---

## MVP 范围

### ✅ 已实现

- **Canvas**：无限画布、文本对象、移动/缩放、DSL 序列化、保存/加载
- **Annotation**：对对象批注、类型自动识别、状态流转、持久约束
- **Agent**：3 个专属 Agent、Profile、Context Builder、执行前理解确认、结构化输出
- **Output**：Output Tray、接受/丢弃、插入画布（分支策略）、来源追踪、Agent 接力
- **DSL**：Object / Region / Relation / Selection / Annotation / Output / Agent 全部实体
- **API**：全部 REST 端点 + Zod 校验 + 统一错误信封

### 🚫 暂不做（PRD 明确排除）

- 多人实时协作
- 完整版本树
- 高级图片编辑 / Inpainting
- 视频批注
- 自动 Agent 编排
- 插件市场 / 自定义 Agent 创建器
- 复杂工作流引擎
- 用户系统 / 权限

---

## 开发命令

```bash
pnpm dev              # 启动开发服务器
pnpm build            # 生产构建
pnpm typecheck        # 类型检查
pnpm lint             # ESLint
pnpm prisma:studio    # Prisma Studio (数据库 GUI)
pnpm prisma:migrate   # 生成迁移
pnpm prisma:seed      # 重新种子
```

---

## 设计决策（对应 PRD §16 待确认问题）

| 问题 | 决策 | 理由 |
|---|---|---|
| 主画布用 tldraw？ | ✅ 是 | PRD 推荐，成熟稳定 |
| 引入 React Flow？ | ❌ 不引入 | 用基础节点 + Relation 表达 |
| Output Schema 多严格？ | 严格 — Zod + generateObject | 防止 Agent 退化为通用 Chat |
| Selection Snapshot 永久保存？ | ✅ 永久 | Output 来源必须可追溯 |
| 持久批注全画布生效？ | ✅ 全画布 | 符合用户直觉 |
| Agent 同步还是异步？ | 假异步 — 接口立即返回，DB 轮询 | UX 友好，未来无痛切真队列 |
| Output 插入支持替换？ | ✅ 分支 + 替换 + Region | 多给用户选择 |
| 图片生成进 MVP？ | ❌ 放到 Phase 6 | MVP 优先闭环 |

---

## License

Private / Internal
