import assert from 'node:assert/strict';
function record(value: unknown): asserts value is Record<string, unknown> {
  assert.ok(value !== null && typeof value === 'object' && !Array.isArray(value));
}

export function http(base: string) {
  const forbiddenHeaders = { 'x-organization-id': 'org-trois-rivieres', 'x-role': 'ADMIN' };

  return async function request(
    path: string,
    user?: string,
    input?: unknown,
    error?:
      | 'UNAUTHORIZED'
      | 'BAD_REQUEST'
      | 'FORBIDDEN'
      | 'NOT_FOUND'
      | 'CONFLICT'
      | 'INTERNAL_SERVER_ERROR',
  ): Promise<unknown> {
    const url = new URL('/trpc/' + path, base);
    const mutation = [
      'items.create',
      'items.update',
      'shares.grant',
      'shares.revoke',
      'extraction.request',
      'extraction.retry',
    ].includes(path);
    if (!mutation && input !== undefined) url.searchParams.set('input', JSON.stringify(input));
    const headers = new Headers(forbiddenHeaders);
    if (user) headers.set('x-demo-user-id', user);
    if (mutation) headers.set('content-type', 'application/json');
    const response = await fetch(url, {
      method: mutation ? 'POST' : 'GET',
      body: mutation ? JSON.stringify(input) : undefined,
      headers,
      signal: AbortSignal.timeout(6000),
    });
    assert.match(response.headers.get('cache-control') ?? '', /no-store/);
    const body = await response.json();
    record(body);
    if (error) {
      const status = {
        UNAUTHORIZED: 401,
        BAD_REQUEST: 400,
        FORBIDDEN: 403,
        NOT_FOUND: 404,
        CONFLICT: 409,
        INTERNAL_SERVER_ERROR: 500,
      }[error];
      assert.equal(response.status, status, path);
      assert.deepEqual(Object.keys(body), ['error']);
      record(body.error);
      assert.equal(body.error.message, error);
      assert.deepEqual(body.error.data, {
        code: error,
        httpStatus: status,
        requestId: response.headers.get('x-request-id'),
      });
      return;
    }
    assert.equal(response.status, 200, path);
    assert.deepEqual(Object.keys(body), ['result']);
    record(body.result);
    assert.deepEqual(Object.keys(body.result), ['data']);
    return body.result.data;
  };
}
