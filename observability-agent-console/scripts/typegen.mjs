// Runs the Rayfin CLI's own functions type generator (the same routine `rayfin dev` runs) without a dev session.
// It writes packages/functions/src/types.ts and runtimemetadata.json from the udf.func() registrations.
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const generator = resolve('node_modules/@microsoft/rayfin-cli/dist/utils/functions-types-generator.js');
const { generateFunctionsTypes } = await import(pathToFileURL(generator).href);
await generateFunctionsTypes(resolve('packages/functions'));
console.log('types.ts and runtimemetadata.json regenerated');
