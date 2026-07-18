# Apifox 官方 CLI / Skills 与自研 MCP 对比

日期：2026-07-18

## 结论

建议两者共存、按职责分工：官方 CLI 作为通用 Apifox 能力入口，自研 MCP 保留为 KAZ/API 文档场景的轻量、安全适配层。暂不直接删除或替换 MCP。

官方 CLI 的资源覆盖、版本维护和写入 Schema 校验明显更强；自研 MCP 的优势是 Agent 直接调用结构化工具、返回紧凑、项目切换简单，并可固化“创建后回查、删除 dry-run、真实 ID 校验”等业务安全闭环。

## 安装与实测证据

- 安装前：未安装全局 `apifox-cli`，没有 Apifox Skills。
- 已安装 `apifox-cli@2.2.7`，`apifox --version` 返回 `2.2.7`。
- 官方 CLI 帮助列出项目、接口、Schema、目录、Mock、公共参数、响应组件、鉴权组件、导入导出、测试、分支、MR、Runner、定时任务等能力。
- `apifox cli-schema list` 返回 62 个可校验的写入文件结构。
- 已从 `https://apifox.com` 安装 8 个官方 Skills：`apifox-cli`、`apifox-test-case`、`apifox-test-automation`、`apifox-test-scenario`、`apifox-branch`、`apifox-cli-checkup`、`apifox-import-export`、`apifox-workflow-api-lifecycle`。
- Windows 兼容性：`apifox skill install` 在当前环境报 `spawn npx ENOENT`；直接 PowerShell `npx` 长时间无输出。通过 `cmd /c npx -y skills add https://apifox.com -y` 安装成功。这是官方安装器在本机的兼容性缺口。
- 使用已有 personal token 登录后，官方 CLI 成功读取项目 `8600764`、接口 `489201494` 和目录信息。
- `project get --with endpointFolders` 能正确返回默认模块和“官网 H5”模块的两个“PDP 运营位”目录；`endpoint get 489201494` 能正确返回 `moduleId=8219426`、`folderId=91286171` 及完整接口契约。
- 发现一处输出一致性问题：项目详情的 `statistics.endpointCount` 和模块 `endpointCount` 返回 0，但 `endpoint get/list` 能读到真实接口。因此不能只相信统计摘要，仍需 list/get 回读。

## 能力矩阵

| 维度 | 官方 CLI + Skills | 自研 MCP |
|---|---|---|
| 官方维护与兼容 | 官方发布，CLI 会随产品协议演进 | 依赖逆向/实测，协议变化需要自行维护 |
| Agent 调用方式 | Shell 命令 + JSON 文件；Skills 指导工作流 | MCP 原生结构化参数，无需生成临时命令 |
| 资源覆盖 | 很广：API、Schema、目录、Mock、测试、分支、MR、Runner、CI 等 | 19 个工具，聚焦项目/模块/接口/Schema/目录/导入导出 |
| 目录能力 | 支持多资源类型的 list/create/move/update/delete | 仅 HTTP 接口目录 list/find/create/delete |
| 接口能力 | 完整 get/create/update/delete，提供 `cli-schema` | CRUD + 精简检索；为 Agent 上下文做了裁剪 |
| 写入校验 | 强制推荐 `cli-schema get/validate`，覆盖字段完整 | TypeScript/MCP schema 较轻，复杂字段主要透传 |
| 写后验证 | Skills 要求 get/list 回读，但由调用流程执行 | create folder、create endpoint、delete verify 等已固化回查 |
| 删除安全 | 官方命令能力完整，主要依赖 Skills 提醒和用户确认 | 目录删除提供 dry-run 与受影响接口预览 |
| 分支协作 | AI 分支、pick-to、MR、保护分支规则完整 | 无分支协作能力，默认 branchId=0 |
| 上下文/token 成本 | help/schema/get 输出很大；完整 endpoint schema 输出显著占上下文 | list/search 精简，单个 MCP 调用结果较小 |
| 鉴权 | 登录后凭证保存在 `~/.apifox/config.toml`，也支持命令参数 token | 启动环境变量/参数，不要求另存 CLI 登录态 |
| 批处理/CI | Shell/JSON 文件天然适合脚本、CI 和批量任务 | 更适合交互式 Agent 精准修改，批处理需额外编排 |
| 可扩展性 | 等待官方发布，不能直接修改内部逻辑 | 可快速增加 KAZ 特定校验、回查和返回裁剪 |
| 可观测性 | 结构化 JSON、`agentHints.nextSteps`、退出码、报告体系完整 | 统一 `ApifoxError`，但缺少官方审计/报告生态 |

## 本次目录修复后的定位

自研 MCP 已补齐：

1. `POST /api/v1/api-detail-folders` 的 form-urlencoded 支持。
2. 直接目录查询，空目录可被 list/find 发现。
3. 创建后按 `id/name/moduleId/parentId/type` 回查。
4. MCP 工具 `apifox_create_folder`。
5. 真实 create/list/find/endpoint/delete 集成闭环。
6. 创建接口时显式传 `moduleId`，支持把同一契约复制到目标模块目录。

实测还确认：对现有接口只更新目标模块的 `folderId`，不会改变接口 `moduleId`，会形成跨模块不一致；personal token 又不能调用当前 `/api/v1/api-details/{id}` form 更新端点。因此“跨模块移动已有接口”不能继续宣称为可靠能力。本次采用保留源接口、在目标模块创建等价接口的方式交付。

## 推荐分工

- 优先官方 CLI：新的通用 Apifox 管理能力、分支/MR、测试自动化、Runner/CI、Mock、公共组件、目录改名/移动等。
- 保留自研 MCP：日常 Agent 查询、低 token 的接口/Schema 定位、KAZ 多项目精准修改、目录创建回查、删除 dry-run，以及已验证的官网 H5 接口文档流程。
- 后续迁移方向：逐步把自研 MCP 的底层通用 CRUD 改为调用官方 CLI 或官方公开协议，只保留紧凑返回和安全策略层；每迁移一项都要比较真实返回和写后回查，避免受统计摘要或 CLI 版本差异影响。

## 最终建议

采用“官方 CLI 主通用能力 + 自研 MCP 主精简/安全工作流”的共存方案。后续把自研 MCP 的差异化能力收敛为“业务工作流 + 安全验证”，底层通用 CRUD 可逐步调用官方 CLI。
