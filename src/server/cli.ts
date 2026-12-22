import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createApp } from './index.js'
import { ConfigStore } from './store.js'
import { VERSION } from './version.js'

interface ParsedArgs {
  port: number
  host: string
  dataDir: string
  setPassword?: string
  help: boolean
  version: boolean
}

function defaultDataDir(): string {
  return (
    process.env.PRAYER_DATA_DIR ?? path.join(os.homedir(), '.local', 'share', 'prayer-timetable')
  )
}

function usage(): string {
  return `prayer-timetable ${VERSION}

Usage:
  prayer-timetable [options]

Options:
  -p, --port <port>          HTTP port (default: 3000, env PORT)
  -H, --host <host>          Bind address (default: 0.0.0.0, env HOST)
  -d, --data-dir <dir>       Config/logo/auth directory (default: ${defaultDataDir()})
      --set-password <pw>    Set the /admin password and exit
      --version              Print version and exit
  -h, --help                 Show this help

Environment:
  PORT, HOST, PRAYER_DATA_DIR, PRAYER_ADMIN_PASSWORD
`
}

function parseArgs(argv: string[]): ParsedArgs {
  const result: ParsedArgs = {
    port: Number(process.env.PORT ?? 3000),
    host: process.env.HOST ?? '0.0.0.0',
    dataDir: defaultDataDir(),
    help: false,
    version: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    const next = (): string => {
      const value = argv[++i]
      if (value === undefined) throw new Error(`${arg} requires a value`)
      return value
    }
    switch (arg) {
      case '-p':
      case '--port':
        result.port = Number(next())
        break
      case '-H':
      case '--host':
        result.host = next()
        break
      case '-d':
      case '--data-dir':
        result.dataDir = next()
        break
      case '--set-password':
        result.setPassword = next()
        break
      case '--version':
      case '-v':
        result.version = true
        break
      case '-h':
      case '--help':
        result.help = true
        break
      default:
        if (arg.startsWith('--port=')) result.port = Number(arg.slice(7))
        else if (arg.startsWith('--host=')) result.host = arg.slice(7)
        else if (arg.startsWith('--data-dir=')) result.dataDir = arg.slice(11)
        else if (arg.startsWith('--set-password=')) result.setPassword = arg.slice(15)
        else throw new Error(`Unknown argument: ${arg}`)
    }
  }
  if (!Number.isInteger(result.port) || result.port < 0 || result.port > 65535) {
    throw new Error(`Invalid port: ${result.port}`)
  }
  return result
}

function main(): void {
  let args: ParsedArgs
  try {
    args = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error((error as Error).message)
    console.error(usage())
    process.exitCode = 2
    return
  }
  if (args.help) {
    console.log(usage())
    return
  }
  if (args.version) {
    console.log(VERSION)
    return
  }

  const dataDir = path.resolve(args.dataDir)
  if (args.setPassword !== undefined) {
    const store = new ConfigStore(dataDir)
    store.setPassword(args.setPassword)
    console.log(`Admin password updated in ${dataDir}`)
    return
  }

  const bundle = createApp({
    dataDir,
    adminPassword: process.env.PRAYER_ADMIN_PASSWORD,
    logger: console,
  })
  const server = http.createServer(bundle.app)
  server.on('error', (error) => {
    console.error('[server] listen error', error)
    bundle.close()
    process.exitCode = 1
  })
  server.listen(args.port, args.host, () => {
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : args.port
    console.log(`Prayer timetable v${VERSION}`)
    console.log(`  Kiosk:  http://${args.host === '0.0.0.0' ? 'localhost' : args.host}:${port}/`)
    console.log(
      `  Admin:  http://${args.host === '0.0.0.0' ? 'localhost' : args.host}:${port}/admin`,
    )
    console.log(`  Data:   ${dataDir}`)
  })

  const shutdown = (): void => {
    bundle.close()
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 2000).unref()
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

main()
