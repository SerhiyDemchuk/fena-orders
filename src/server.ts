import { buildApp } from './app.js';
import { config } from './config.js';

const app = buildApp();

await app.listen({ port: config.PORT, host: '0.0.0.0' });
console.log(`Server started on http://localhost:${config.PORT}`);