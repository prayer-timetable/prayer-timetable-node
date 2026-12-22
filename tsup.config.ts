import { defineConfig } from 'tsup'

export default defineConfig({
  entry: ['src/server/index.ts', 'src/server/cli.ts'],
  format: ['esm'],
  target: 'node20',
  platform: 'node',
  dts: true,
  sourcemap: true,
  clean: true,
  splitting: false,
  treeshake: true,
  external: ['express', 'prayer-timetable-lib'],
})
