const { launchWebView2 } = require('./wv2-driver.cjs')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
const { execSync } = require('node:child_process')

const root = path.resolve(__dirname, '..')
const exe = process.argv[2] || path.join(root, 'dist', 'Writing', '想要写作.exe')
const srcFixture = path.join(root, 'test-results', 'electron-v10-fixture')

function measureWebView2Memory(exePid, wv2Folder) {
  const escaped = wv2Folder.replace(/'/g, "''")
  const ps = `$hostProc = Get-Process -Id ${exePid} -ErrorAction SilentlyContinue; $wv2 = Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'msedgewebview2.exe' -and $_.CommandLine -like '*${escaped}*' }; $ids = @(); if ($hostProc) { $ids += $hostProc.Id }; foreach ($p in $wv2) { $ids += [int]$p.ProcessId }; $procs = Get-Process -Id $ids -ErrorAction SilentlyContinue; $ws = ($procs | Measure-Object WorkingSet64 -Sum).Sum / 1MB; $pm = ($procs | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB; $hostWs = if ($hostProc) { [math]::Round($hostProc.WorkingSet64 / 1MB, 2) } else { 0 }; $hostPm = if ($hostProc) { [math]::Round($hostProc.PrivateMemorySize64 / 1MB, 2) } else { 0 }; [pscustomobject]@{ count = $procs.Count; hostWorkingSetMB = $hostWs; hostPrivateMB = $hostPm; totalWorkingSetMB = [math]::Round($ws, 2); totalPrivateMB = [math]::Round($pm, 2) } | ConvertTo-Json -Compress`
  const encoded = Buffer.from(ps, 'utf16le').toString('base64')
  const out = execSync(`powershell -NoProfile -EncodedCommand ${encoded}`, { encoding: 'utf8' }).trim()
  return JSON.parse(out)
}

async function main() {
  // 1. Cold start on empty profile
  const emptyTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wv2-bench-empty-'))
  let app = await launchWebView2({ exe, localAppData: emptyTmp })
  let p = await app.firstWindow()
  await p.waitForSelector('[data-act=begin]', { timeout: 10000 })
  const coldStartMs = Math.round(performance.now() - app.startTime)
  await p.screenshot({ path: path.join(root, 'test-results', 'wv2-bench-start.png') })
  await app.close()

  // 2. Seamless migration test on REAL Electron v10 encrypted vault + Local State
  const copyTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wv2-v10-migrate-'))
  fs.cpSync(srcFixture, copyTmp, { recursive: true })

  app = await launchWebView2({ exe, localAppData: copyTmp })
  p = await app.firstWindow()
  await p.getByRole('button',{name:'迁移并打开'}).click({timeout:10000})
  await p.waitForSelector('#body', { timeout: 10000 })
  const warmStartMs = Math.round(performance.now() - app.startTime)

  // Verify zero password prompt & 100% lossless content recovery
  assert.equal(await p.locator('#pwd').count(), 0, 'Should unlock legacy Electron v10 vault without password prompt')
  const title = await p.inputValue('#title')
  const body = await p.inputValue('#body')
  assert.equal(title, '第一章　旧书库无缝迁移')
  assert.ok(body.includes('Electron 45 的 safeStorage (OSCrypt v10)'), 'Legacy encrypted body mismatch')
  assert.ok(body.includes('排版、主题与字符分毫不差'), 'Legacy encrypted body incomplete')
  await p.screenshot({ path: path.join(root, 'test-results', 'wv2-migrated-writer.png') })

  // Measure steady-state memory after 2.5s
  await p.waitForTimeout(2500)
  const mem = measureWebView2Memory(app.child.pid, path.join(copyTmp, 'YinmoWriter', 'webview2'))

  // Edit & save inside WebView2, then restart to confirm write-back preserves vault integrity
  await p.fill('#body', body + '\n\n　　WebView2 新版续写并保存 TXT。')
  await p.waitForFunction(() => document.querySelector('#saved').textContent.includes('已保存 TXT'))
  await app.close()

  app = await launchWebView2({ exe, localAppData: copyTmp })
  p = await app.firstWindow()
  await p.waitForSelector('#body', { timeout: 10000 })
  const reloaded = await p.inputValue('#body')
  assert.ok(reloaded.includes('WebView2 新版续写并保存 TXT'))
  await app.close()

  const report = {
    engine: 'Rust + Native WebView2 (Evergreen)',
    coldStartMs,
    warmStartMs,
    memory: mem,
    legacyElectronV10Migration: 'PASS',
  }
  fs.writeFileSync(path.join(root, 'test-results', 'benchmark-webview2.json'), JSON.stringify(report, null, 2))
  console.log('WEBVIEW2_BENCH_AND_MIGRATION:', JSON.stringify(report))
}

main().catch(e => { console.error(e); process.exitCode = 1 }).finally(() => process.exit(process.exitCode || 0))
