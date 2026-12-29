import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { defineConfig } from 'vitest/config'

const OUT: Record<string, string> = { e2e: 'dist-test', framed: 'dist-framed' }

export default defineConfig(({ mode }) => ({
  // Relative paths, so the build works from any folder or host.
  base: './',
  plugins: [react(), tailwindcss(), ...(mode === 'framed' ? [viteSingleFile()] : [])],
  build: { outDir: OUT[mode] ?? 'dist', chunkSizeWarningLimit: 800 },
  test: { testTimeout: 20_000 },
}))
