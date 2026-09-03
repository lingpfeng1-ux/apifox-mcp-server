import { describe, expect, it, vi } from 'vitest';
import { toolMap } from '../src/tools/registry';

describe('apifox_create_folder registry', () => {
  it('暴露约定的输入 schema', () => {
    const tool = toolMap.get('apifox_create_folder');
    expect(tool).toBeDefined();
    expect(tool?.inputSchema.required).toEqual(['name']);
    expect(tool?.inputSchema.properties).toHaveProperty('moduleId');
    expect(tool?.inputSchema.properties).toHaveProperty('moduleName');
    expect(tool?.inputSchema.properties).toHaveProperty('parentId');
    expect(tool?.inputSchema.properties).toHaveProperty('branchId');
    expect(tool?.inputSchema.properties).toHaveProperty('projectId');
  });

  it('将目录参数完整转发到 FolderService 一次', async () => {
    const createFolder = vi.fn().mockResolvedValue({ folderId: 333 });
    const tool = toolMap.get('apifox_create_folder')!;
    const args = {
      name: 'PDP 运营位',
      moduleId: 8219426,
      moduleName: '官网 H5',
      parentId: 0,
      branchId: 0,
      projectId: 8600764,
    };

    await tool.handler({ folders: { createFolder } } as any, args);

    expect(createFolder).toHaveBeenCalledTimes(1);
    expect(createFolder).toHaveBeenCalledWith(
      {
        name: 'PDP 运营位',
        moduleId: 8219426,
        moduleName: '官网 H5',
        parentId: 0,
        branchId: 0,
      },
      8600764
    );
  });
});

describe('apifox_create_endpoint target module', () => {
  it('通过 moduleName 解析 moduleId 并与 folderId 一起创建', async () => {
    const create = vi.fn().mockResolvedValue({ id: 1 });
    const findFolder = vi.fn().mockResolvedValue({ folderId: 333 });
    const resolveModule = vi.fn().mockResolvedValue({ id: 8219426 });
    const tool = toolMap.get('apifox_create_endpoint')!;
    expect(tool.inputSchema.properties).toHaveProperty('moduleId');

    await tool.handler(
      { endpoints: { create }, folders: { findFolder }, projects: { resolveModule } } as any,
      { name: 'x', method: 'POST', path: '/x', folderName: 'PDP 运营位', moduleName: '官网 H5' }
    );

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ folderId: 333, moduleId: 8219426 }),
      undefined
    );
  });
});


describe('??????? MCP schema', () => {
  it('parameters/requestBody/responses ??????????? string/Array', () => {
    for (const name of ['apifox_create_endpoint', 'apifox_update_endpoint']) {
      const tool = toolMap.get(name)!;
      const props = tool.inputSchema.properties as any;
      expect(props.parameters.properties).toHaveProperty('query');
      expect(props.parameters.properties.query.items.properties).toHaveProperty('name');
      expect(props.requestBody.properties).toHaveProperty('jsonSchema');
      expect(props.responses.type).toBe('array');
      expect(props.responses.items.properties).toHaveProperty('code');
      expect(props.responses.items.properties).toHaveProperty('jsonSchema');
      expect(props).toHaveProperty('responseExamples');
      expect(props).toHaveProperty('commonParameters');
      expect(props).toHaveProperty('securityScheme');
    }
  });
});
