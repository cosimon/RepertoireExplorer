import { mkdir, writeFile } from 'node:fs/promises';
import { siteFiles } from './site.mjs';

const output = new URL('../dist/', import.meta.url);
await mkdir(output, { recursive: true });
for (const [name, data] of await siteFiles()) {
  await writeFile(new URL(name, output), data);
}
