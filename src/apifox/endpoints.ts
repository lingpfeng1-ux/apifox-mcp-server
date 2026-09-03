/**
 * 接口(HTTP API)CRUD + 搜索能力。
 * 写操作带真实成功校验:不再靠"没抛异常"就报成功。
 *
 * 上下文优化:
 *  - list/search 默认返回索引字段(id/name/method/path/folderId),不返回完整结构。
 *  - get 默认返回精简字段(去 createdAt/creatorId/preProcessors 等噪音),raw=true 拿全量。
 * 注:Apifox /http-apis 服务端只支持 moduleId/ids 过滤,无服务端关键词搜索,
 * search() 在 MCP 层做内存过滤。
 */

import { HttpClient } from './http';
import { ApifoxError } from '../errors';
import { EndpointInput, HttpApi } from './types';

/** 接口索引(精简,用于列表/搜索) */
export interface EndpointIndex {
  id: number;
  name: string;
  method: string;
  path: string;
  folderId?: number;
}

export interface SearchEndpointsParams {
  /** 关键词:匹配接口名称或路径(不区分大小写) */
  keyword?: string;
  /** 按 HTTP 方法过滤(GET/POST/PUT/DELETE/PATCH) */
  method?: string;
  /** 按 folderId 过滤 */
  folderId?: number;
  /** 模块 ID */
  moduleId?: string | number;
  /** 最多返回条数,默认 20,最大 100 */
  limit?: number;
}

/** get 精简模式保留的字段(AI 改接口真正需要的业务字段) */
const ENDPOINT_DETAIL_FIELDS = [
  'id', 'name', 'method', 'path', 'description', 'status', 'tags',
  'folderId', 'moduleId', 'parameters', 'commonParameters', 'requestBody',
  'responses', 'responseChildren', 'responseExamples', 'commonResponseStatus',
  'auth', 'security', 'securityScheme', 'advancedSettings', 'mockScript',
  'codeSamples', 'customApiFields', 'serverId', 'operationId',
] as const;

export function pickEndpointFields(data: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const k of ENDPOINT_DETAIL_FIELDS) {
    if (data[k] !== undefined) out[k] = data[k];
  }
  return out;
}

function toIndex(api: HttpApi): EndpointIndex {
  return { id: api.id, name: api.name, method: api.method, path: api.path, folderId: api.folderId };
}


/** Fields accepted by the Apifox api-details form endpoint. */
const API_DETAIL_COMPLEX_FIELDS = [
  'parameters', 'requestBody', 'responses', 'responseChildren', 'responseExamples',
  'tags', 'commonResponseStatus', 'commonParameters', 'auth', 'securityScheme',
  'advancedSettings', 'mockScript', 'codeSamples', 'preProcessors', 'postProcessors',
  'inheritPreProcessors', 'inheritPostProcessors', 'customApiFields',
] as const;

function formPayload(input: Record<string, any>): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) payload[key] = value;
  }
  return payload;
}

function responseData<T>(body: any): T {
  return (body?.data ?? body) as T;
}

export class EndpointService {
  constructor(private readonly http: HttpClient) {}

  /** 拉取接口全量(完整字段;内部用) */
  private async fetchAll(projectId?: string | number, moduleId?: string | number, branchId?: string | number): Promise<HttpApi[]> {
    const pid = this.http.resolveProjectId(projectId);
    const params: Record<string, any> = {};
    if (moduleId !== undefined && moduleId !== null && String(moduleId).trim() !== '') {
      params.moduleId = moduleId;
    }
    const body = await this.http.get(`/api/v1/projects/${pid}/http-apis`, params, {
      'X-Branch-Id': this.http.resolveBranchId(branchId),
    });
    return (body?.data ?? body) as HttpApi[];
  }

  /**
   * 接口列表(精简索引:id/name/method/path/folderId)。可按 moduleId 过滤。
   * 需要完整结构用 get();按关键词找接口用 search()。
   */
  async list(projectId?: string | number, moduleId?: string | number, branchId?: string | number): Promise<EndpointIndex[]> {
    const all = await this.fetchAll(projectId, moduleId, branchId);
    return all.map(toIndex);
  }

  /**
   * 搜索接口:拉取后在 MCP 层按关键词/方法/目录过滤,返回精简索引。
   * 避免 AI 拿全量接口列表导致上下文爆炸。
   */
  async search(projectId?: string | number, params: SearchEndpointsParams = {}, branchId?: string | number): Promise<EndpointIndex[]> {
    const all = await this.fetchAll(projectId, params.moduleId, branchId);
    const keyword = params.keyword?.toLowerCase();
    const method = params.method?.toUpperCase();
    const limit = Math.min(params.limit ?? 20, 100);

    const filtered = all.filter((api) => {
      if (method && api.method?.toUpperCase() !== method) return false;
      if (params.folderId != null && api.folderId !== params.folderId) return false;
      if (keyword) {
        const nameMatch = api.name?.toLowerCase().includes(keyword);
        const pathMatch = api.path?.toLowerCase().includes(keyword);
        if (!nameMatch && !pathMatch) return false;
      }
      return true;
    });

    return filtered.slice(0, limit).map(toIndex);
  }

  /**
   * 接口详情。默认返回精简字段(去掉 createdAt/creatorId/preProcessors 等噪音),
   * raw=true 时返回 Apifox 原始全量对象。
   */
  async get(apiId: number, projectId?: string | number, raw = false, branchId?: string | number): Promise<Record<string, any>> {
    const pid = this.http.resolveProjectId(projectId);
    const body = await this.http.get(`/api/v1/projects/${pid}/http-apis/${apiId}`, undefined, {
      'X-Branch-Id': this.http.resolveBranchId(branchId),
    });
    const data = (body?.data ?? body) as Record<string, any>;
    return raw ? data : pickEndpointFields(data);
  }

  /** 创建接口,校验返回真实 id */
  /** Create an endpoint through the same form protocol used by the Apifox client. */
  async create(input: EndpointInput, projectId?: string | number): Promise<HttpApi> {
    const pid = this.http.resolveProjectId(projectId);
    const payload = formPayload({
      projectId: pid,
      name: input.name,
      method: input.method.toUpperCase(),
      path: input.path,
      folderId: input.folderId ?? 0,
      moduleId: input.moduleId,
      status: input.status || 'developing',
      description: input.description || '',
      tags: input.tags || [],
      ...Object.fromEntries(API_DETAIL_COMPLEX_FIELDS.map((key) => [key, input[key]])),
    });

    const body = await this.http.postForm('/api/v1/api-details', payload, {
      'X-Project-Id': pid,
      'X-Branch-Id': this.http.resolveBranchId(input.branchId),
    });
    const created = responseData<HttpApi>(body);
    if (!created || created.id == null) {
      throw new ApifoxError('\u521b\u5efa\u63a5\u53e3\u672a\u8fd4\u56de\u6709\u6548 id,\u53ef\u80fd\u521b\u5efa\u5931\u8d25', { endpoint: 'api-details' });
    }
    return input.verify === false
      ? created
      : this.verifyPersisted(created.id, input, pid, input.branchId);
  }

  /** Update an endpoint through the Apifox api-details form protocol. */
  async update(apiId: number, patch: Partial<EndpointInput>, projectId?: string | number): Promise<HttpApi> {
    const pid = this.http.resolveProjectId(projectId);
    const payload = formPayload({
      id: apiId,
      projectId: pid,
      name: patch.name,
      method: patch.method?.toUpperCase(),
      path: patch.path,
      folderId: patch.folderId,
      moduleId: patch.moduleId,
      status: patch.status,
      description: patch.description,
      ...Object.fromEntries(API_DETAIL_COMPLEX_FIELDS.map((key) => [key, patch[key]])),
    });
    const body = await this.http.putForm(`/api/v1/api-details/${apiId}`, payload, {
      'X-Project-Id': pid,
      'X-Branch-Id': this.http.resolveBranchId(patch.branchId),
    });
    const rawUpdated = responseData<HttpApi>(body);
    // Apifox sometimes returns success/data without the updated resource; the id is known from the path.
    const updated = rawUpdated && rawUpdated.id != null ? rawUpdated : ({ id: apiId } as HttpApi);
    return patch.verify === false
      ? updated
      : this.verifyPersisted(apiId, patch, pid, patch.branchId);
  }

  private async verifyPersisted(
    apiId: number,
    expected: Partial<EndpointInput>,
    projectId: string,
    branchId?: string | number
  ): Promise<HttpApi> {
    const actual = await this.get(apiId, projectId, true, branchId) as HttpApi;
    if (!actual || actual.id == null) {
      throw new ApifoxError(`\u63a5\u53e3 ${apiId} \u5199\u5165\u540e\u56de\u8bfb\u5931\u8d25`, { endpoint: 'api-details' });
    }
    const fields: Array<'name' | 'path' | 'folderId' | 'moduleId'> = ['name', 'path', 'folderId', 'moduleId'];
    for (const field of fields) {
      if (expected[field] !== undefined && actual[field] !== undefined && actual[field] !== expected[field]) {
        throw new ApifoxError(`\u63a5\u53e3 ${apiId} \u5199\u5165\u540e\u6821\u9a8c\u5931\u8d25: ${String(field)} \u4e0d\u4e00\u81f4`, { endpoint: 'api-details' });
      }
    }
    if (expected.method && actual.method && actual.method.toUpperCase() !== expected.method.toUpperCase()) {
      throw new ApifoxError(`\u63a5\u53e3 ${apiId} \u5199\u5165\u540e\u6821\u9a8c\u5931\u8d25: method \u4e0d\u4e00\u81f4`, { endpoint: 'api-details' });
    }
    return actual;
  }

  /** 更新接口 */
  /**
   * 删除接口。verify=true 时删除后回查确认(查到则抛错)。
   */
  async remove(apiId: number, projectId?: string | number, verify = false, branchId?: string | number): Promise<{ deleted: true }> {
    const pid = this.http.resolveProjectId(projectId);
    await this.http.delete(`/api/v1/api-details/${apiId}`, {
      'X-Project-Id': pid,
      'X-Branch-Id': this.http.resolveBranchId(branchId),
    });
    if (verify) {
      try {
        await this.get(apiId, pid, false, branchId);
        throw new ApifoxError(`删除后接口 ${apiId} 仍可查到,删除可能失败`, { endpoint: 'api-details' });
      } catch (err) {
        // 仅 404 视为删除成功;其它错误(含"仍可查到"、302、空响应、网络错)一律重抛,
        // 不再默默当成功,避免误报删除结果。
        if (err instanceof ApifoxError && err.status === 404) return { deleted: true };
        throw err;
      }
    }
    return { deleted: true };
  }
}
