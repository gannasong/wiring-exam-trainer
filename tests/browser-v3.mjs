import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { prompts } from './prompts.mjs'

export const questionButton = (page, value) =>
  page.locator(`button[data-action="question"][data-value="${value}"]`)

export async function pressDisclosed(locator, press) {
  if (await locator.count() === 1 && !(await locator.isVisible())) {
    const closed = locator.locator('xpath=ancestor::details[not(@open)][1]/summary[1]')
    if (await closed.isVisible()) await press(closed)
  }
  await press(locator)
}

const action = (page, name, value = '') =>
  page.locator(`button[data-action="${name}"]${value ? `[data-value="${value}"]` : ''}`)
const tab = (page, value) => action(page, 'tab', value)
const pin = (page, id) => page.locator(`#attempt [data-node="${id}"] [role="button"]`)
const wires = page => page.locator('#attempt svg path[data-wire]').evaluateAll(nodes =>
  nodes.map(node => node.dataset.wire).sort())
const active = page => page.locator('button[data-action="question"][aria-pressed="true"]').getAttribute('data-value')
const focused = locator => locator.evaluate(node => node === document.activeElement)

async function layout(page, press, shot) {
  const tabs = page.locator('button[data-action="tab"]')
  assert.deepEqual((await tabs.evaluateAll(nodes => nodes.map(node => node.dataset.value))).sort(),
    ['exam', 'lesson'], 'Practice and Reference are the only navigation tabs')
  assert.deepEqual(await tabs.allTextContents(), ['練習', '圖解與說明'])
  assert.equal(await page.locator('select#pick, .drill-picker').count(), 0)
  await press(questionButton(page, 1))
  const problems = await page.evaluate(() => {
    const visible = node => node.getClientRects().length > 0
    const controls = [...document.querySelectorAll(
      'button:is([data-action="tab"],[data-action="question"],[data-action="blitz"],#theme,#practice-prompt-toggle), .bench-strip button, .practice-zoom button'
    )].filter(visible)
    const boxes = controls.map(node => [node.id || node.dataset.action, node.getBoundingClientRect()])
    const faults = boxes.flatMap(([name, b], index) => [
      ...(b.width < 44 || b.height < 44 ? [name + ' hit area'] : []),
      ...(b.left < 0 || b.top < 0 || b.right > innerWidth || b.bottom > innerHeight ? [name + ' viewport'] : []),
      ...boxes.slice(index + 1).filter(([, a]) =>
        a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
      ).map(([other]) => name + ' overlaps ' + other),
    ])
    const svg = document.querySelector('#attempt svg.practice').getBoundingClientRect()
    const scroller = document.querySelector('#practice-scroll')
    if (svg.top < 0 || svg.bottom > innerHeight || svg.left < 0 || svg.right > innerWidth ||
      scroller.scrollWidth > scroller.clientWidth || scroller.scrollHeight > scroller.clientHeight) faults.push('default canvas fit')
    if (document.documentElement.scrollWidth > innerWidth) faults.push('document horizontal scrolling')
    return faults
  })
  assert.deepEqual(problems, [])
  assert.equal(await page.locator('#exam :is(#mastery,#answer,[data-length-for],.legend,table)').count(), 0)
  await shot('Light practice')
  await press(questionButton(page, 4))
  const caption = await page.locator('#exam-title').evaluate(node =>
    ({ available: node.clientWidth, required: node.scrollWidth }))
  assert.ok(caption.required <= caption.available, JSON.stringify(caption))
}

async function promptAndReference(page, press, shot) {
  const toggle = page.locator('#practice-prompt-toggle')
  const prompt = page.locator('#attempt .prompt')
  assert.ok(await toggle.isVisible(), 'Practice provides an explicit full-prompt disclosure')
  await press(questionButton(page, 1))
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  assert.notEqual(await prompt.getAttribute('hidden'), null)
  assert.equal(await prompt.isVisible(), false)
  assert.match(await page.locator('#exam').innerText(), /220\s*V/, 'collapsed Q1 retains its visible supply summary')
  await press(pin(page, 'HA'))
  await press(pin(page, 'CAU'))
  assert.ok((await wires(page)).includes('CAU-HA'))
  await press(toggle)
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
  assert.ok(await prompt.isVisible())
  assert.deepEqual(await prompt.locator('li').allTextContents(), prompts[0])
  await shot('Expanded Prompt')
  await press(toggle)
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  const before = await wires(page)
  await press(tab(page, 'lesson'))
  assert.equal(await active(page), '1')
  assert.deepEqual(await page.locator('#lesson .prompt li').allTextContents(), prompts[0])
  assert.ok(await page.locator('#lesson [data-fixed="12-13"]').count())
  assert.ok(await page.locator('#lesson [data-wire="G1-left"]').count())
  assert.ok(await page.locator('#lesson [data-wire="R0-left"]').count())
  assert.ok(await page.locator('#lesson [data-wire="LAD-right"]').count())
  assert.match(await page.locator('#lesson table').innerText(), /60/)
  assert.equal(await page.locator('#lesson #mastery').count(), 1)
  await shot('Reference')
  const masteryLink = page.locator('#lesson a[href="#mastery"]')
  const jump = await masteryLink.boundingBox()
  assert.ok(jump && jump.height >= 44 && jump.y + jump.height <= page.viewportSize().height)
  await press(masteryLink)
  const masteryTop = await page.locator('#mastery').evaluate(node => node.getBoundingClientRect().top)
  assert.ok(masteryTop >= -1 && masteryTop < page.viewportSize().height, 'Reference jumps to mastery')
  await press(tab(page, 'exam'))
  assert.equal(await active(page), '1')
  assert.deepEqual(await wires(page), before)
  assert.ok(await focused(page.locator('#attempt')), 'entering Practice focuses its keyboard surface')
}

async function theme(page, press, shot) {
  assert.ok(await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches))
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light', 'an unset theme defaults to light under dark OS preference')
  await page.locator('#attempt').focus()
  await page.keyboard.press('t')
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  await shot('Dark practice')
  await page.reload()
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  await press(page.locator('#theme'))
  await page.reload()
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light')
}

async function timed(page, press) {
  const blitz = action(page, 'blitz')
  const clock = page.locator('#blitz-clock')
  await press(blitz)
  const question = await active(page)
  assert.ok(await clock.isVisible())
  const initial = await clock.innerText()
  await page.waitForFunction(initial => document.querySelector('#blitz-clock')?.innerText !== initial, initial)
  await press(tab(page, 'lesson'))
  await press(tab(page, 'exam'))
  assert.equal(await active(page), question)
  assert.ok(await clock.isVisible())
  await press(blitz)
  assert.equal(await clock.isVisible(), false, 'the active timed control exits the drill')
}

async function timedExit(page, press) {
  const blitz = action(page, 'blitz')
  const clock = page.locator('#blitz-clock')
  await press(blitz)
  assert.ok(await clock.isVisible())
  await press(blitz)
  assert.equal(await clock.isVisible(), false, 'clicking the active button exits the timed drill')
}

async function keyboard(page, press) {
  const attempt = page.locator('#attempt')
  const check = action(page, 'submit')
  const next = action(page, 'next')
  const key = async value => {
    await attempt.focus()
    await page.keyboard.press(value)
  }
  for (const number of ['1', '2', '3', '4', '5', '6', '1']) {
    await key(number)
    assert.equal(await active(page), number)
  }
  await pin(page, 'HA').focus()
  await page.keyboard.press('Enter')
  assert.equal(await pin(page, 'HA').getAttribute('aria-pressed'), 'true')
  await pin(page, 'CAU').focus()
  await page.keyboard.press('Space')
  assert.ok((await wires(page)).includes('CAU-HA'))
  for (const shortcut of ['z', 'Control+z', 'Meta+z']) {
    await key(shortcut)
    assert.equal((await wires(page)).includes('CAU-HA'), false)
    await press(pin(page, 'HA'))
    await press(pin(page, 'CAU'))
  }
  for (const target of [questionButton(page, 1), pin(page, 'HA')]) {
    await target.focus()
    await page.keyboard.press('2')
    assert.equal(await active(page), '1')
    await page.keyboard.press('z')
    assert.ok((await wires(page)).includes('CAU-HA'))
  }
  await page.evaluate(() => {
    const field = document.createElement('input')
    field.id = 'shortcut-test-input'
    document.querySelector('#attempt').append(field)
    field.focus()
  })
  await page.keyboard.press('2')
  assert.equal(await page.locator('#shortcut-test-input').inputValue(), '2')
  assert.equal(await active(page), '1')
  await key('Escape')
  await key('Enter')
  assert.match(await page.locator('#result').innerText(), /未通過/)
  assert.ok(await check.isDisabled())
  await key('Enter')
  assert.equal(await active(page), '1', 'Enter after a failed check keeps the question')
  await key('n')
  assert.equal(await active(page), '2')
  await key('1')
  await press(tab(page, 'lesson'))
  const canonical = await page.locator('#lesson path[data-wire]').evaluateAll(nodes =>
    nodes.map(node => node.dataset.wire))
  await press(tab(page, 'exam'))
  assert.ok(canonical.length > 0)
  for (const wire of canonical) {
    if ((await wires(page)).includes(wire)) continue
    for (const id of wire.split('-')) await press(pin(page, id))
  }
  await press(action(page, 'groove', 'top'))
  await key('Enter')
  assert.match(await page.locator('#result').innerText(), /全數通過/)
  assert.ok(await next.isVisible())
  await key('Enter')
  assert.equal(await active(page), '2')
  await press(tab(page, 'lesson'))
  assert.match(await page.locator('#mastery [data-stat="1"]').innerText(), /2 次作答 · 1 次通過/)
}

async function run() {
  const target = process.env.TRAINER_TARGET ?? 'index.html'
  const location = target.startsWith('https:') ? new URL(target) : pathToFileURL(resolve(target))
  assert.ok(!location.username && !location.password && !location.hash, 'Use a document URL without credentials or a fragment')
  const url = location.href
  const live = location.protocol === 'https:'
  const html = await readFile(live ? 'index.html' : location, 'utf8')
  const base = execFileSync('git', ['show', 'b7d24214d8b237014ae39b06a8bdddc1ffd2efbb:index.html'], { encoding: 'utf8' })
  const domain = source => source.match(/<script id="domain">([\s\S]*?)<\/script>/)?.[1]
  assert.ok(domain(html))
  // Scene presentation fields vary with the approved release. Compare grading and
  // other domain code byte-for-byte, and test the scene contract in invariants.test.mjs.
  const gradingDomain = source => domain(source)
    .replace('B 熔絲鏈接 T2 右套管、C 熔絲鏈接 T2 左套管', 'COS2→T2右、COS3→T2左')
    .replace('依共用相配置熔絲鏈引線', '依共用相配置 COS 引線')
    .replace('官方工作規則：避雷器下端串接', '官方工作規則：LA 下端串接')
    .replace("      const directTap=touches(pair,'phase')&&touches(pair,'la-top');\n", '')
    .replace("+\n        (directTap?'。高壓引線應先接熔絲鏈上端，再跳接避雷器上端。':'')", '')
    .replace(/const rowsFor = [\s\S]*?(?=const countFor = )/, '')
    .replace(/\n(?=const measuredSecondary =|function poleScene\()[\s\S]*?(?=\nconst scenes=)/, '')
  assert.equal(gradingDomain(html), gradingDomain(base), 'standalone HTML preserves grading domain bytes')
  const { chromium, webkit, devices } = await import(process.env.TRAINER_PLAYWRIGHT)
  const failures = []
  for (const [engine, options] of [
    [chromium, { viewport: { width: 1280, height: 900 } }],
    [webkit, { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } }],
  ]) {
    const browser = await engine.launch()
    try {
      for (const check of [layout, promptAndReference, theme, timedExit, timed, keyboard]) {
        const context = await browser.newContext({ ...options, colorScheme: 'dark', serviceWorkers: 'block' })
        try {
          const errors = []
          await context.route(/^https?:/, async route => {
            const request = route.request()
            if (live && request.url() === url && request.method() === 'GET' &&
                request.isNavigationRequest() && request.resourceType() === 'document' && !request.frame().parentFrame()) {
              const response = await route.fetch({ maxRedirects: 0 })
              if (response.status() === 200 && (await response.body()).equals(Buffer.from(html))) {
                return route.fulfill({ response })
              }
              errors.push('live artifact differs from the checked-out HTML or did not return HTTP 200')
              return route.abort()
            }
            errors.push('unexpected HTTP request')
            return route.abort()
          })
          await context.routeWebSocket(/.*/, socket => {
            errors.push('unexpected WebSocket')
            return socket.close()
          })
          const page = await context.newPage()
          page.setDefaultTimeout(2000)
          page.on('pageerror', error => errors.push(String(error)))
          await page.goto(url)
          const press = locator => options.hasTouch ? locator.tap() : locator.click()
          const shot = async title => {
            const folder = process.env.TRAINER_SHOTS
            if (!folder) return
            await mkdir(folder, { recursive: true })
            await page.screenshot({ path: join(folder, engine.name() + ' - ' + title + '.png') })
          }
          try {
            await check(page, press, shot)
            console.info(engine.name(), check.name, 'passed')
          } finally {
            assert.deepEqual(errors, [])
          }
        } catch (error) {
          console.error(engine.name(), check.name, error.message)
          failures.push(new Error(engine.name() + ' ' + check.name, { cause: error }))
        } finally {
          await context.close()
        }
      }
    } finally {
      await browser.close()
    }
  }
  if (failures.length) throw new AggregateError(failures, 'v3 browser contract')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await run()
}
