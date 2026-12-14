// Bundles src/cli.ts into dist/rnw-agent.mjs and src/client.ts into dist/client.cjs (with dist/client.d.ts), each with every dependency.
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { build, type BuildOptions, type Plugin } from 'esbuild'
import ts from 'typescript'

// webdriverio requires or reads these by runtime path, which a bundle with no node_modules beside it cannot do.
const rewrites: { file: RegExp; from: string; to: string }[] = [
  // rnw-agent always passes a port, so remote() picks the 'webdriver' protocol.
  { file: /webdriverio[\\/]build[\\/]index\.js$/, from: 'require(automationProtocol)', to: "require('webdriver')" },
  {
    file: /webdriverio[\\/]build[\\/]commands[\\/](browser|element)[\\/]react\$\$?\.js$/,
    from: "fs_1.default.readFileSync(require.resolve('resq'))",
    to: "require('resq-script')",
  },
]

const staticRequires: Plugin = {
  name: 'static-requires',
  setup: (builder) => {
    for (const { file, from, to } of rewrites) {
      builder.onLoad({ filter: file }, (args) => {
        const source = fs.readFileSync(args.path, 'utf8')
        if (!source.includes(from)) {
          throw new Error(`${from} not found in ${args.path}`)
        }
        return { contents: source.replaceAll(from, to), loader: 'js' }
      })
    }
    // Relative: esbuild writes this path into the bundle, which must not change with the clone's folder.
    builder.onResolve({ filter: /^resq-script$/ }, (args) => ({
      path: path.relative(process.cwd(), createRequire(args.importer).resolve('resq')).replaceAll('\\', '/'),
      namespace: 'text',
    }))
    builder.onLoad({ filter: /.*/, namespace: 'text' }, (args) => ({
      contents: fs.readFileSync(args.path, 'utf8'),
      loader: 'text',
    }))
  },
}

// Only the DevTools protocol, getPuppeteer and mock use these, and devtools calls require.resolve as it loads.
const noPuppeteer: Plugin = {
  name: 'no-puppeteer',
  setup: (builder) => {
    builder.onResolve({ filter: /^(devtools|puppeteer-core)$/ }, (args) => ({ path: args.path, namespace: 'stub' }))
    builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'module.exports = {}', loader: 'js' }))
  },
}

// The server reads only `version`: a devDependency or script edit must not change the committed bundle.
const versionOnly: Plugin = {
  name: 'version-only',
  setup: (builder) => {
    const own = path.resolve('package.json')
    builder.onLoad({ filter: /package\.json$/ }, (args) => {
      if (args.path !== own) {
        return undefined
      }
      const { version } = JSON.parse(fs.readFileSync(own, 'utf8'))
      return { contents: JSON.stringify({ version }), loader: 'json' }
    })
  },
}

const shared: BuildOptions = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  plugins: [staticRequires, noPuppeteer, versionOnly],
  logLevel: 'warning',
}

await build({
  ...shared,
  entryPoints: ['src/cli.ts'],
  outfile: 'dist/rnw-agent.mjs',
  format: 'esm',
  banner: { js: "import { createRequire } from 'node:module'\nconst require = createRequire(import.meta.url)" }, // CommonJS dependencies call require for Node built-ins
})

// CommonJS: Jest loads it without its experimental ESM mode.
await build({ ...shared, entryPoints: ['src/client.ts'], outfile: 'dist/client.cjs', format: 'cjs' })

const declaration = ts.transpileDeclaration(fs.readFileSync('src/client.ts', 'utf8'), { fileName: 'client.ts' })
fs.writeFileSync('dist/client.d.ts', declaration.outputText)
