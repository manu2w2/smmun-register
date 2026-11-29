import staticAdapter from '@sveltejs/adapter-static';
import vercelAdapter from '@sveltejs/adapter-vercel';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const pagesPath = loadEnv(mode, '.', 'PAGES_').PAGES_BASE_PATH?.replace(/^\//, '');

  const hosted = mode === 'hosted';
  return {
    define: {
      'import.meta.env.PANEL_HOSTED': JSON.stringify(hosted),
      'import.meta.env.LOCAL_CATALOG_BUILD': JSON.stringify(!hosted && !pagesPath)
    },
    server: {
      host: 'localhost', port: 5173, strictPort: true,
      fs: {
        // Conserva las exclusiones de Vite y protege los archivos operativos del catálogo.
        deny: ['.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**',
          'smmun-registro-*.json', '**/outputs/**', '**/exports/**', '**/supabase/.temp/**']
      }
    },
    plugins: [
      sveltekit({
        adapter: hosted ? vercelAdapter({ runtime: 'nodejs24.x' }) : staticAdapter({ strict: false }),
        paths: { base: pagesPath ? `/${pagesPath}` : '' },
        preprocess: vitePreprocess()
      })
    ]
  };
});
