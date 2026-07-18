# Apifox MCP 目录能力补强设计

日期：2026-07-18

## 目标

为现有 Apifox MCP 增加可用的空目录创建能力，并修复空目录无法被 `list_folders` / `find_folder` 发现的问题。完成后，调用方可以在指定模块创建目录、立即取得真实 `folderId`，再用现有 `update_endpoint` 将接口跨模块移动到该目录。

修复完成后，安装并评估 Apifox 官方 `apifox-cli` 与 `skills`，对比官方能力和当前自研 MCP 的适用边界，但不自动替换现有 MCP 配置。

## 已确认事实

当前 MCP 没有隐藏的 `apifox_create_folder`。历史版本使用的 `POST /api/v1/projects/{projectId}/api-tree-folders` 会对 personal token 返回 302，因此不能恢复旧实现。

Apifox Desktop 2.8.19 的当前目录协议为：

```http
POST /api/v1/api-detail-folders
Authorization: Bearer <personal-token>
X-Apifox-Api-Version: 2024-03-28
X-Project-Id: 8600764
X-Branch-Id: 0
Content-Type: application/x-www-form-urlencoded;charset=UTF-8

name=PDP%20运营位&moduleId=8219426&parentId=0&type=http
```

直接目录查询协议为：

```http
GET /api/v1/projects/{projectId}/api-detail-folders?moduleId={moduleId}
X-Project-Id: {projectId}
X-Branch-Id: {branchId}
```

该 GET 接口已用当前 personal token 验证成功，能够返回新模块的根目录记录和空目录。一级业务目录的 `parentId` 为 `0`，不是模块根目录记录的 ID。

## 方案选择

采用完整修复方案，不采用只补创建接口或通过 OpenAPI 导入制造目录的方案。

- 只补创建接口会导致新建空目录仍无法被 `list_folders` / `find_folder` 找到。
- OpenAPI 导入不能可靠指定目标模块，也不能创建真正的空目录。
- 新目录协议能够同时解决创建和直接查询，因此应一次修正目录能力边界。

## 对外 MCP 契约

新增工具：`apifox_create_folder`。

输入字段：

| 字段 | 类型 | 必填 | 规则 |
|---|---|---|---|
| `name` | string | 是 | 去除首尾空格后不可为空 |
| `moduleId` | string/number | 与 `moduleName` 二选一 | 已知模块 ID 时优先使用 |
| `moduleName` | string | 与 `moduleId` 二选一 | 通过现有 `resolveModule` 解析 |
| `parentId` | number | 否 | 默认 `0`；创建子目录时传父目录 ID |
| `branchId` | string/number | 否 | 默认 `0` |
| `projectId` | string/number | 否 | 沿用参数、默认配置、环境变量优先级 |

目录类型固定为 `http`，不向 MCP 调用方开放任意 `type`，避免误创建其他资源目录。

成功返回规范化结果：

```json
{
  "projectId": "8600764",
  "moduleId": 8219426,
  "folderId": 91290000,
  "folderName": "PDP 运营位",
  "parentId": 0,
  "folderPath": "PDP 运营位"
}
```

`apifox_list_folders` 和 `apifox_find_folder` 保持工具名与输入兼容，内部改用直接目录查询接口。列表排除 `type=root` 的模块根记录，返回所有 `type=http` 目录，包括空目录；多级目录根据 `parentId` 递归计算 `folderPath`。

## 内部设计

### HTTP 层

在 `HttpClient` 增加可复用的 `postForm` 方法：

- 使用 `URLSearchParams` 编码表单，确保中文目录名正确转义。
- 显式设置 `Content-Type: application/x-www-form-urlencoded;charset=UTF-8`。
- 允许调用方附加 `X-Project-Id`、`X-Branch-Id`。
- 继续复用现有 3xx、空响应和 Apifox 错误归一化逻辑。

### FolderService

新增 `createFolder`：

1. 解析 `projectId` 和 `moduleId/moduleName`。
2. 校验 `name`、`parentId`、`branchId`。
3. 调用 `POST /api/v1/api-detail-folders`。
4. 要求响应包含真实正整数目录 ID；否则按创建失败处理，杜绝旧版假成功。
5. 调用直接目录查询接口回查，要求 `id/name/moduleId/parentId/type` 与请求一致。
6. 返回规范化目录信息和计算后的 `folderPath`。

重写 `listFolders` 的数据来源：

1. 解析模块。
2. 调用 `GET /api/v1/projects/{projectId}/api-detail-folders?moduleId={moduleId}`。
3. 过滤根目录记录。
4. 使用 `parentId` 构造完整路径；若服务端返回孤儿节点或循环父子关系，保留目录自身名称并避免无限递归。

原有基于 OpenAPI export 与接口列表关联的目录推导逻辑删除，不保留静默 fallback。新接口失败时直接暴露明确错误，避免返回不完整目录列表。

### 工具注册

在 `src/tools/registry.ts` 注册 `apifox_create_folder`，handler 只负责参数整理并调用 `FolderService.createFolder`。现有 `create_endpoint` / `update_endpoint` 的 `folderName + moduleName` 解析会自然获得空目录 ID，无需改变接口契约。

### 类型与文档

在 `src/apifox/types.ts` 增加目录 API 原始类型、创建输入和规范化结果类型。同步更新：

- `README.md`
- `README.en.md`
- `docs/功能与实现方案.md`
- 运行产物 `dist/**`

## 错误处理

- 模块不存在：沿用 `resolveModule` 的明确错误。
- `name` 为空：在发请求前拒绝。
- `parentId` 或 `branchId` 非法：在发请求前拒绝。
- HTTP 302、4xx/5xx 或空响应：沿用 `HttpClient` 统一异常。
- 响应没有真实目录 ID：抛出“创建未返回 folderId，可能失败”。
- 创建响应存在但回查找不到或字段不一致：抛出“目录创建回查失败”，返回请求和响应中的非敏感标识，不记录 token。
- 同名目录：不在 MCP 内静默复用；服务端若拒绝则透出错误，若允许则按返回的新 ID 处理。

## 测试策略

严格使用 TDD：每项生产实现前先写测试并确认因能力缺失而失败。

单元测试覆盖：

1. `postForm` 正确编码中文、Content-Type 和项目/分支头。
2. `createFolder` 使用正确 URL、Body 和 Header。
3. `moduleName` 能解析为 `moduleId`。
4. 创建响应缺少 ID 时失败。
5. 创建后回查字段不一致时失败。
6. `listFolders` 能返回空目录和多级 `folderPath`，并排除根记录。
7. 父子循环和孤儿目录不会导致无限递归。
8. registry 暴露 `apifox_create_folder` 且参数 schema 正确。

Opt-in 集成 smoke 在写开关开启时执行闭环：

1. 在测试模块创建临时目录。
2. 通过 `listFolders` / `findFolder` 找到空目录。
3. 创建临时接口并移动到目录，确认其 `folderId`。
4. 删除临时接口。
5. 删除临时目录并回查清理完成。

最终验证：`npm test`、`npm run build`、真实集成 smoke 全部通过，并确认 Codex 启动的 `dist/index.js` 已包含新工具。

## 官方 apifox-cli 与 skills 评估

修复验证后执行用户给出的安装方式：

```powershell
npm install -g apifox-cli@latest
npx -y skills add https://apifox.com -y
```

评估只做安装、能力盘点和隔离验证，不自动删除或替换当前 MCP。比较维度：

- 官方支持和版本维护
- 鉴权方式与权限边界
- 项目、模块、目录、接口、模型和导入导出覆盖度
- Agent 调用结构化程度与 token 成本
- 多项目/多模块定位能力
- 写操作确认、dry-run、回查和防误删机制
- 批量操作与自动化适用性
- 安装成本、运行稳定性和可观测性

最终给出三种结论之一：官方工具替代自研 MCP、两者共存分工、继续以自研 MCP 为主，并用实际命令和功能验证支撑结论。

## 验收标准

- `apifox_create_folder` 可在项目 `8600764` 的“官网 H5”模块创建“PDP 运营位”目录并返回真实 ID。
- 新建空目录立即能被 `list_folders` 和 `find_folder` 查询。
- 现有 PDP 接口能够通过目标 `folderId` 移入新模块目录。
- 临时集成测试数据全部清理。
- 源码测试、构建和运行产物一致。
- 官方工具对比报告包含实测证据、优缺点和推荐使用方式。
