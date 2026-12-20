import { applicationName } from '@seedext/contracts';
import { createServer } from './server.js';

const address = await createServer().listen({ host: '127.0.0.1', port: 3000 });
console.log(`${applicationName.enum.api} listening at ${address}`);
