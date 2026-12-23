import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// `pnpm build` makes dist/index.html, one file that works from anywhere, even offline.
export default defineConfig({ base: './', plugins: [viteSingleFile()], build: { target: 'es2023' } })
