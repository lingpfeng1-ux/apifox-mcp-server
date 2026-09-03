/**
 * Apifox 领域类型定义。
 */

export interface ApifoxModule {
  id: number;
  key?: string;
  name: string;
  type?: string;
  description?: string;
}

export interface HttpApi {
  id: number;
  name: string;
  method: string;
  path: string;
  folderId?: number;
  moduleId?: number;
  status?: string;
  description?: string;
  tags?: string[];
  parameters?: unknown;
  commonParameters?: unknown;
  requestBody?: unknown;
  responses?: unknown[];
  responseChildren?: unknown;
  responseExamples?: unknown;
  commonResponseStatus?: unknown;
  auth?: unknown;
  securityScheme?: unknown;
  advancedSettings?: unknown;
  mockScript?: unknown;
  codeSamples?: unknown;
  preProcessors?: unknown;
  postProcessors?: unknown;
  inheritPreProcessors?: unknown;
  inheritPostProcessors?: unknown;
  customApiFields?: unknown;
}

export interface ApiDetailFolder {
  id: number;
  name: string;
  type: string;
  projectId?: number;
  moduleId: number;
  parentId: number;
}

/** 目录信息 */
export interface FolderInfo {
  moduleId: number;
  moduleName: string;
  folderId: number;
  folderName: string;
  /** 目录在 OpenAPI 中的完整路径(可能多级,如 "父/子") */
  folderPath: string;
}

export interface FindFolderResult {
  projectId: string;
  moduleId: number;
  folderId: number;
  moduleName: string;
  folderName: string;
}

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

export interface ImportSummary {
  /** 接口创建/更新数量 */
  endpointCreateCount: number;
  endpointUpdateCount: number;
  folderCreateCount: number;
  /** 数据模型创建/更新数量(覆盖更新模型时 schemaUpdateCount > 0) */
  schemaCreateCount: number;
  schemaUpdateCount: number;
}

/** Endpoint create/update input, compatible with Apifox api-details. */
export interface EndpointInput {
  name: string;
  method: string;
  path: string;
  folderId?: number;
  /** Target module ID. */
  moduleId?: string | number;
  description?: string;
  tags?: string[];
  status?: string;
  /** Parameter groups: path/query/header/cookie. */
  parameters?: unknown;
  commonParameters?: unknown;
  requestBody?: unknown;
  responses?: unknown[];
  responseChildren?: unknown;
  responseExamples?: unknown;
  commonResponseStatus?: unknown;
  auth?: unknown;
  securityScheme?: unknown;
  advancedSettings?: unknown;
  mockScript?: unknown;
  codeSamples?: unknown;
  preProcessors?: unknown;
  postProcessors?: unknown;
  inheritPreProcessors?: unknown;
  inheritPostProcessors?: unknown;
  customApiFields?: unknown;
  /** Apifox branch ID, defaults to 0. */
  branchId?: string | number;
  /** Read back and verify after writing, defaults to true. */
  verify?: boolean;
}
