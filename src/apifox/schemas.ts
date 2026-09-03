/**
 * 数据模型(data schema)能力。
 *
 * 端点说明(personal token 实测 + 逆向 Apifox 客户端):
 *  - GET  /api/v1/projects/{id}/data-schemas        可用(读模型列表)
 *  - GET  /api/v1/api-schemas/{id}              exact detail by schema ID
 *  - PUT  /api/v1/api-schemas/{id}              form update by schema ID
 * 创建/更新模型请用 import_openapi(components.schemas + schemaOverwriteMode)。
 *
 * 上下文优化:list 默认只返回索引字段(id/name/folderId),不带 jsonSchema;
 * 取单个模型完整结构用 get();全量模型列表带 jsonSchema 很大(实测百余模型近 100KB)。
 */

import { HttpClient } from './http';
import { ApifoxError } from '../errors';
import { ImportExportService } from './importExport';

export interface DataSchema {
  id: number;
  name: string;
  displayName?: string;
  jsonSchema?: unknown;
  folderId?: number;
  moduleId?: number;
  description?: string;
}

/** 模型索引(精简,用于列表/搜索,不含 jsonSchema) */
export interface SchemaIndex {
  id: number;
  name: string;
  folderId?: number;
  description?: string;
}

export interface ListSchemasParams {
  moduleId?: string | number;
  /** 关键词:匹配模型名/描述(不区分大小写) */
  keyword?: string;
  /** 最多返回条数,默认 50,最大 200 */
  limit?: number;
  /** Apifox branch ID, defaults to 0. */
  branchId?: string | number;
}

function normalizeSchema(schema: DataSchema): DataSchema {
  if (typeof schema.jsonSchema === 'string') {
    try { return { ...schema, jsonSchema: JSON.parse(schema.jsonSchema) }; } catch { /* keep raw value */ }
  }
  return schema;
}

export class SchemaService {
  constructor(
    private readonly http: HttpClient,
    private readonly importExport: ImportExportService
  ) {}

  /** 拉取项目全部数据模型(完整,含 jsonSchema;内部用) */
  private async fetchAll(projectId?: string | number, moduleId?: string | number, branchId?: string | number): Promise<DataSchema[]> {
    const pid = this.http.resolveProjectId(projectId);
    const params: Record<string, any> = {};
    if (moduleId !== undefined && moduleId !== null && String(moduleId).trim() !== '') {
      params.moduleId = moduleId;
    }
    const body = await this.http.get(`/api/v1/projects/${pid}/data-schemas`, params, {
      'X-Branch-Id': this.http.resolveBranchId(branchId),
    });
    return (body?.data ?? body) as DataSchema[];
  }

  /**
   * 列出数据模型索引(精简:id/name/folderId/description,不含 jsonSchema)。
   * 支持 keyword 过滤,避免一次返回上百个模型的完整定义污染上下文。
   * 需要某个模型的完整结构时用 get()。
   */
  async list(projectId?: string | number, params: ListSchemasParams = {}): Promise<SchemaIndex[]> {
    const all = await this.fetchAll(projectId, params.moduleId, params.branchId);
    const keyword = params.keyword?.toLowerCase();
    const limit = Math.min(params.limit ?? 50, 200);

    const filtered = keyword
      ? all.filter(
          (s) =>
            s.name?.toLowerCase().includes(keyword) ||
            s.description?.toLowerCase().includes(keyword)
        )
      : all;

    return filtered.slice(0, limit).map(({ id, name, folderId, description }) => ({
      id, name, folderId, description,
    }));
  }

  /**
   * 取单个数据模型的完整结构(含 jsonSchema),按 id 或名称定位。
   * 改模型流程:get() 拿 jsonSchema -> 改 -> import_openapi(schemaOverwriteMode="name")。
   */
  async get(idOrName: number | string, projectId?: string | number, branchId?: string | number): Promise<DataSchema> {
    const isId = typeof idOrName === 'number' || /^\d+$/.test(String(idOrName));
    if (isId) {
      const pid = this.http.resolveProjectId(projectId);
      const body = await this.http.get(`/api/v1/api-schemas/${Number(idOrName)}`, undefined, {
        'X-Project-Id': pid,
        'X-Branch-Id': this.http.resolveBranchId(branchId),
      });
      const schema = (body?.data ?? body) as DataSchema;
      if (!schema || schema.id == null) {
        throw new ApifoxError(`\u672a\u627e\u5230\u6570\u636e\u6a21\u578b\u300c${idOrName}\u300d`, { endpoint: 'api-schemas' });
      }
      return normalizeSchema(schema);
    }

    const all = await this.fetchAll(projectId, undefined, branchId);
    const found = all.find((s) => s.name === idOrName) ??
      all.find((s) => s.name?.toLowerCase() === String(idOrName).toLowerCase());
    if (!found) {
      throw new ApifoxError(`\u672a\u627e\u5230\u6570\u636e\u6a21\u578b\u300c${idOrName}\u300d`, { endpoint: 'data-schemas' });
    }
    return normalizeSchema(found);
  }

  /**
   * 创建一个新数据模型(按模型名)。
   * 内部组装最小 OpenAPI(components.schemas)并 import,免去 AI 手搓完整 OpenAPI 包装。
   *
   * 防误覆盖:若项目已存在同名模型则抛错(列出各 id),要求改用 update_schema 按 id 精确改;
   * 避免 schemaOverwriteMode='name' 覆盖掉别处的同名模型。
   * 新建成功后用 import 前后的 id 集合 diff 精确定位新模型 id(不靠按名回查,避免同名歧义)。
   */
  async upsert(
    name: string,
    jsonSchema: unknown,
    projectId?: string | number
  ): Promise<{ name: string; id?: number; created: boolean }> {
    const before = await this.fetchAll(projectId);
    const dups = before.filter((s) => s.name === name);
    if (dups.length > 0) {
      throw new ApifoxError(
        `已存在 ${dups.length} 个名为「${name}」的数据模型(${dups
          .map((d) => `id=${d.id}/moduleId=${d.moduleId}`)
          .join(', ')})。如需修改请用 update_schema 按 id 精确改;如确需新建,请换一个模型名。`,
        { endpoint: 'data-schemas' }
      );
    }

    const spec = JSON.stringify({
      openapi: '3.0.1',
      info: { title: 'schema-create', version: '1.0.0' },
      paths: {},
      components: { schemas: { [name]: jsonSchema } },
    });
    await this.importExport.importOpenAPI(spec, { projectId, schemaOverwriteMode: 'name' });

    // diff 定位新建的 id(避免按名回查在同名时取错)
    const after = await this.fetchAll(projectId);
    const beforeIds = new Set(before.map((s) => s.id));
    const created = after.find((s) => s.name === name && !beforeIds.has(s.id));
    return { name, id: created?.id, created: true };
  }

  /**
   * 精确更新已有数据模型的结构(按 id 或名称定位)。
   *
   * 关键:走 PUT /api/v1/api-schemas/{id}(+X-Project-Id),**按 schema id 精确更新**,
   * 不再用按名 import——因为项目里可能存在多个同名模型(不同模块/历史导入),
   * 按名覆盖会改错那一份。建议从接口的 $ref(#/definitions/{id})拿到精确 id 再传入。
   *
   * 传名称且存在多个同名时,抛错并列出各 id/moduleId,要求改用 id 指定。
   * jsonSchema 为完整新结构。PUT 是 merge 语义:只传 name+jsonSchema,folderId/description 等保留。
   */
  async update(idOrName: number | string, jsonSchema: unknown, projectId?: string | number, branchId?: string | number, verify = true): Promise<DataSchema> {
    const pid = this.http.resolveProjectId(projectId);
    const all = await this.fetchAll(projectId, undefined, branchId);
    const isId = typeof idOrName === 'number' || /^\d+$/.test(String(idOrName));

    let target: DataSchema | undefined;
    if (isId) {
      target = all.find((s) => s.id === Number(idOrName));
    } else {
      const matches = all.filter(
        (s) => s.name === idOrName || s.name?.toLowerCase() === String(idOrName).toLowerCase()
      );
      if (matches.length > 1) {
        throw new ApifoxError(
          `存在 ${matches.length} 个名为「${idOrName}」的数据模型,请改用 id 精确指定:` +
            matches.map((m) => `id=${m.id}(moduleId=${m.moduleId})`).join('; '),
          { endpoint: 'api-schemas' }
        );
      }
      target = matches[0];
    }
    if (!target) {
      throw new ApifoxError(`未找到数据模型「${idOrName}」`, { endpoint: 'api-schemas' });
    }

    // 只传必要字段:PUT 是 merge 语义,未传字段(folderId/description 等)服务端保留;
    // 不回传 creatorId/editorId/createdAt 等系统字段。
    const resp = await this.http.putForm(`/api/v1/api-schemas/${target.id}`, {
      name: target.name,
      jsonSchema,
    }, {
      'X-Project-Id': pid,
      'X-Branch-Id': this.http.resolveBranchId(branchId),
    });
    const rawUpdated = normalizeSchema((resp?.data ?? resp) as DataSchema);
    const updated = rawUpdated?.id != null ? rawUpdated : { ...target, jsonSchema };
    if (!verify) return updated;

    const persisted = await this.get(target.id, pid, branchId);
    if (persisted.jsonSchema !== undefined && JSON.stringify(persisted.jsonSchema) !== JSON.stringify(jsonSchema)) {
      throw new ApifoxError(`\u6570\u636e\u6a21\u578b ${target.id} \u5199\u5165\u540e\u6821\u9a8c\u5931\u8d25: jsonSchema \u4e0d\u4e00\u81f4`, { endpoint: 'api-schemas' });
    }
    return persisted;
  }

  /**
   * 删除数据模型。
   * 逆向得到:DELETE /api/v1/api-schemas/{id}(全局端点,必须带 X-Project-Id header)。
   */
  async remove(schemaId: number, projectId?: string | number): Promise<{ deleted: true }> {
    const pid = this.http.resolveProjectId(projectId);
    await this.http.request('delete', `/api/v1/api-schemas/${schemaId}`, {
      headers: { 'X-Project-Id': pid },
    });
    return { deleted: true };
  }
}
