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

/** 接口创建/更新入参 */
export interface EndpointInput {
  name: string;
  method: string;
  path: string;
  folderId?: number;
  /** 所属模块 ID；在指定模块创建接口时与目标 folderId 一起传入 */
  moduleId?: string | number;
  description?: string;
  tags?: string[];
  status?: string;
  /** 参数对象:{ path, query, header, cookie } 各为参数数组(原样透传给 Apifox) */
  parameters?: unknown;
  /** 请求体结构(原样透传) */
  requestBody?: unknown;
  /** 响应定义数组(原样透传) */
  responses?: unknown[];
}
