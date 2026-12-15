const { chromium } = require('playwright-core')
const { spawn } = require('node:child_process')
const net = require('node:net')
const path = require('node:path')
const http = require('node:http')

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address()
      srv.close(() => resolve(port))
    })
    srv.on('error', reject)
  })
}

function httpGetJson(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, res => {
      if (res.statusCode !== 200) {
        res.resume()
        return reject(new Error(`HTTP ${res.statusCode}`))
      }
      let body = ''
      res.setEncoding('utf8')
      res.on('data', chunk => { body += chunk })
      res.on('end', () => {
        try { resolve(JSON.parse(body)) } catch (e) { reject(e) }
      })
    })
    req.on('error', reject)
    req.setTimeout(1000, () => { req.destroy(new Error('timeout')) })
  })
}

async function waitForCdp(port, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const targets = await httpGetJson(`http://127.0.0.1:${port}/json`)
      if (Array.isArray(targets) && targets.some(t => t.type === 'page' && t.url && t.url.includes('yinmo.localhost'))) {
        return
      }
    } catch {}
    await new Promise(r => setTimeout(r, 35))
  }
  throw new Error(`WebView2 CDP endpoint on port ${port} did not become ready within ${timeoutMs}ms`)
}

async function launchWebView2({ exe, localAppData, exportDir, timeout = 18000 } = {}) {
  const binary = exe || path.resolve(__dirname, '..', 'dist', 'Writing', '想要写作.exe')
  const port = await findFreePort()
  const env = {
    ...process.env,
    LOCALAPPDATA: localAppData || process.env.LOCALAPPDATA,
    YINMO_CDP_PORT: String(port),
  }
  if (exportDir) {
    env.YINMO_TEST_EXPORT_DIR = exportDir
  }

  const startTime = performance.now()
  const child = spawn(binary, [], { env, stdio: 'ignore' })
  let exited = false
  child.once('exit', () => { exited = true })

  let browser
  try {
    await waitForCdp(port, timeout)
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
    const getPage = async () => {
      const deadline = Date.now() + timeout
      while (Date.now() < deadline) {
        for (const ctx of browser.contexts()) {
          for (const p of ctx.pages()) {
            if (p.url().includes('yinmo.localhost')) return p
          }
        }
        await new Promise(r => setTimeout(r, 30))
      }
      throw new Error('Could not find yinmo.localhost page in WebView2')
    }
    const page = await getPage()

    const close = async () => {
      try {
        if (!exited && !page.isClosed()) {
          await page.evaluate(() => window.desktop?.win('close')).catch(() => {})
        }
      } catch {}
      const deadline = Date.now() + 5000
      while (!exited && Date.now() < deadline) {
        await new Promise(r => setTimeout(r, 50))
      }
      await browser.close().catch(() => {})
      if (!exited) {
        try { child.kill('SIGKILL') } catch {}
      }
    }

    return {
      child,
      browser,
      page,
      port,
      startTime,
      firstWindow: async () => page,
      windows: () => browser.contexts().flatMap(c => c.pages()),
      close,
    }
  } catch (e) {
    if (browser) await browser.close().catch(() => {})
    if (!exited) {
      try { child.kill('SIGKILL') } catch {}
    }
    throw e
  }
}

module.exports = { launchWebView2 }
