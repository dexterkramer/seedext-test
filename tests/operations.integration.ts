import { fixtureIds } from './fixture-ids.js';
import { runStatus } from '../packages/contracts/src/extraction.js';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

async function until(description: string, check: () => Promise<boolean>) {
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await delay(800);
  }
  assert.fail(description);
}

test(
  'private operations, monitoring, durable outage recovery and SIGTERM',
  { timeout: 990000 },
  async (t) => {
    const project = 'seedext-test-' + randomUUID();
    function compose(...args: string[]) {
      return execFileSync(
        'docker',
        [
          'compose',
          '-p',
          project,
          '-f',
          'compose.yaml',
          '-f',
          'compose.observability.yaml',
          '--profile',
          'observability',
          ...args,
        ],
        {
          env: {
            ...process.env,
            SEED_EXT_API_PORT: '0',
            SEED_EXT_GRAFANA_PORT: '0',
            SIMULATOR_MODE: 'transient',
          },
          encoding: 'utf8',
          timeout: 650000,
          maxBuffer: 16000000,
          stdio: ['ignore', 'pipe', 'inherit'],
        },
      ).trim();
    }
    t.after(() => {
      compose('down', '--volumes', '--rmi', 'local');
    });
    compose(
      'up',
      '--build',
      '--wait',
      '--wait-timeout',
      '160',
      'api',
      'worker',
      'prometheus',
      'grafana',
    );
    function origin(service: string) {
      const address = compose('port', service, '3000');
      assert.match(address, /^127\.0\.0\.1:\d+$/);
      return 'http://' + address;
    }
    const base = origin('api');
    const grafana = origin('grafana');
    const get = (url: string) => fetch(url, { signal: AbortSignal.timeout(6000) });
    function internal(path: string) {
      return compose(
        'exec',
        '-T',
        'api',
        'node',
        '-e',
        'fetch(process.argv[1],{signal:AbortSignal.timeout(5500)}).then(async r=>console.log(r.status,await r.text()))',
        'http://' + path,
      );
    }
    const worker = () => internal('worker:9102/metrics');
    const ready = () => internal('worker:9102/health/ready');
    assert.equal((await get(base + '/metrics')).status, 404);
    assert.match(ready(), /^200 /);
    assert.match(worker(), /seedext_dependency_up\{dependency="temporal"\} 1/);
    await until('Grafana datasource reaches both Prometheus targets', async () => {
      try {
        const response = await get(
          grafana + '/api/datasources/proxy/uid/seedext/api/v1/query?query=up',
        );
        if (!response.ok) return false;
        const body = (await response.json()) as {
          data: { result: { metric: { job: string }; value: string[] }[] };
        };
        return ['api', 'worker'].every((job) =>
          body.data.result.some((row) => row.metric.job === job && row.value[1] === '1'),
        );
      } catch {
        return false;
      }
    });
    const uuid = fixtureIds(compose, 'seedext');
    const canary = 'private-canary-' + randomUUID();
    const meetingId = uuid('m-001');
    const headers = {
      'content-type': 'application/json',
      'x-demo-user-id': uuid('u-102'),
      'x-request-id': canary,
      authorization: 'Bearer ' + canary,
    };
    const request = () =>
      fetch(base + '/trpc/extraction.request', {
        method: 'POST',
        headers,
        body: JSON.stringify({ meetingId }),
        signal: AbortSignal.timeout(6000),
      });
    const denied = await fetch(
      base +
        '/trpc/meetings.get?input=' +
        encodeURIComponent(JSON.stringify({ meetingId: uuid('m-005') })),
      { headers },
    );
    assert.equal(denied.status, 404);
    const search = await fetch(
      base + '/trpc/search.items?input=' + encodeURIComponent(JSON.stringify({ query: canary })),
      { headers },
    );
    assert.equal(search.status, 200);
    const searchURL =
      base + '/trpc/search.items?input=' + encodeURIComponent(JSON.stringify({ query: canary }));
    for (let i = 1; i < 60; i++) assert.equal((await fetch(searchURL, { headers })).status, 200);
    assert.equal((await fetch(searchURL, { headers })).status, 429);
    assert.equal(
      (await fetch(searchURL, { headers: { ...headers, 'x-demo-user-id': uuid('u-103') } })).status,
      200,
    );
    compose('stop', 'rabbitmq', 'temporal');
    assert.match(ready(), /^503 /);
    const down = worker();
    for (const dependency of ['rabbitmq', 'temporal'])
      assert.ok(down.includes('dependency="' + dependency + '"} 0'));
    assert.equal((await get(base + '/health/ready')).status, 200);
    const response = await request();
    assert.equal(response.status, 200);
    const correlationId = response.headers.get('x-request-id');
    assert.ok(correlationId && correlationId !== canary);
    const { runId, state } = runStatus.parse(
      ((await response.json()) as { result: { data: unknown } }).result.data,
    );
    assert.equal(state, 'PENDING');
    assert.match(worker(), /measure="outbox_pending"\} 1/);
    for (let i = 1; i < 12; i++) assert.equal((await request()).status, 200);
    assert.equal((await request()).status, 429);
    const apiMetrics = internal('api:9101/metrics');
    assert.match(apiMetrics, /seedext_access_denials_total\{outcome="NOT_FOUND"\} 1/);
    assert.match(apiMetrics, /operation="extraction.request",outcome="TOO_MANY_REQUESTS"/);
    assert.ok(!apiMetrics.includes(canary) && !apiMetrics.includes(runId));
    compose('start', 'temporal');
    await until('Temporal namespace recovers', async () =>
      worker().includes('dependency="temporal"} 1'),
    );
    compose('start', 'rabbitmq');
    await until('broker consumer recovers', async () => ready().startsWith('200 '));
    await until('outbox delivery completes after recovery', async () => {
      const r = await fetch(
        base +
          '/trpc/extraction.status?input=' +
          encodeURIComponent(JSON.stringify({ meetingId, runId })),
        { headers, signal: AbortSignal.timeout(6000) },
      );
      return (
        runStatus.parse(((await r.json()) as { result: { data: unknown } }).result.data).state ===
        'COMPLETED'
      );
    });
    const recovered = worker();
    assert.match(recovered, /layer="job",operation="extract",outcome="completed"/);
    assert.match(recovered, /layer="simulator",operation="primary",outcome="valid"/);
    assert.match(recovered, /measure="outbox_pending"\} 0/);
    assert.match(recovered, /measure="completed"\} 1/);
    assert.match(recovered, /measure="charged_input_tokens"\} [1-9]/);
    assert.match(recovered, /seedext_activity_retries_total\{operation="simulateExtraction"\} 1/);
    for (const value of [canary, runId, correlationId, meetingId, uuid('u-102')])
      assert.ok(!recovered.includes(value) && !apiMetrics.includes(value));
    compose('stop', 'postgres');
    assert.equal((await get(base + '/health/live')).status, 200);
    assert.equal((await get(base + '/health/ready')).status, 503);
    assert.match(internal('api:9101/metrics'), /dependency="postgres"\} 0/);
    assert.match(worker(), /dependency="postgres"\} 0/);
    compose('start', 'postgres');
    await until('API database recovers', async () => (await get(base + '/health/ready')).ok);
    await until('worker database recovers', async () => ready().startsWith('200 '));
    compose('stop', 'api', 'worker');
    for (const service of ['api', 'worker']) {
      const logs = compose('logs', '--no-log-prefix', service);
      for (const value of [
        canary,
        meetingId,
        uuid('u-102'),
        'postgresql://',
        'amqp://',
        'local-demo',
      ])
        assert.ok(!logs.includes(value));
      assert.ok(logs.includes(correlationId) && logs.includes(runId));
      assert.ok(logs.includes(service === 'worker' ? 'worker.stopped' : 'api.stopping'));
      if (service === 'worker')
        assert.ok(
          logs.includes('extraction:' + runId + ':1') && logs.includes('activity.finished'),
        );
      assert.equal(compose('ps', '-a', '--format', '{{.ExitCode}}', service), '0');
    }
    await t.test(
      'OpenAI overlay selects both profiles and mounts a synthetic key only in the worker',
      () => {
        const options = [
          'compose',
          '-p',
          project,
          '-f',
          'compose.yaml',
          '-f',
          'compose.openai.yaml',
        ];
        const env = { ...process.env, SEEDEXT_OPENAI_KEY: canary };
        const run = (...args: string[]) =>
          execFileSync('docker', [...options, ...args], { env, encoding: 'utf8', timeout: 60000 });
        const config = run('config', '--format', 'json');
        assert.ok(!config.includes(canary));
        const { services } = JSON.parse(config);
        assert.equal(services.api.environment.EXTRACTOR_MODE, 'llm');
        assert.equal(services.worker.environment.EXTRACTOR_MODE, 'llm');
        for (const [name, service] of Object.entries(services)) {
          if (name !== 'worker') assert.ok(!Object.hasOwn(service as object, 'secrets'));
        }
        // Run only the compiled config reader. No workflow or model client starts.
        const check = `
        import { workerConfig } from './apps/worker/dist/config.js';
        const c = workerConfig(process.env);
        if (c.EXTRACTOR_MODE !== 'llm' || c.LLM_MODEL !== 'gpt-4.1-mini' ||
            !c.LLM_API_KEY.startsWith('private-canary-') ||
            process.env.SEEDEXT_OPENAI_KEY || process.env.LLM_API_KEY) process.exit(1);
        console.log('mounted');
      `;
        assert.equal(
          run(
            'run',
            '--rm',
            '--no-deps',
            '-T',
            'worker',
            'node',
            '--input-type=module',
            '-e',
            check,
          ).trim(),
          'mounted',
        );
        execFileSync(
          'docker',
          [...options, 'exec', '-T', 'postgres', 'psql', '-U', 'seedext', '-d', 'seedext'],
          {
            env,
            input: readFileSync('scripts/openai/m004.sql'),
            timeout: 15000,
          },
        );
      },
    );
  },
);
