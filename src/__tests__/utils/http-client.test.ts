import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import { createAtlassianClient, formatApiError } from '../../utils/http-client.js';

describe('createAtlassianClient', () => {
  beforeEach(() => {
    for (const key of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy']) {
      vi.stubEnv(key, undefined);
    }
    vi.stubEnv('ATLASSIAN_BASE_URL', 'https://test.atlassian.net');
    vi.stubEnv('ATLASSIAN_EMAIL', 'test@example.com');
    vi.stubEnv('ATLASSIAN_API_TOKEN', 'test-token');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('creates an authenticated client with the expected request limits', () => {
    const create = vi.spyOn(axios, 'create');
    const client = createAtlassianClient();

    expect(create).toHaveBeenCalledWith({
      baseURL: 'https://test.atlassian.net',
      auth: { username: 'test@example.com', password: 'test-token' },
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      timeout: 30000,
      maxRedirects: 5,
      validateStatus: expect.any(Function),
    });
    expect(client.defaults.validateStatus?.(499)).toBe(true);
    expect(client.defaults.validateStatus?.(500)).toBe(false);
  });

  it.each(['post', 'put'])(
    'sets JSON headers on %s via the request interceptor',
    async (method) => {
      const client = createAtlassianClient();
      const response = await client.request({
        method,
        url: '/example',
        headers: { 'Content-Type': 'text/plain' },
        adapter: async (config) => ({
          config,
          data: null,
          status: 200,
          statusText: 'OK',
          headers: {},
        }),
      });
      expect(response.config.headers.get('Content-Type')).toBe('application/json');
    }
  );

  it.each([
    ['ATLASSIAN_BASE_URL', undefined, 'Missing required environment variables'],
    ['ATLASSIAN_EMAIL', undefined, 'Missing required environment variables'],
    ['ATLASSIAN_API_TOKEN', undefined, 'Missing required environment variables'],
    ['ATLASSIAN_BASE_URL', 'invalid-url', 'Invalid ATLASSIAN_BASE_URL format'],
    ['ATLASSIAN_BASE_URL', 'ftp://example.com', 'Base URL must use http or https protocol'],
    ['ATLASSIAN_EMAIL', 'invalid-email', 'Invalid ATLASSIAN_EMAIL format'],
  ] as const)('rejects %s set to %s', (variable, value, message) => {
    vi.stubEnv(variable, value);
    expect(() => createAtlassianClient()).toThrow(message);
  });

  it('accepts valid HTTP URLs', () => {
    vi.stubEnv('ATLASSIAN_BASE_URL', 'http://test.atlassian.net');
    expect(createAtlassianClient().defaults.baseURL).toBe('http://test.atlassian.net');
  });
});

describe('formatApiError', () => {
  it.each([
    [401, {}, 'Authentication failed. Please check your API token and email.'],
    [403, {}, 'Access forbidden. Your API token may not have the required permissions.'],
    [404, {}, 'Resource not found. Please check the ID or key provided.'],
    [429, {}, 'Rate limit exceeded. Please try again later.'],
    [500, { message: 'Internal server error' }, 'API Error (500): Internal server error'],
  ] as const)('formats HTTP %i responses', (status, data, expected) => {
    const error = { isAxiosError: true, response: { status, data } };
    expect(formatApiError(error)).toBe(expected);
  });

  it('formats network errors', () => {
    const error = { isAxiosError: true, request: {}, message: 'Network Error' };
    expect(formatApiError(error)).toBe(
      'Network error: Unable to reach Atlassian API. Network Error'
    );
  });

  it('preserves an unknown error message', () => {
    expect(formatApiError(new Error('Unknown error'))).toBe('Unknown error');
  });
});
