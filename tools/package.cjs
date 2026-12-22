const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { execFileSync } = require('node:child_process')

function findCargo() {
  const homeBin = path.join(os.homedir(), '.cargo', 'bin', 'cargo.exe')
  if (fs.existsSync(homeBin)) return homeBin
  return 'cargo'
}

function pack() {
  const root = path.resolve(__dirname, '..')
  const manifest = path.join(root, 'desktop-wv2', 'Cargo.toml')
  const cargo = findCargo()
  const cargoDir = path.dirname(cargo)
  const env = { ...process.env }
  if (path.isAbsolute(cargo)) {
    env.PATH = `${cargoDir};${env.PATH || ''}`
  }

  console.log('Building WebView2 native Windows host (release)...')
  execFileSync(cargo, ['build', '--release', '--manifest-path', manifest], {
    cwd: root,
    env,
    stdio: 'inherit',
  })

  const builtExe = path.join(root, 'desktop-wv2', 'target', 'release', 'iwrite.exe')
  if (!fs.existsSync(builtExe)) {
    throw new Error(`Expected built binary not found: ${builtExe}`)
  }

  const dest = path.join(root, 'dist', process.argv.includes('--versioned') ? 'Writing-' + require('../package.json').version : 'Writing')
  fs.mkdirSync(dest, { recursive: true })

  const outExe = path.join(dest, '想要写作.exe')
  fs.copyFileSync(builtExe, outExe)
  const readme = path.join(root, 'README.md')
  if (fs.existsSync(readme)) {
    fs.copyFileSync(readme, path.join(dest, '使用说明.md'))
  }

  const sizeMB = (fs.statSync(outExe).size / (1024 * 1024)).toFixed(2)
  console.log(`Windows x64 WebView2 build complete: ${outExe} (${sizeMB} MB)`)
}

try {
  pack()
} catch (e) {
  console.error(e)
  process.exitCode = 1
}
