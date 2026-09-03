import { describe, it, expect } from 'vitest';
import type { AxiosInstance, AxiosRequestConfig } from 'axios';
import { HttpClient } from '../src/apifox/http';
import { EndpointService } from '../src/apifox/endpoints';
import { ImportExportService } from '../src/apifox/importExport';
import { ApifoxError } from '../src/errors';
import { AppConfig } from '../src/config';

const cfg: AppConfig = {
  accessToken: 'tok',
  defaultProjectId: '1',
  baseURL: 'https://api.test',
  apiVersion: '2024-03-28',
};

function endpointServiceWith(postData: unknown): EndpointService {
  const fake = {
    request: async (c: AxiosRequestConfig) =>
      (c.method || 'get').toLowerCase() === 'post'
        ? { status: 200, data: postData }
        : { status: 200, data: { data: {} } },
  } as unknown as AxiosInstance;
  return new EndpointService(new HttpClient(cfg, fake));
}

describe('EndpointService.create 成功校验', () => {
  it('返回含真实 id -> 成功', async () => {
    const svc = endpointServiceWith({ data: { id: 555, name: 'x' } });
    const r = await svc.create({ name: 'x', method: 'post', path: '/x', verify: false });
    expect(r.id).toBe(555);
  });

  it('返回不含 id -> 抛错', async () => {
    const svc = endpointServiceWith({ data: {} });
    await expect(svc.create({ name: 'x', method: 'post', path: '/x', verify: false })).rejects.toThrowError(/未返回有效 id/);
  });
});

describe('EndpointService 复杂字段透传', () => {
  /** 捕获实际发出的请求 body */
  function captureClient(): { svc: EndpointService; last: () => any } {
    let captured: any;
    const fake = {
      request: async (c: AxiosRequestConfig) => {
        captured = c.data;
        return { status: 200, data: { data: { id: 7 } } };
      },
    } as unknown as AxiosInstance;
    return { svc: new EndpointService(new HttpClient(cfg, fake)), last: () => captured };
  }

  it('create 透传 moduleId/parameters/requestBody/responses', async () => {
    const { svc, last } = captureClient();
    await svc.create({
      name: 'x', method: 'post', path: '/x', moduleId: 6,
      parameters: { query: [{ name: 'q' }] }, requestBody: { type: 'application/json' },
      responses: [{ code: 200 }], verify: false,
    });
    const form = new URLSearchParams(String(last()));
    expect(form.get('moduleId')).toBe('6');
    expect(form.get('parameters')).toContain('q');
    expect(form.get('requestBody')).toContain('application/json');
    expect(form.get('responses')).toContain('200');
  });

  it('update 透传 parameters/responses', async () => {
    const { svc, last } = captureClient();
    await svc.update(5, { parameters: { query: [{ name: 'q' }] }, responses: [{ code: 201 }], verify: false });
    const form = new URLSearchParams(String(last()));
    expect(form.get('parameters')).toContain('q');
    expect(form.get('responses')).toContain('201');
  });
});

describe('EndpointService.get 精简/全量', () => {
  const RAW = {
    id: 1, name: 'x', method: 'POST', path: '/x', description: 'd', status: 'developing',
    tags: ['t'], folderId: 5, moduleId: 6, parameters: {}, requestBody: {}, responses: [],
    responseChildren: [], responseExamples: [], commonResponseStatus: [200], commonParameters: [], securityScheme: {},
    // 噪音字段
    createdAt: '2026', creatorId: 9, operationId: 'op', preProcessors: [], advancedSettings: {},
  };
  function svc(): EndpointService {
    const fake = {
      request: async () => ({ status: 200, data: { data: RAW } }),
    } as unknown as AxiosInstance;
    return new EndpointService(new HttpClient(cfg, fake));
  }

  it('默认精简:保留业务字段,去掉噪音', async () => {
    const r = await svc().get(1);
    expect(r.name).toBe('x');
    expect(r.parameters).toBeDefined();
    expect(r.responseExamples).toBeDefined();
    expect(r.commonResponseStatus).toBeDefined();
    expect((r as any).createdAt).toBeUndefined();
    expect((r as any).creatorId).toBeUndefined();
    expect((r as any).preProcessors).toBeUndefined();
  });

  it('raw=true 返回全量', async () => {
    const r = await svc().get(1, undefined, true);
    expect((r as any).createdAt).toBe('2026');
    expect((r as any).preProcessors).toEqual([]);
  });
});

function importServiceWith(data: unknown): ImportExportService {
  const fake = {
    request: async () => ({ status: 200, data }),
  } as unknown as AxiosInstance;
  return new ImportExportService(new HttpClient(cfg, fake));
}

describe('ImportExportService.importOpenAPI 统计校验', () => {
  it('创建数 > 0 -> 返回 summary', async () => {
    const svc = importServiceWith({
      data: { apiCollection: { item: { createCount: 1, updateCount: 0 }, folder: { createCount: 1 } } },
    });
    const s = await svc.importOpenAPI('{"openapi":"3.0.1"}');
    expect(s.endpointCreateCount).toBe(1);
    expect(s.folderCreateCount).toBe(1);
  });

  it('全部为 0 -> 抛错(避免假成功)', async () => {
    const svc = importServiceWith({
      data: { apiCollection: { item: { createCount: 0, updateCount: 0 }, folder: { createCount: 0 } } },
    });
    await expect(svc.importOpenAPI('{}')).rejects.toThrowError(ApifoxError);
  });

  it('schemaOverwriteMode 透传,且仅模型更新也算成功', async () => {
    let body: any;
    const fake = {
      request: async (c: AxiosRequestConfig) => {
        body = c.data;
        return { status: 200, data: { data: { schemaCollection: { item: { createCount: 0, updateCount: 1 } } } } };
      },
    } as unknown as AxiosInstance;
    const svc = new ImportExportService(new HttpClient(cfg, fake));
    const s = await svc.importOpenAPI('{}', { schemaOverwriteMode: 'name', apiOverwriteMode: 'methodAndPath' });
    expect(body.schemaOverwriteMode).toBe('name');
    expect(body.apiOverwriteMode).toBe('methodAndPath');
    expect(s.schemaUpdateCount).toBe(1);
  });
});

const API_LIST = [
  { id: 1, name: '创建活动', method: 'POST', path: '/activity/create', folderId: 10, description: 'x', requestBody: {} },
  { id: 2, name: '查询活动', method: 'GET', path: '/activity/list', folderId: 10 },
  { id: 3, name: '删除券', method: 'POST', path: '/coupon/delete', folderId: 20 },
];

function listServiceWith(apis: unknown[]): EndpointService {
  const fake = {
    request: async () => ({ status: 200, data: { data: apis } }),
  } as unknown as AxiosInstance;
  return new EndpointService(new HttpClient(cfg, fake));
}

describe('EndpointService.search', () => {
  it('keyword 匹配 name/path,返回精简索引', async () => {
    const r = await listServiceWith(API_LIST).search(undefined, { keyword: 'activity' });
    expect(r.map((e) => e.path).sort()).toEqual(['/activity/create', '/activity/list']);
    expect(Object.keys(r[0]).sort()).toEqual(['folderId', 'id', 'method', 'name', 'path']); // 精简
  });

  it('method + folderId 过滤', async () => {
    const r = await listServiceWith(API_LIST).search(undefined, { method: 'post', folderId: 10 });
    expect(r.map((e) => e.id)).toEqual([1]);
  });

  it('limit 截断', async () => {
    const r = await listServiceWith(API_LIST).search(undefined, { limit: 1 });
    expect(r).toHaveLength(1);
  });
});

describe('EndpointService.remove request context', () => {
  it('passes project and branch context to delete', async () => {
    let captured: AxiosRequestConfig | undefined;
    const fake = {
      request: async (c: AxiosRequestConfig) => {
        captured = c;
        return { status: 200, data: { data: null } };
      },
    } as unknown as AxiosInstance;
    const svc = new EndpointService(new HttpClient(cfg, fake));

    await svc.remove(5, 'project-2', false);

    expect(captured?.method).toBe('delete');
    expect(captured?.url).toBe('/api/v1/api-details/5');
    expect(captured?.headers).toMatchObject({
      'X-Project-Id': 'project-2',
      'X-Branch-Id': '0',
    });
  });
});

describe('EndpointService.remove verify', () => {
  it('删后回查 404 -> 删除成功', async () => {
    const fake = {
      request: async (c: AxiosRequestConfig) => {
        if ((c.method || '').toLowerCase() === 'delete') return { status: 200, data: { data: null } };
        return { status: 404, data: { errorMessage: 'Not found' } }; // 回查 404
      },
    } as unknown as AxiosInstance;
    const svc = new EndpointService(new HttpClient(cfg, fake));
    await expect(svc.remove(5, undefined, true)).resolves.toEqual({ deleted: true });
  });

  it('删后回查遇非404错误(如302) -> 重抛,不误报成功', async () => {
    const fake = {
      request: async (c: AxiosRequestConfig) => {
        if ((c.method || '').toLowerCase() === 'delete') return { status: 200, data: { data: null } };
        return { status: 302, data: '' }; // 回查 302(端点不可用)
      },
    } as unknown as AxiosInstance;
    const svc = new EndpointService(new HttpClient(cfg, fake));
    await expect(svc.remove(5, undefined, true)).rejects.toThrowError(ApifoxError);
  });
});


describe('EndpointService ?? Apifox api-details ??', () => {
  it('create ?? form ?? api-details????????????????', async () => {
    let captured: AxiosRequestConfig | undefined;
    const fake = {
      request: async (c: AxiosRequestConfig) => {
        captured = c;
        return { status: 200, data: { data: { id: 77, name: 'x' } } };
      },
    } as unknown as AxiosInstance;
    const svc = new EndpointService(new HttpClient(cfg, fake));
    await svc.create({
      name: 'x', method: 'post', path: '/x', moduleId: 6, folderId: 8,
      parameters: { query: [{ name: 'limit', type: 'integer', required: true }] },
      requestBody: { jsonSchema: { type: 'object', properties: { id: { type: 'integer' } } } },
      responses: [{ code: 200, jsonSchema: { type: 'object' }, examples: [{ name: 'ok', value: { id: 1 } }] }],
      responseExamples: [{ name: 'ok', value: { id: 1 } }],
      commonParameters: [{ name: 'Authorization', in: 'header' }],
      branchId: 12,
      verify: false,
    });

    expect(captured?.url).toBe('/api/v1/api-details');
    expect(captured?.headers).toMatchObject({
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      'X-Project-Id': '1',
      'X-Branch-Id': '12',
    });
    const form = new URLSearchParams(String(captured?.data));
    expect(form.get('projectId')).toBe('1');
    expect(form.get('moduleId')).toBe('6');
    expect(form.get('folderId')).toBe('8');
    expect(form.get('parameters')).toContain('limit');
    expect(form.get('requestBody')).toContain('jsonSchema');
    expect(form.get('responses')).toContain('examples');
    expect(form.get('responseExamples')).toContain('ok');
    expect(form.get('commonParameters')).toContain('Authorization');
  });

  it('update ?? api-details/{id} ? form ????????????', async () => {
    let captured: AxiosRequestConfig | undefined;
    const fake = {
      request: async (c: AxiosRequestConfig) => {
        captured = c;
        return { status: 200, data: { data: { id: 5, name: 'updated' } } };
      },
    } as unknown as AxiosInstance;
    const svc = new EndpointService(new HttpClient(cfg, fake));
    await svc.update(5, {
      name: 'updated',
      responses: [{ code: 201, jsonSchema: { type: 'object' } }],
      responseChildren: [{ code: 201, name: 'data' }],
      responseExamples: [{ name: 'created', value: { ok: true } }],
      commonResponseStatus: [200, 201],
      auth: { type: 'bearer' },
      securityScheme: { type: 'http', scheme: 'bearer' },
      branchId: 3,
      verify: false,
    });

    expect(captured?.method).toBe('put');
    expect(captured?.url).toBe('/api/v1/api-details/5');
    expect(captured?.headers).toMatchObject({
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      'X-Project-Id': '1',
      'X-Branch-Id': '3',
    });
    const form = new URLSearchParams(String(captured?.data));
    expect(form.get('name')).toBe('updated');
    expect(form.get('responses')).toContain('jsonSchema');
    expect(form.get('responseChildren')).toContain('data');
    expect(form.get('responseExamples')).toContain('created');
    expect(form.get('commonResponseStatus')).toContain('201');
    expect(form.get('auth')).toContain('bearer');
    expect(form.get('securityScheme')).toContain('http');
  });

  it('get ?? api-details ????????', async () => {
    let captured: AxiosRequestConfig | undefined;
    const fake = {
      request: async (c: AxiosRequestConfig) => {
        captured = c;
        return { status: 200, data: { data: { id: 5 } } };
      },
    } as unknown as AxiosInstance;
    const svc = new EndpointService(new HttpClient({ ...cfg, defaultBranchId: '9' }, fake));
    await svc.get(5);
    expect(captured?.url).toBe('/api/v1/projects/1/http-apis/5');
    expect(captured?.headers).toMatchObject({ 'X-Branch-Id': '9' });
  });
});


describe('EndpointService ???????', () => {
  it('create ???????????', async () => {
    const requests: AxiosRequestConfig[] = [];
    const fake = {
      request: async (c: AxiosRequestConfig) => {
        requests.push(c);
        if ((c.method || '').toLowerCase() === 'post') return { status: 200, data: { data: { id: 88 } } };
        return { status: 200, data: { data: { id: 88, name: 'verified', method: 'POST', path: '/verified' } } };
      },
    } as unknown as AxiosInstance;
    const svc = new EndpointService(new HttpClient(cfg, fake));
    const result = await svc.create({ name: 'verified', method: 'post', path: '/verified' });
    expect(result.path).toBe('/verified');
    expect(requests.map((r) => r.method?.toLowerCase())).toEqual(['post', 'get']);
  });

  it('update ??????????????? ID ????', async () => {
    const requests: AxiosRequestConfig[] = [];
    const fake = {
      request: async (c: AxiosRequestConfig) => {
        requests.push(c);
        if ((c.method || '').toLowerCase() === 'put') return { status: 200, data: { success: true, data: null } };
        return { status: 200, data: { data: { id: 5, name: 'updated' } } };
      },
    } as unknown as AxiosInstance;
    const svc = new EndpointService(new HttpClient(cfg, fake));
    await expect(svc.update(5, { name: 'updated' })).resolves.toMatchObject({ id: 5, name: 'updated' });
    expect(requests.map((r) => r.method?.toLowerCase())).toEqual(['put', 'get']);
  });

  it('???????????????????', async () => {
    const fake = {
      request: async (c: AxiosRequestConfig) => {
        if ((c.method || '').toLowerCase() === 'put') return { status: 200, data: { data: null } };
        return { status: 200, data: { data: { id: 5, name: 'old' } } };
      },
    } as unknown as AxiosInstance;
    const svc = new EndpointService(new HttpClient(cfg, fake));
    await expect(svc.update(5, { name: 'new' })).rejects.toThrow(/\u6821\u9a8c\u5931\u8d25/);
  });
});
