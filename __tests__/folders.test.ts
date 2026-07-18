import { describe, it, expect } from 'vitest';
import type { AxiosInstance, AxiosRequestConfig } from 'axios';
import { HttpClient } from '../src/apifox/http';
import { ProjectService } from '../src/apifox/projects';
import { EndpointService } from '../src/apifox/endpoints';
import { ImportExportService } from '../src/apifox/importExport';
import { FolderService } from '../src/apifox/folders';
import { AppConfig } from '../src/config';

const cfg: AppConfig = {
  accessToken: 'tok',
  defaultProjectId: '1',
  baseURL: 'https://api.test',
  apiVersion: '2024-03-28',
};

const MODULES = [{ id: 1, name: 'ModA' }];
const DIRECT_FOLDERS = [
  { id: 900, name: '根目录', type: 'root', moduleId: 1, parentId: 0 },
  { id: 111, name: 'FolderA', type: 'http', moduleId: 1, parentId: 0 },
  { id: 222, name: 'FolderB', type: 'http', moduleId: 1, parentId: 111 },
];

function buildFolderService(
  directFolders = DIRECT_FOLDERS,
  responseBody: 'wrapped' | 'direct' = 'wrapped'
): FolderService {
  const fake = {
    request: async (c: AxiosRequestConfig) => {
      const url = c.url || '';
      if (url.endsWith('/modules')) return { status: 200, data: { data: MODULES } };
      if (url.endsWith('/projects/1/api-detail-folders')) {
        expect(c.params).toEqual({ moduleId: 1 });
        expect(c.headers).toMatchObject({ 'X-Project-Id': '1', 'X-Branch-Id': '0' });
        return {
          status: 200,
          data: responseBody === 'wrapped' ? { success: true, data: directFolders } : directFolders,
        };
      }
      return { status: 404, data: { errorMessage: 'not found' } };
    },
  } as unknown as AxiosInstance;

  const http = new HttpClient(cfg, fake);
  const projects = new ProjectService(http);
  const endpoints = new EndpointService(http);
  const ie = new ImportExportService(http);
  return new FolderService(http, projects, endpoints, ie);
}

describe('FolderService.listFolders', () => {
  it('直接列出空目录和嵌套空目录，并排除根目录', async () => {
    const folders = await buildFolderService().listFolders('ModA');

    expect(folders).toEqual([
      { moduleId: 1, moduleName: 'ModA', folderId: 111, folderName: 'FolderA', folderPath: 'FolderA' },
      {
        moduleId: 1,
        moduleName: 'ModA',
        folderId: 222,
        folderName: 'FolderB',
        folderPath: 'FolderA/FolderB',
      },
    ]);
  });

  it('在循环和孤儿父引用下构造有限且以自身名称结尾的路径', async () => {
    const unusualFolders = [
      { id: 301, name: 'CycleA', type: 'http', moduleId: 1, parentId: 302 },
      { id: 302, name: 'CycleB', type: 'http', moduleId: 1, parentId: 301 },
      { id: 303, name: 'Orphan', type: 'http', moduleId: 1, parentId: 999 },
    ];

    const folders = await buildFolderService(unusualFolders).listFolders('ModA');

    expect(folders).toHaveLength(3);
    for (const folder of folders) {
      expect(folder.folderPath.split('/').length).toBeLessThanOrEqual(unusualFolders.length);
      expect(folder.folderPath.endsWith(folder.folderName)).toBe(true);
    }
  });

  it('接受未包装的目录数组响应', async () => {
    const folders = await buildFolderService(DIRECT_FOLDERS, 'direct').listFolders('ModA');

    expect(folders.map((folder) => folder.folderId)).toEqual([111, 222]);
  });
});

describe('FolderService.findFolder', () => {
  it('精确匹配目录名', async () => {
    const r = await buildFolderService().findFolder('ModA', 'FolderA');
    expect(r.folderId).toBe(111);
    expect(r.moduleId).toBe(1);
    expect(r.projectId).toBe('1');
  });

  it('多级路径用最后一段匹配', async () => {
    const r = await buildFolderService().findFolder('ModA', 'FolderB');
    expect(r.folderId).toBe(222);
  });

  it('模块名大小写/空格宽松匹配', async () => {
    const r = await buildFolderService().findFolder('  moda ', 'FolderA');
    expect(r.moduleId).toBe(1);
  });

  it('目录不存在 -> 抛错并列出可用目录', async () => {
    await expect(buildFolderService().findFolder('ModA', 'Nope')).rejects.toThrowError(/未找到目录/);
  });
});

describe('FolderService.createFolder', () => {
  function createService(options: {
    createData?: unknown;
    listedFolders?: typeof DIRECT_FOLDERS;
    capture?: AxiosRequestConfig[];
  } = {}): FolderService {
    const capture = options.capture ?? [];
    const fake = {
      request: async (c: AxiosRequestConfig) => {
        capture.push(c);
        const url = c.url || '';
        if (url.endsWith('/modules')) return { status: 200, data: { data: MODULES } };
        if (url === '/api/v1/api-detail-folders' && c.method === 'post') {
          return {
            status: 200,
            data: options.createData ?? {
              success: true,
              data: { id: 333, name: 'PDP 运营位', type: 'http', moduleId: 1, parentId: 0 },
            },
          };
        }
        if (url.endsWith('/projects/1/api-detail-folders')) {
          return {
            status: 200,
            data: {
              success: true,
              data: options.listedFolders ?? [
                ...DIRECT_FOLDERS,
                { id: 333, name: 'PDP 运营位', type: 'http', moduleId: 1, parentId: 0 },
              ],
            },
          };
        }
        return { status: 404, data: { errorMessage: 'not found' } };
      },
    } as unknown as AxiosInstance;

    const http = new HttpClient(cfg, fake);
    return new FolderService(
      http,
      new ProjectService(http),
      new EndpointService(http),
      new ImportExportService(http)
    );
  }

  it('创建 HTTP 目录并通过直接目录列表回查', async () => {
    const capture: AxiosRequestConfig[] = [];
    const result = await createService({ capture }).createFolder({
      name: ' PDP 运营位 ',
      moduleId: 1,
    });

    const post = capture.find((request) => request.url === '/api/v1/api-detail-folders')!;
    expect(post.headers).toMatchObject({ 'X-Project-Id': '1', 'X-Branch-Id': '0' });
    expect(String(post.data)).toContain('name=PDP+%E8%BF%90%E8%90%A5%E4%BD%8D');
    expect(String(post.data)).toContain('moduleId=1');
    expect(String(post.data)).toContain('parentId=0');
    expect(String(post.data)).toContain('type=http');
    expect(result).toEqual({
      projectId: '1',
      moduleId: 1,
      folderId: 333,
      moduleName: 'ModA',
      folderName: 'PDP 运营位',
      parentId: 0,
      folderPath: 'PDP 运营位',
    });
  });

  it('支持通过 moduleName 解析模块', async () => {
    const result = await createService().createFolder({ name: 'PDP 运营位', moduleName: 'ModA' });
    expect(result.moduleId).toBe(1);
  });

  it.each([
    [{ name: '  ', moduleId: 1 }, /目录名称/],
    [{ name: 'A' }, /moduleId.*moduleName/],
    [{ name: 'A', moduleId: 1, parentId: -1 }, /parentId/],
    [{ name: 'A', moduleId: 1, parentId: 1.5 }, /parentId/],
    [{ name: 'A', moduleId: 1, branchId: -1 }, /branchId/],
    [{ name: 'A', moduleId: 1, branchId: 'x' }, /branchId/],
  ] as const)('在请求前拒绝非法输入 %#', async (input, message) => {
    await expect(createService().createFolder(input)).rejects.toThrowError(message);
  });

  it('创建响应没有正整数 ID 时失败', async () => {
    await expect(
      createService({ createData: { success: true, data: { id: 0 } } }).createFolder({
        name: 'A',
        moduleId: 1,
      })
    ).rejects.toThrowError(/folderId/);
  });

  it('回查找不到新目录时失败', async () => {
    await expect(
      createService({ listedFolders: DIRECT_FOLDERS }).createFolder({ name: 'A', moduleId: 1 })
    ).rejects.toThrowError(/回查失败/);
  });

  it.each([
    [{ id: 333, name: '错误名称', type: 'http', moduleId: 1, parentId: 0 }],
    [{ id: 333, name: 'A', type: 'http', moduleId: 2, parentId: 0 }],
    [{ id: 333, name: 'A', type: 'http', moduleId: 1, parentId: 9 }],
    [{ id: 333, name: 'A', type: 'socket', moduleId: 1, parentId: 0 }],
  ])('回查身份字段不一致时失败 %#', async (created) => {
    await expect(
      createService({
        createData: { success: true, data: { id: 333 } },
        listedFolders: [created],
      }).createFolder({ name: 'A', moduleId: 1 })
    ).rejects.toThrowError(/回查失败/);
  });
});

describe('FolderService.removeFolder dryRun(子树统计)', () => {
  const APIS2 = [
    { id: 1, name: 'pa', method: 'get', path: '/p/a', folderId: 50 },
    { id: 2, name: 'pcb', method: 'get', path: '/p/c/b', folderId: 51 },
    { id: 3, name: 'other', method: 'get', path: '/other', folderId: 99 },
  ];
  const OPENAPI2 = {
    paths: {
      '/p/a': { get: { 'x-apifox-folder': 'P' } },
      '/p/c/b': { get: { 'x-apifox-folder': 'P/C' } },
      '/other': { get: { 'x-apifox-folder': 'Other' } },
    },
  };

  function svc(): FolderService {
    const fake = {
      request: async (c: AxiosRequestConfig) => {
        const url = c.url || '';
        const method = (c.method || 'get').toLowerCase();
        if (url.endsWith('/modules')) return { status: 200, data: { data: MODULES } };
        if (url.includes('/http-apis')) return { status: 200, data: { data: APIS2 } };
        if (url.endsWith('/export-openapi') && method === 'post') return { status: 200, data: OPENAPI2 };
        if (method === 'delete') return { status: 200, data: { success: true, data: null } };
        return { status: 404, data: { errorMessage: 'nf' } };
      },
    } as unknown as AxiosInstance;
    const http = new HttpClient(cfg, fake);
    const projects = new ProjectService(http);
    const endpoints = new EndpointService(http);
    const ie = new ImportExportService(http);
    return new FolderService(http, projects, endpoints, ie);
  }

  it('删父目录 dryRun：含子目录接口(includesSubfolders=true)', async () => {
    const r = (await svc().removeFolder(50, undefined, { dryRun: true, moduleId: 1 })) as any;
    expect(r.dryRun).toBe(true);
    expect(r.includesSubfolders).toBe(true);
    expect(r.affectedEndpoints.map((e: any) => e.path).sort()).toEqual(['/p/a', '/p/c/b']);
  });

  it('不传 moduleId：退化为直接子接口(includesSubfolders=false)', async () => {
    const r = (await svc().removeFolder(50, undefined, { dryRun: true })) as any;
    expect(r.includesSubfolders).toBe(false);
    expect(r.affectedEndpoints.map((e: any) => e.path)).toEqual(['/p/a']);
  });
});
