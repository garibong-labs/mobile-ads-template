import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig(({ command, isPreview }) => {
  if (isPreview) throw new Error('Use npm run dev:toss for the local mock; a packaged build requires Toss.');
  if (command !== 'serve') throw new Error('Use npm run build:toss -- <demo|live> <appName>');
  return {
    root: fileURLToPath(new URL('./', import.meta.url)),
    envDir: false,
    define: { __ADS__: JSON.stringify({ platform: 'toss', mode: 'mock', ids: ['mock-list', 'mock-feed', 'mock-interstitial', 'mock-reward'] }) },
  };
});
