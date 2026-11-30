import { fileURLToPath, URL } from 'node:url'
import { createHash } from 'node:crypto'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { readSupabaseConfig } from './src/lib/supabase/config.ts'
import {
  createPwaManifest,
  createServiceWorkerSource,
} from './src/app/pwa/pwa-build.ts'

function pwaBuildPlugin(): Plugin {
  return {
    name: 'murr-pwa-assets',
    apply: 'build',
    generateBundle(_options, bundle) {
      const appAssets = [
        './index.html',
        ...Object.keys(bundle).map((fileName) => `./${fileName}`),
      ]
        .filter((fileName) => fileName !== 'service-worker.js')
        .sort()
        .filter((fileName, index, files) => files.indexOf(fileName) === index)
      const version = createHash('sha256')
        .update(appAssets.join('\n'))
        .digest('hex')
        .slice(0, 12)

      this.emitFile({
        type: 'asset',
        fileName: 'manifest.webmanifest',
        source: `${JSON.stringify(createPwaManifest(), null, 2)}\n`,
      })
      this.emitFile({
        type: 'asset',
        fileName: 'service-worker.js',
        source: createServiceWorkerSource(version, appAssets),
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  // Refuse unexpected VITE_* names before Vite can expose them in the bundle.
  readSupabaseConfig(loadEnv(mode, process.cwd(), 'VITE_'))

  return {
    base: './',
    plugins: [react(), tailwindcss(), pwaBuildPlugin()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        // zod-контракты, общие с Edge Functions.
        '@contracts': fileURLToPath(
          new URL('./supabase/functions/_shared/contracts', import.meta.url),
        ),
      },
    },
    build: { sourcemap: false },
  }
})
