import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createApp } from '../dist/index.js'

const root = process.cwd()
assert.ok(fs.existsSync(path.join(root, 'dist', 'index.js')), 'dist/index.js missing')
assert.ok(fs.existsSync(path.join(root, 'dist', 'cli.js')), 'dist/cli.js missing')
assert.ok(
  fs.existsSync(path.join(root, 'dist', 'public', 'index.html')),
  'dist/public/index.html missing',
)
assert.ok(
  fs.existsSync(path.join(root, 'dist', 'public', 'assets', 'app.js')),
  'frontend bundle missing',
)
assert.ok(fs.existsSync(path.join(root, 'dist', 'public', 'images', 'logo.png')), 'logo missing')
assert.ok(
  fs.existsSync(path.join(root, 'dist', 'public', 'fonts', 'Lato-Regular.ttf')),
  'fonts missing',
)

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const cliVersion = execFileSync(process.execPath, ['dist/cli.js', '--version'], {
  encoding: 'utf8',
}).trim()
assert.equal(cliVersion, pkg.version)
const binVersion = execFileSync(process.execPath, ['bin/prayer-timetable.js', '--version'], {
  encoding: 'utf8',
}).trim()
assert.equal(binVersion, pkg.version)

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prayer-timetable-smoke-'))
const bundle = createApp({
  dataDir,
  now: () => new Date('2026-01-15T12:00:00Z'),
  startTimers: false,
  adminPassword: 'smoke-password',
  publicDir: path.join(root, 'dist', 'public'),
  logger: { log: () => {}, warn: () => {}, error: () => {} },
})
const server = http.createServer(bundle.app)
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port
const base = `http://127.0.0.1:${port}`
try {
  const health = await (await fetch(`${base}/api/health`)).json()
  assert.equal(health.ok, true)
  assert.equal(health.version, pkg.version)

  const index = await fetch(`${base}/`)
  assert.equal(index.status, 200)
  const html = await index.text()
  assert.match(html, /assets\/app\.js/)
  assert.match(html, /<div id="app"><\/div>/)

  const appJs = await fetch(`${base}/assets/app.js`)
  assert.equal(appJs.status, 200)
  assert.match(appJs.headers.get('content-type') ?? '', /javascript/)

  const css = await fetch(`${base}/assets/index.css`)
  assert.equal(css.status, 200)
  assert.match(css.headers.get('content-type') ?? '', /css/)

  const state = await (await fetch(`${base}/api/state`)).json()
  assert.equal(state.version, pkg.version)
  assert.equal(state.days.today.prayers.length, 6)
  assert.equal(state.themes.length, 13)
  assert.equal(state.cities.length, 28)

  const admin = await fetch(`${base}/api/admin/config`, {
    headers: {
      authorization: `Basic ${Buffer.from('admin:smoke-password').toString('base64')}`,
    },
  })
  assert.equal(admin.status, 200)
  const config = await admin.json()
  assert.equal(config.status.version, pkg.version)

  const adminPage = await fetch(`${base}/admin`, {
    headers: {
      authorization: `Basic ${Buffer.from('admin:smoke-password').toString('base64')}`,
    },
  })
  assert.equal(adminPage.status, 200)

  const logo = await fetch(`${base}/api/logo`)
  assert.equal(logo.status, 200)
  assert.match(logo.headers.get('content-type') ?? '', /image\/png/)
  await logo.arrayBuffer()
} finally {
  bundle.close()
  await new Promise((resolve) => server.close(() => resolve()))
  fs.rmSync(dataDir, { recursive: true, force: true })
}

console.log('smoke test passed')
