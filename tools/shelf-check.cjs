const { launchWebView2 } = require('./wv2-driver.cjs')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shelf-wv2-'))
const exe = process.argv[2] || path.resolve('dist/Writing/想要写作.exe')
const launch = () => launchWebView2({ exe, localAppData: tmp })

async function test() {
  let app = await launch(), p
  const act = a => p.locator('[data-act="' + a + '"]:visible').first().click({ timeout: 4000 })
  const snap = async name => {
    await p.waitForTimeout(540)
    await p.screenshot({ path: 'test-results/' + name + '.png', scale: 'css' })
  }
  try {
    p = await app.firstWindow()
    p.setDefaultTimeout(6000)
    p.on('pageerror', e => console.log('error', e.message))

    await act('begin')
    await p.fill('#bookname', '冬至来信')
    await p.click('button.submit')
    await p.fill('#body', '纸页里还夹着北方的雪。')
    await act('library')
    await snap('wv2-shelf-one')

    for (const text of [
      '借来的春天', '海边的钟楼', '昨日重现', '镜湖', '风的笔记', '听雨集',
      '长夜列车', '岛屿之间', '河流的名字', '那年冬天我们穿过没有尽头的雪原', '北方来客', '山海来信',
    ]) {
      await act('newbook')
      await p.fill('#name', text)
      await p.click('dialog button.submit')
      await p.fill('#body', '从岛的北岸望去，渡船已经离开了港口。'.repeat(60))
      await act('library')
    }

    await act('sPin')
    await act('sStars')
    assert.equal(await p.locator('.s-book').count(), 1)
    await act('sStars')
    await act('sSearch')
    await p.fill('.s-index input', '岛屿')
    await p.keyboard.press('Enter')
    await snap('wv2-shelf-dark')

    await act('sOpen')
    await act('tools')
    await act('themes')
    await act('paper')
    await p.keyboard.press('Control+b')
    await snap('wv2-shelf-day')

    await p.keyboard.press('ArrowRight')
    assert.notEqual(await p.innerText('.s-name h2'), '岛屿之间')
    await act('sSearch')
    await p.fill('.s-index input', '冬至')
    await p.keyboard.press('Enter')
    await act('sOpen')
    assert.ok((await p.inputValue('#body')).includes('北方的雪'))

    await act('library')
    await act('sNext')
    const chosen = await p.innerText('.s-name h2')
    await p.waitForTimeout(900)
    await app.close()

    app = await launch()
    p = await app.firstWindow()
    await p.waitForSelector('.s-info h2', { timeout: 6000 })
    assert.equal(await p.innerText('.s-info h2'), chosen)
    await act('sManage')
    await act('rename')
    await p.fill('#name', '冬至')
    await p.click('dialog button.submit')
    assert.equal(await p.innerText('.s-info h2'), '冬至')
    await p.keyboard.press('Escape')
    await p.waitForSelector('#body')
    console.log('PASS shelf switching, search, favorites, resume, keyboard, restart, rename')
  } catch (e) {
    await snap('wv2-shelf-fail').catch(() => {})
    throw e
  } finally {
    await app.close().catch(() => {})
  }
}

test().catch(e => { console.error(e); process.exitCode = 1 })
