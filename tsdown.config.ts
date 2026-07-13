import { copyFile, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'tsdown'

const __dirname = dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  minify: false,
  deps: {
    onlyBundle: [/.*/]
  },
  outputOptions: { codeSplitting: false },
  shims: true,
  hooks: {
    'build:done': async () => {
      const src = resolve(__dirname, 'docs/toolchain-intro.html')
      const destDir = resolve(__dirname, 'dist/webserver')
      const dest = resolve(destDir, 'index.html')
      await mkdir(destDir, { recursive: true })
      await copyFile(src, dest)
      console.log(`[tsdown] copied docs/toolchain-intro.html -> dist/webserver/index.html`)
    }
  }
})
