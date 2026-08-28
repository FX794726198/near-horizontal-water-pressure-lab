import { existsSync, renameSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';

const repositoryName =
  process.env.GITHUB_REPOSITORY?.split('/')[1] ?? 'near-horizontal-water-pressure-lab';
const clientDirectory = join(process.cwd(), 'dist', 'client');
const prefixedDirectory = join(clientDirectory, repositoryName);
const generatedAssets = join(prefixedDirectory, '_next');
const publishedAssets = join(clientDirectory, '_next');

if (!existsSync(generatedAssets)) {
  throw new Error(`Expected GitHub Pages assets at ${generatedAssets}`);
}

if (existsSync(publishedAssets)) {
  throw new Error(`Refusing to replace existing output at ${publishedAssets}`);
}

renameSync(generatedAssets, publishedAssets);
rmdirSync(prefixedDirectory);

console.log(`Prepared static assets for /${repositoryName}/.`);
