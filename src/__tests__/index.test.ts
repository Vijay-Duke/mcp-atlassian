import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { confluenceTools } from '../confluence/tools.js';
import { jiraTools } from '../jira/tools.js';

describe('Atlassian MCP server', () => {
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  const get = vi.fn();

  beforeAll(async () => {
    vi.stubEnv('ATLASSIAN_BASE_URL', 'https://test.atlassian.net');
    vi.stubEnv('ATLASSIAN_EMAIL', 'test@example.com');
    vi.stubEnv('ATLASSIAN_API_TOKEN', 'test-token');

    // Exercise real SDK negotiation and tool registration without opening stdio or making requests.
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    vi.doMock('@modelcontextprotocol/sdk/server/stdio.js', () => ({
      StdioServerTransport: function StdioServerTransport() {
        return serverTransport;
      },
    }));
    vi.doMock('../utils/http-client.js', () => ({
      createAtlassianClient: () => ({ get, defaults: { baseURL: process.env.ATLASSIAN_BASE_URL } }),
    }));

    // The CLI installs process-wide exit handlers. Keep the test worker's handlers intact.
    const on = vi.spyOn(process, 'on').mockReturnValue(process);
    try {
      await import('../index.js');
    } finally {
      on.mockRestore();
    }
    await client.connect(clientTransport);
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    vi.doUnmock('@modelcontextprotocol/sdk/server/stdio.js');
    vi.doUnmock('../utils/http-client.js');
    await client.close();
  });

  it('announces its name and tool capability', () => {
    expect(client.getServerVersion()?.name).toBe('mcp-atlassian');
    expect(client.getServerCapabilities()?.tools).toBeDefined();
  });

  it('lists every Confluence and Jira tool exactly once', async () => {
    const { tools } = await client.listTools();
    const names = tools.map((tool) => tool.name);
    expect(names.sort()).toEqual(
      [...confluenceTools, ...jiraTools].map((tool) => tool.name).sort()
    );
    expect(new Set(names).size).toBe(names.length);
  });

  it.each([
    ['get_jira_current_user', '/rest/api/3/myself'],
    ['get_confluence_current_user', '/api/user/current'],
  ])('routes %s to its Atlassian endpoint', async (name, endpoint) => {
    get.mockResolvedValueOnce({ data: { displayName: 'Example User', accountId: 'example' } });
    const result = await client.callTool({ name, arguments: {} });
    expect(get).toHaveBeenLastCalledWith(endpoint);
    expect(result.isError).not.toBe(true);
    expect(JSON.stringify(result.content)).toContain('Example User');
  });
});
