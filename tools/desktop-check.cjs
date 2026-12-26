const { launchWebView2 } = require('./wv2-driver.cjs')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yinmo-wv2-test-'))
const exe = process.argv[2] || path.resolve('dist/Writing/想要写作.exe')
const output = path.resolve('test-results')
fs.mkdirSync(output, { recursive: true })

const launch = () => launchWebView2({ exe, localAppData: tmp, exportDir: output })

async function run() {
  let app = await launch()
  try {
    const p = await app.firstWindow()
    p.setDefaultTimeout(6000)
    const pageErrors = []
    const consoleErrors = []
    p.on('pageerror', e => { pageErrors.push(e.message); console.log('pageerror:', e.message) })
    p.on('console', c => { if (c.type() === 'error') { consoleErrors.push(c.text()); console.log('console error:', c.text().slice(0, 210)) } })

    const act = async s => {
      if (['format', 'undo'].includes(s)) return p.click('[data-edit="'+s+'"]')
      if (['tune', 'focus'].includes(s)) await p.click('[data-act=tools]')
      return p.locator('[data-act="' + s + '"]:visible').first().click()
    }
    const shot = async n => p.screenshot({ path: path.join(output, n + '.png') })

    await p.waitForSelector('[data-act=begin]')
    await shot('wv2-start')
    await act('begin')
    await p.fill('#bookname', '山海来信')
    assert.equal(await p.locator('#pwd').count(), 0)
    await p.click('button.submit')
    await p.waitForSelector('#body')

    const prose = '海潮退去时，灯塔下多了一封信。\n信纸薄得几乎能透过阳光，落款是明天。阿澄把它翻到背面，那里画着一条从码头通往山顶的小路。\n他认得那条路。十年前，父亲就是从那里出发的。\n“日落前回来。”看守灯塔的老人说。\n阿澄点了点头，把信收进衣袋。'
    await p.fill('#body', prose)
    await act('format')
    assert.ok((await p.inputValue('#body')).startsWith('　　'))
    await act('undo')
    assert.equal(await p.inputValue('#body'), prose)
    await act('format')
    await p.fill('#title', '第一章　潮汐的回信')
    await p.waitForFunction(() => document.querySelector('#saved').textContent.includes('已保存 TXT'))
    await shot('wv2-writer')

    await act('tools')
    await shot('wv2-tools')
    await p.keyboard.press('Escape')
    await act('notes')
    await act('addNote')
    await p.fill('#noteName', '阿澄')
    await p.focus('#shortcut')
    await p.keyboard.press('Alt+K')
    assert.equal(await p.inputValue('#shortcut'),'Alt+K')
    await p.click('dialog button.submit')
    await shot('wv2-notes')

    await act('addNote')
    await p.fill('#noteName', '第二人')
    await p.click('dialog button.submit')
    await p.click('[data-act^="raise-"]')
    assert.equal(await p.locator('.put').first().innerText(), '第二人')
    await p.locator('[data-act^="editNote-"]').first().click()
    await p.fill('#noteName', '新名字')
    await p.click('dialog button.submit')
    assert.equal(await p.locator('.put').first().innerText(), '新名字')
    await p.locator('[data-act^="delNote-"]').first().click()
    await act('go')
    assert.equal(await p.locator('.put').count(), 1)

    await act('materials')
    await act('addNote')
    await p.fill('#noteName', '风景')
    await p.fill('#noteText', '北海')
    await p.click('dialog button.submit')
    await p.click('#words')
    await act('track')
    await p.focus('#body')
    await p.evaluate(() => document.querySelector('#body').setSelectionRange(0, 0))
    await p.keyboard.press('Alt+K')
    assert.ok((await p.inputValue('#body')).startsWith('阿澄'))
    await p.click('#notes .put')
    assert.ok((await p.inputValue('#body')).startsWith('阿澄北海'))
    await p.click('#words')
    assert.equal(await p.innerText('#net'), '+4 字')
    await act('reset');await act('go')
    assert.equal(await p.innerText('#net'), '0 字')
    await act('stop')
    await act('hideNotes')

    for (const skin of ['paper', 'green', 'yellow', 'dark']) {
      await act('tools')
      await act('themes')
      await act(skin)
      assert.equal(await p.getAttribute('html', 'data-skin'), skin)
    }
    console.log('PASS: role chord, material insertion, net counter, reset, four themes')

    await act('create')
    await act('addCh')
    await p.click('dialog button.submit')
    await p.fill('#body', '第二章样稿')
    assert.equal(await p.isVisible('#catalog'), false)
    await act('panel')
    await p.locator('.chapter').first().locator('button').first().click()
    assert.equal(await p.isVisible('#catalog'), true)
    assert.ok((await p.inputValue('#body')).includes('灯塔'))
    await act('tune')
    await act('dark')
    await act('dismiss')
    await act('focus')
    await p.keyboard.press('Escape')
    await shot('wv2-dark')

    await act('export')
    await act('txt2')
    await p.waitForSelector('dialog', { state: 'hidden' })
    const book = fs.readFileSync(path.join(output, '山海来信.txt'), 'utf8')
    assert.ok(!book.includes('风景') && book.includes('灯塔') && book.includes('第二章样稿'))

    await act('export')
    await act('long')
    await p.waitForSelector('dialog', { state: 'hidden' })
    assert.ok(fs.statSync(path.join(output, '第一章　潮汐的回信.png')).size > 20000)

    const sizes = await p.evaluate(async () => {
      const post = await import('./export.mjs')
      const { unzipSync } = await import('./vendor.mjs')
      const { ext, data } = await post.poster('长图测试', '山水'.repeat(2600))
      if (ext !== 'zip') throw Error('expected multiple images')
      return Object.values(unzipSync(data)).map(bytes => [
        new DataView(bytes.buffer, bytes.byteOffset).getUint32(16),
        new DataView(bytes.buffer, bytes.byteOffset).getUint32(20),
      ])
    })
    assert.ok(sizes.length > 1 && sizes.every(([w, h]) => w === 1080 && h > 600 && h < 12000))

    // Test LAN host & sync account management + Windows Hello availability check
    await act('sync')
    await p.selectOption('#network', 'lan')
    await p.fill('#username', 'desktop-test')
    await p.fill('#password', 'sync-example-1234')
    await p.fill('#again', 'sync-example-1234')
    await p.click('dialog button.submit')
    await p.waitForSelector('[data-act=change]')
    await act('change')
    await p.waitForFunction(() => !document.querySelector('#availability')?.textContent.includes('正在检查'))
    console.log('Hello status:', await p.innerText('#availability'))
    await shot('wv2-recover')

    await act('toggle')
    await p.fill('#adminPwd', 'wrong-example-1234')
    await p.fill('#password', 'new-password-1234')
    await p.fill('#again', 'new-password-1234')
    await p.click('dialog button.submit')
    await p.waitForSelector('.connect-error:visible')
    assert.match(await p.innerText('.connect-error'), /原同步密码不正确/)
    await p.fill('#adminPwd', 'sync-example-1234')
    await p.click('dialog button.submit')
    await p.waitForSelector('[data-act=change]')

    await act('addAccount')
    await p.fill('#adminPwd', 'new-password-1234')
    await p.fill('#username', 'second-user')
    await p.fill('#password', 'another-example-1234')
    await p.fill('#again', 'another-example-1234')
    await p.click('dialog button.submit')
    await p.waitForSelector('[data-act=remove0]')
    await act('dismiss')

    await act('export')
    await act('backup')
    await p.fill('#backupPwd', 'example-12345678')
    await p.fill('#backupRepeat', 'example-12345678')
    await p.click('dialog button.submit')
    await p.waitForSelector('dialog', { state: 'hidden' })
    const archive = fs.readFileSync(
      path.join(output, fs.readdirSync(output).filter(x => x.endsWith('.ym')).sort().at(-1)),
      'utf8'
    )
    const { unpack } = await import('../web/core.mjs')
    const { vault } = await unpack('example-12345678', archive)
    assert.equal(vault.sync, null)
    assert.ok(vault.rows.some(x => x.text === '第二章样稿'))
    console.log('PASS: long image slices', sizes, '& encrypted backup without account')

    await p.waitForFunction(() => document.querySelector('#saved').textContent.includes('已保存 TXT'))
    const raw = fs.readFileSync(path.join(tmp, 'YinmoWriter', 'library.ym'), 'utf8')
    assert.ok(!/山海来信|灯塔|example|desktop-test/.test(raw))
    await app.close()

    // Restart and verify automatic DPAPI unlock + numeric batch import
    app = await launch()
    const q = await app.firstWindow()
    q.setDefaultTimeout(6000)
    await q.waitForSelector('#body')
    assert.equal(await q.locator('#pwd').count(), 0)
    assert.ok((await q.inputValue('#body')).includes('灯塔'))
    await q.setInputFiles('#upload', [
      { name: '第10章.txt', mimeType: 'text/plain', buffer: Buffer.from('乙') },
      { name: '第2章.txt', mimeType: 'text/plain', buffer: Buffer.from('甲') },
    ])
    await q.waitForSelector('#newtitle')
    await q.fill('#newtitle', '短篇')
    await q.click('dialog button.submit')
    await q.waitForSelector('dialog', { state: 'hidden' })
    assert.equal(await q.inputValue('#body'), '甲')

    assert.equal(pageErrors.length, 0, `Unexpected page errors: ${pageErrors.join('; ')}`)
    assert.equal(consoleErrors.length, 0, `Unexpected console errors: ${consoleErrors.join('; ')}`)
    console.log('PASS: onboard, edits, format/undo, chapter switch, theme, focus, TXT, PNG, LAN sync/Hello, encrypted restart, numeric batch import')
  } catch (e) {
    const p = app.windows()[0]
    if (p) {
      console.log(await p.locator('#notice').textContent({ timeout: 1000 }).catch(() => ''))
      await p.screenshot({ path: path.join(output, 'wv2-failure.png') }).catch(() => {})
    }
    throw e
  } finally {
    await app.close().catch(() => {})
  }
}

run().catch(e => { console.error(e); process.exitCode = 1 })
