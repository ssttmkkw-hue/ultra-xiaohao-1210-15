// Validates every content table (ids, references, coordinates). usage: npm run check:content
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
const { validateContent } = await server.ssrLoadModule('/src/content/validate.ts');
const problems = validateContent();
await server.close();
console.log(problems.length ? problems.map((p) => '✗ ' + p).join('\n') : '✓ 内容数据检查通过');
process.exit(problems.length ? 1 : 0);
