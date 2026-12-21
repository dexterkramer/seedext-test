import { pino, type DestinationStream, type LevelWithSilent } from 'pino';

const sensitive = [
  // Pino also copies err.message into msg when no message was supplied.
  'msg',
  'req',
  'res',
  'authorization',
  'cookie',
  'password',
  'token',
  'apiKey',
  'LLM_API_KEY',
  'DATABASE_URL',
  'RABBITMQ_URL',
  'headers',
  'body',
  'transcript',
  'prompt',
  'rawOutput',
  'input',
  'output',
  'messages',
  'query',
  'text',
  'stack',
  'api_key',
  'secret',
  'credentials',
  'providerError',
  'config',
  'err',
  'error',
];

export function createLogger(level: LevelWithSilent, stream?: DestinationStream) {
  return pino(
    {
      level,
      redact: { paths: sensitive.flatMap((field) => [field, '*.' + field]), censor: '[redacted]' },
    },
    stream ?? process.stdout,
  );
}
export * from './operations.js';
