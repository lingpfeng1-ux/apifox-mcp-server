# Apifox MCP Folder API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add reliable empty-folder create/list/find support to the Apifox MCP, use it to move the official-site PDP endpoint into the “官网 H5” module, then compare the custom MCP with Apifox’s official CLI and skills.

**Architecture:** Add form-urlencoded support to the shared HTTP client, replace FolderService’s inferred folder list with Apifox’s direct `api-detail-folders` API, and expose a new `apifox_create_folder` tool that creates then verifies the folder. Preserve the existing endpoint and schema APIs; use the new folder ID with the existing endpoint update operation.

**Tech Stack:** TypeScript 5, Node.js 18+, Axios 1.x, Vitest 4, Model Context Protocol SDK 1.x, Apifox personal-token API.

## Global Constraints

- Use `POST /api/v1/api-detail-folders` for creation; never restore `/api-tree-folders`.
- Creation uses `application/x-www-form-urlencoded;charset=UTF-8`, `X-Project-Id`, and `X-Branch-Id`.
- Folder type is fixed to `http`; callers cannot choose arbitrary resource types.
- `projectId` resolution remains explicit argument → configured default → environment variable.
- `branchId` defaults to `0`; `parentId` defaults to `0`.
- A create operation is successful only after receiving a positive folder ID and finding the same folder through the direct list API.
- Empty folders must be visible to both `list_folders` and `find_folder`.
- Production code is written only after the corresponding test has failed for the intended missing behavior.
- Run shell executables through `rtk`; this is a Node project, so Maven rules do not apply.
- Keep unrelated user changes intact and commit only task-scoped files.

---

### Task 1: Form-urlencoded HTTP support

**Files:**
- Modify: `__tests__/http.test.ts`
- Modify: `src/apifox/http.ts`

**Interfaces:**
- Produces: `HttpClient.postForm<T>(path: string, body: Record<string, string | number>, headers?: Record<string, string>): Promise<T>`
- Consumes: existing `HttpClient.request` error normalization and Axios instance.

- [ ] **Step 1: Write the failing form-request test**

Add a fake Axios request capture and assert the desired request:

```ts
it('postForm encodes fields and merges caller headers', async () => {
  let captured: AxiosRequestConfig | undefined;
  const fake = {
    request: async (config: AxiosRequestConfig) => {
      captured = config;
      return { status: 200, data: { success: true } };
    },
  } as AxiosInstance;
  const client = new HttpClient(cfg, fake);

  await client.postForm(
    '/api/v1/api-detail-folders',
    { name: 'PDP 运营位', moduleId: 8219426, parentId: 0, type: 'http' },
    { 'X-Project-Id': '8600764', 'X-Branch-Id': '0' }
  );

  expect(captured?.method).toBe('post');
  expect(captured?.url).toBe('/api/v1/api-detail-folders');
  expect(captured?.headers).toMatchObject({
    'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
    'X-Project-Id': '8600764',
    'X-Branch-Id': '0',
  });
  expect(String(captured?.data)).toContain('name=PDP+%E8%BF%90%E8%90%A5%E4%BD%8D');
  expect(String(captured?.data)).toContain('moduleId=8219426');
});
```

- [ ] **Step 2: Run the focused test and verify RED**

Run:

```powershell
rtk npm test -- __tests__/http.test.ts
```

Expected: FAIL because `HttpClient.postForm` does not exist.

- [ ] **Step 3: Implement the minimal helper**

Add to `HttpClient`:

```ts
postForm<T = any>(
  path: string,
  body: Record<string, string | number>,
  headers: Record<string, string> = {}
): Promise<T> {
  const data = new URLSearchParams();
  for (const [key, value] of Object.entries(body)) data.set(key, String(value));
  return this.request<T>('post', path, {
    data,
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      ...headers,
    },
  });
}
```

- [ ] **Step 4: Run the focused test and verify GREEN**

Run `rtk npm test -- __tests__/http.test.ts`.

Expected: all tests in `http.test.ts` pass with no warnings.

- [ ] **Step 5: Commit**

```powershell
rtk git add src/apifox/http.ts __tests__/http.test.ts
rtk git commit -m "feat: add form request support"
```

---

### Task 2: Direct folder listing, including empty folders

**Files:**
- Modify: `src/apifox/types.ts`
- Modify: `__tests__/folders.test.ts`
- Modify: `src/apifox/folders.ts`

**Interfaces:**
- Produces: direct `FolderService.listFolders(moduleName, projectId?, branchId?)` using `api-detail-folders`.
- Produces: `ApiDetailFolder` internal type with `id`, `name`, `type`, `moduleId`, `parentId`, and optional `projectId`.
- Preserves: public `FolderInfo[]` and `findFolder` result shape.

- [ ] **Step 1: Replace the list test fixture with direct folder records**

Use records that include a module root, an empty first-level directory, and a nested empty directory:

```ts
const DIRECT_FOLDERS = [
  { id: 900, name: '根目录', type: 'root', moduleId: 1, parentId: 0 },
  { id: 111, name: 'FolderA', type: 'http', moduleId: 1, parentId: 0 },
  { id: 222, name: 'FolderB', type: 'http', moduleId: 1, parentId: 111 },
];
```

The fake Axios instance must answer:

```ts
if (url.endsWith('/projects/1/api-detail-folders')) {
  expect(c.params).toEqual({ moduleId: 1 });
  expect(c.headers).toMatchObject({ 'X-Project-Id': '1', 'X-Branch-Id': '0' });
  return { status: 200, data: { success: true, data: DIRECT_FOLDERS } };
}
```

Assert:

```ts
expect(folders).toEqual([
  { moduleId: 1, moduleName: 'ModA', folderId: 111, folderName: 'FolderA', folderPath: 'FolderA' },
  { moduleId: 1, moduleName: 'ModA', folderId: 222, folderName: 'FolderB', folderPath: 'FolderA/FolderB' },
]);
```

- [ ] **Step 2: Add cycle and orphan tests**

Add one fixture where two folders reference each other and one references a missing parent. Assert that each returned `folderPath` is finite and ends with its own folder name.

- [ ] **Step 3: Run the focused test and verify RED**

Run:

```powershell
rtk npm test -- __tests__/folders.test.ts
```

Expected: FAIL because current code calls `export-openapi + http-apis` and cannot see empty folders.

- [ ] **Step 4: Add the internal folder type**

Add to `src/apifox/types.ts`:

```ts
export interface ApiDetailFolder {
  id: number;
  name: string;
  type: string;
  projectId?: number;
  moduleId: number;
  parentId: number;
}
```

- [ ] **Step 5: Implement direct listing and safe path construction**

In `FolderService.listFolders`:

```ts
const pid = this.http.resolveProjectId(projectId);
const module = await this.projects.resolveModule(moduleName, pid);
const response = await this.http.request<{ success?: boolean; data?: ApiDetailFolder[] }>(
  'get',
  `/api/v1/projects/${pid}/api-detail-folders`,
  {
    params: { moduleId: module.id },
    headers: { 'X-Project-Id': pid, 'X-Branch-Id': String(branchId ?? 0) },
  }
);
```

Normalize either wrapped `data` or a direct array. Filter to positive IDs with `type === 'http'`. Build paths with a visited-ID set; for a missing parent or cycle, stop walking and use the collected names.

Remove `EndpointService` and `ImportExportService` from `FolderService` only if no remaining folder method needs them. Update `src/apifox/index.ts` constructor wiring in the same step if the constructor changes.

- [ ] **Step 6: Run the focused tests and verify GREEN**

Run `rtk npm test -- __tests__/folders.test.ts`.

Expected: list/find/delete dry-run tests pass, empty directories are present, root is excluded.

- [ ] **Step 7: Commit**

```powershell
rtk git add src/apifox/types.ts src/apifox/folders.ts src/apifox/index.ts __tests__/folders.test.ts
rtk git commit -m "fix: list empty Apifox folders directly"
```

---

### Task 3: Reliable folder creation with read-after-write verification

**Files:**
- Modify: `src/apifox/types.ts`
- Modify: `__tests__/folders.test.ts`
- Modify: `src/apifox/folders.ts`

**Interfaces:**
- Produces: `FolderService.createFolder(input, projectId?)`.
- Input: `{ name, moduleId?, moduleName?, parentId?, branchId? }`.
- Output: normalized `FindFolderResult` plus `parentId` and `folderPath`.

- [ ] **Step 1: Write the successful-create test**

Capture the POST request and return:

```ts
{
  status: 200,
  data: {
    success: true,
    data: { id: 333, name: 'PDP 运营位', type: 'http', moduleId: 1, parentId: 0 },
  },
}
```

The next direct list call must include the same record. Assert request URL, form fields, headers, and the normalized result:

```ts
expect(result).toMatchObject({
  projectId: '1',
  moduleId: 1,
  folderId: 333,
  folderName: 'PDP 运营位',
  parentId: 0,
  folderPath: 'PDP 运营位',
});
```

- [ ] **Step 2: Write validation and verification-failure tests**

Cover these independent failures:

- trimmed name is empty;
- neither `moduleId` nor `moduleName` is supplied;
- negative/non-integer `parentId` or `branchId`;
- create response has no positive `id`;
- list verification does not contain the created ID;
- verification returns mismatched `name/moduleId/parentId/type`.

- [ ] **Step 3: Run the focused test and verify RED**

Run `rtk npm test -- __tests__/folders.test.ts`.

Expected: FAIL because `FolderService.createFolder` does not exist.

- [ ] **Step 4: Add create input/result types**

Add:

```ts
export interface CreateFolderInput {
  name: string;
  moduleId?: string | number;
  moduleName?: string;
  parentId?: number;
  branchId?: string | number;
}

export interface CreateFolderResult extends FindFolderResult {
  parentId: number;
  folderPath: string;
}
```

- [ ] **Step 5: Implement minimal create and verification**

Resolve the module from explicit ID or `moduleName`. Call:

```ts
await this.http.postForm('/api/v1/api-detail-folders', {
  name,
  moduleId,
  parentId,
  type: 'http',
}, {
  'X-Project-Id': pid,
  'X-Branch-Id': String(branchId),
});
```

Accept `response.data` or a direct response object, require a positive ID, then call the direct list helper and compare all non-sensitive identity fields.

- [ ] **Step 6: Run focused and full tests**

Run:

```powershell
rtk npm test -- __tests__/folders.test.ts
rtk npm test
```

Expected: all tests pass.

- [ ] **Step 7: Commit**

```powershell
rtk git add src/apifox/types.ts src/apifox/folders.ts __tests__/folders.test.ts
rtk git commit -m "feat: create and verify Apifox folders"
```

---

### Task 4: Expose `apifox_create_folder` through MCP

**Files:**
- Create: `__tests__/registry.test.ts`
- Modify: `src/tools/registry.ts`

**Interfaces:**
- Produces MCP tool `apifox_create_folder`.
- Consumes `FolderService.createFolder` from Task 3.

- [ ] **Step 1: Write registry tests**

Assert the tool is registered and its schema exposes the approved contract:

```ts
const tool = toolMap.get('apifox_create_folder');
expect(tool).toBeDefined();
expect(tool?.inputSchema.required).toEqual(['name']);
expect(tool?.inputSchema.properties).toHaveProperty('moduleId');
expect(tool?.inputSchema.properties).toHaveProperty('moduleName');
expect(tool?.inputSchema.properties).toHaveProperty('parentId');
expect(tool?.inputSchema.properties).toHaveProperty('branchId');
```

Use a thin fake `Apifox` object and assert the handler forwards all values once.

- [ ] **Step 2: Run the registry test and verify RED**

Run `rtk npm test -- __tests__/registry.test.ts`.

Expected: FAIL because the tool is absent.

- [ ] **Step 3: Register the tool**

Add a `ToolDef` immediately after `apifox_find_folder`:

```ts
{
  name: 'apifox_create_folder',
  description: '在指定模块创建 HTTP 接口目录，支持空目录和子目录；创建后回查并返回真实 folderId。',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: '目录名称' },
      moduleId: { type: ['string', 'number'], description: '模块 ID；与 moduleName 二选一' },
      moduleName: { type: 'string', description: '模块名称；与 moduleId 二选一' },
      parentId: { type: 'number', description: '父目录 ID；一级目录传 0，默认 0' },
      branchId: { type: ['string', 'number'], description: '分支 ID，默认 0' },
      projectId: projectIdProp,
    },
    required: ['name'],
  },
  handler: (apifox, args) => apifox.folders.createFolder({
    name: args.name,
    moduleId: args.moduleId,
    moduleName: args.moduleName,
    parentId: args.parentId,
    branchId: args.branchId,
  }, args.projectId),
}
```

- [ ] **Step 4: Run registry and full tests**

Run:

```powershell
rtk npm test -- __tests__/registry.test.ts
rtk npm test
```

Expected: all tests pass and the runtime tool count increases by one.

- [ ] **Step 5: Commit**

```powershell
rtk git add src/tools/registry.ts __tests__/registry.test.ts
rtk git commit -m "feat: expose Apifox folder creation tool"
```

---

### Task 5: Integration smoke, documentation, and runtime build

**Files:**
- Modify: `__tests__/smoke.integration.test.ts`
- Modify: `README.md`
- Modify: `README.en.md`
- Modify: `docs/功能与实现方案.md`
- Modify: `dist/**` through `npm run build`

**Interfaces:**
- Produces: opt-in create/list/find/move/delete integration closure.
- Produces: built runtime consumed by Codex config.

- [ ] **Step 1: Add the write-enabled integration test**

Under the existing `RUN_WRITE` guard, create unique names using `Date.now()` and implement this `try/finally` order:

1. create folder with `APIFOX_TEST_MODULE_ID`;
2. find it while empty;
3. create a temporary endpoint;
4. update endpoint with the folder ID and assert `get(raw=true).folderId`;
5. delete endpoint;
6. delete folder;
7. list folders and assert the temporary ID is absent.

The `finally` block must delete the endpoint before the folder and tolerate an already-removed resource without masking the original assertion failure.

- [ ] **Step 2: Run the integration test with writes disabled**

Run `rtk npm run test:integration` without integration environment flags.

Expected: suite is skipped, proving default CI remains side-effect free.

- [ ] **Step 3: Update user-facing documentation**

Document:

- the new `apifox_create_folder` input/output;
- empty-folder visibility;
- direct folder-list API;
- safe creation verification;
- cross-module move flow: create/find folder → update endpoint with folder ID;
- removal of the outdated statement that folder creation is unsupported.

- [ ] **Step 4: Run unit tests and build runtime**

Run:

```powershell
rtk npm test
rtk npm run build
```

Expected: all unit tests pass and TypeScript build exits 0.

- [ ] **Step 5: Run the real write-enabled smoke**

Use the existing token/config without printing the token. Set:

```powershell
$env:APIFOX_RUN_INTEGRATION='1'
$env:APIFOX_RUN_WRITE='1'
$env:APIFOX_TEST_PROJECT_ID='8600764'
$env:APIFOX_TEST_MODULE_ID='8219426'
```

Run `rtk npm run test:integration`, then remove these temporary environment variables.

Expected: create/list/find/move/delete closure passes and no temporary resources remain.

- [ ] **Step 6: Verify the built tool registration**

Search the built runtime and start a temporary MCP process/list-tools probe. Assert `apifox_create_folder` is present and the total tool count is previous count + 1.

- [ ] **Step 7: Commit**

```powershell
rtk git add __tests__/smoke.integration.test.ts README.md README.en.md "docs/功能与实现方案.md" dist
rtk git commit -m "test: verify Apifox folder workflow"
```

---

### Task 6: Apply the new capability to the official-site PDP interface

**Files:**
- No source files unless a defect is discovered and reproduced by a failing test.

**Interfaces:**
- Consumes project `8600764`, module `8219426` (“官网 H5”), endpoint `489173156`.
- Produces folder “PDP 运营位” and moves the endpoint into it.

- [ ] **Step 1: Create or locate the target directory**

Call the newly built capability with:

```json
{
  "projectId": 8600764,
  "moduleId": 8219426,
  "name": "PDP 运营位",
  "parentId": 0,
  "branchId": 0
}
```

If an exact directory already exists, stop before creating a duplicate and use its ID.

- [ ] **Step 2: Move the PDP endpoint**

Update endpoint `489173156` with the target `folderId`. Do not change method, path, parameters, request body, response model reference, description, or tags.

- [ ] **Step 3: Verify module, folder, and contract**

Assert:

- endpoint `moduleId === 8219426`;
- endpoint `folderId === created.folderId`;
- path remains `/pdp/position/images/batch`;
- form body remains only `positionCodeList`;
- query remains `_clientType` and `_lang`;
- response remains `#/definitions/295882355`;
- redirect model remains `type/popupDisplay/redirectType/redirectValue`.

- [ ] **Step 4: Confirm the old default-module directory contains no PDP endpoint**

List/search endpoints under the default module and verify endpoint `489173156` is absent there. Do not delete the old empty directory unless the user separately authorizes cleanup.

---

### Task 7: Evaluate official `apifox-cli` and Apifox skills

**Files:**
- Create: `docs/evaluations/2026-07-18-official-apifox-cli-vs-mcp.md`

**Interfaces:**
- Consumes the user-approved installation commands.
- Produces evidence-based comparison and recommendation; does not automatically replace MCP configuration.

- [ ] **Step 1: Record the pre-install state**

Run non-mutating checks for current global package and skill presence. Record versions or “not installed” without printing credentials.

- [ ] **Step 2: Install the official tools**

Run:

```powershell
rtk npm install -g apifox-cli@latest
rtk proxy npx -y skills add https://apifox.com -y
```

Record installed versions and locations.

- [ ] **Step 3: Inventory official commands and skill instructions**

Read the installed CLI help and every installed Apifox `SKILL.md` instruction file relevant to API management. Enumerate project/module/folder/interface/schema/import/export/auth capabilities and whether each is read-only or mutating.

- [ ] **Step 4: Run isolated capability checks**

Prefer read-only operations against project `8600764`. For any official write operation, use uniquely named temporary resources and guaranteed cleanup. Do not replace current MCP config or expose tokens.

- [ ] **Step 5: Write the comparison report**

Use a matrix covering:

- official maintenance and compatibility;
- authentication and setup;
- project/module/folder/interface/model coverage;
- structured agent invocation and token cost;
- multi-project/module precision;
- write safety, dry-run, verification, and cleanup;
- batch automation;
- diagnostics and observability;
- extension/customization cost.

End with one concrete recommendation: official replacement, coexistence with division of labor, or custom-MCP primary.

- [ ] **Step 6: Verify report evidence and commit**

Check all claimed commands against captured help/output, scan for credentials, then:

```powershell
rtk git add docs/evaluations/2026-07-18-official-apifox-cli-vs-mcp.md
rtk git commit -m "docs: compare official Apifox tooling"
```

---

## Final Verification

- [ ] Run `rtk npm test` and confirm zero failures.
- [ ] Run `rtk npm run build` and confirm exit 0.
- [ ] Run the write-enabled integration smoke and confirm temporary data cleanup.
- [ ] Confirm Git worktree contains no unrelated or temporary files.
- [ ] Confirm endpoint `489173156` is under “官网 H5 / PDP 运营位”.
- [ ] Confirm the official-tool comparison report contains evidence and a single recommendation.
