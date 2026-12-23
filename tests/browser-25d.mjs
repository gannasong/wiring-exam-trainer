import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { questionButton, pressDisclosed } from './browser-v3.mjs'
import { checkLengthLayout } from './length-layout.mjs'
import { busRows } from './lengths.mjs'
import { checkFlatDrawing, checkHighLengths, checkHoverName, checkLengthToggle, drawHighLeads, finishQ3 } from './lean-schematic.mjs'

const target = process.env.TRAINER_TARGET ?? 'index.html'
const url = target.startsWith('https:') ? new URL(target).href : pathToFileURL(resolve(target)).href
const { chromium, webkit, devices } = await import(process.env.TRAINER_PLAYWRIGHT)
const failures = []
const action = (page, name, value) => page.locator(
  `button[data-action="${name}"]${value === undefined ? '' : `[data-value="${value}"]`}`)

async function checkNames(page, svg, parent, question) {
  const expected = busRows[question - 1]
  const railNames = await svg.locator('[data-bus-rail]').evaluateAll(rails => rails
    .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
    .map(rail => rail.parentElement.querySelector('text')?.textContent.trim()).filter(Boolean))
  assert.deepEqual(railNames, expected)
  const labels = await page.locator(parent).evaluate(node => [
    node.innerText, ...[...node.querySelectorAll('text,[aria-label],[title]')]
      .filter(label => label.getClientRects().length)
      .map(label => label.getAttribute('aria-label') ?? label.getAttribute('title') ?? label.textContent),
  ].join('\n'))
  assert.doesNotMatch(labels, /第\s*[1-4]\s*列|\b(?:LA|COS|HA|HB|HC)\b/)
  const drawing = (await svg.locator('text').allTextContents()).join(' ')
  assert.match(drawing, /熔絲鏈/)
  assert.match(drawing, /避雷器/)
  for (const terminal of ['X1', 'X2', 'X3', 'X4']) assert.ok(drawing.includes(terminal), terminal)
}

async function checkWorkbench(page, svg, mode, mobile) {
  const canvas = await svg.boundingBox()
  const { width, height } = page.viewportSize()
  assert.ok(canvas && canvas.x >= 0 && canvas.x + canvas.width <= width + .5, 'diagram fits width')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'document fits width')
  if (mode === 'exam') {
    assert.ok(canvas.y >= 0 && canvas.y + canvas.height <= height + .5, 'Practice diagram fits first viewport')
    for (const name of ['undo', 'clear-wrong', 'submit', 'prefill']) {
      assert.equal(await page.locator(`#exam button[data-action="${name}"]`).count(), 1, name)
    }
    const list = page.locator('#exam .wire-list')
    if (!mobile) {
      const box = await list.boundingBox()
      assert.ok(box && box.x >= canvas.x + canvas.width - .5 && box.y >= 0 &&
        box.y + box.height <= height + .5, 'usable wire list beside Practice diagram')
      assert.ok(await list.locator('li').first().isVisible(), 'wire list has a visible row')
    }
  } else {
    const rules = await page.getByRole('heading', { name: '三步推線' }).boundingBox()
    const lengths = await page.getByRole('heading', { name: '裁線長度' }).boundingBox()
    for (const box of [rules, lengths]) {
      assert.ok(box, 'Reference support content is visible')
      if (mobile) assert.ok(box.y >= canvas.y + canvas.height - .5, 'Reference stacks on mobile')
      else assert.ok(box.x >= canvas.x + canvas.width - .5, 'Reference support content is alongside the diagram')
    }
  }
}

async function terminalFeedback(page, mobile, capture) {
  const press = locator => mobile ? locator.tap() : locator.click()
  await press(action(page, 'tab', 'exam'))
  await press(questionButton(page, 2))
  await press(questionButton(page, 1))
  const hit = id => page.locator(`#attempt [data-node="${id}"] [role="button"]`)
  const first = hit('CAU')
  const snapshot = () => first.evaluate(node => {
    const bounds = element => {
      const { x, y, width, height } = element.getBoundingClientRect()
      return [x, y, width, height]
    }
    const hit = bounds(node)
    const [x, y, w, h] = hit
    return {
      hit, canvas: bounds(node.ownerSVGElement), scrollY,
      visual: Math.max(...[...node.parentElement.querySelectorAll('circle')]
        .filter(circle => Number(getComputedStyle(circle).opacity) > 0 && getComputedStyle(circle).visibility === 'visible')
        .map(circle => {
          const style = getComputedStyle(circle)
          const matrix = circle.getScreenCTM()
          const stroke = style.stroke === 'none' ? 0 : parseFloat(style.strokeWidth) *
            (style.vectorEffect === 'non-scaling-stroke' ? 1 : Math.hypot(matrix.a, matrix.b))
          return bounds(circle)[2] + stroke
        })),
      perimeter: [[x-1,y+h/2],[x+w+1,y+h/2],[x+w/2,y-1],[x+w/2,y+h+1]]
        .map(([px, py]) => document.elementFromPoint(px, py) === node),
    }
  })
  const settled = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await first.scrollIntoViewIfNeeded()
  const before = await snapshot()
  const { visual: idle, ...geometry } = before
  const verify = async state => {
    await settled()
    await first.evaluate(node => Promise.all(node.parentElement.getAnimations({ subtree: true })
      .filter(animation => Number.isFinite(animation.effect.getComputedTiming().endTime))
      .map(animation => animation.finished.catch(() => {}))))
    const { visual, ...now } = await snapshot()
    assert.deepEqual(now, geometry, state + ' maintains 0px geometry and same hit perimeter')
    assert.deepEqual(now.perimeter, [false, false, false, false])
    assert.ok(visual > idle, state + ' enlarges the painted terminal')
  }
  if (!mobile) {
    await first.hover()
    await verify('mouse hover')
  }
  await press(first)
  assert.equal(await first.getAttribute('aria-pressed'), 'true')
  if (!mobile) await page.mouse.move(0, 0)
  if (capture) {
    await settled()
    await page.screenshot({ path: capture })
  }
  await verify(mobile ? 'native tap' : 'mouse start')
  await press(hit('LAU'))
  assert.equal(await first.getAttribute('aria-pressed'), 'false')
  assert.equal(await page.locator('#attempt path[data-wire="CAU-LAU"]').count(), 1)
  await first.focus()
  await page.keyboard.press('Space')
  assert.equal(await first.getAttribute('aria-pressed'), 'true')
  await verify('keyboard start')
}

async function record(label, check) {
  try {
    await check()
    console.info(label, 'passed')
  } catch (error) {
    console.error(label, error.message)
    failures.push(label)
  }
}

for (const [engine, options, name] of [
  [chromium, { viewport: { width: 1280, height: 900 } }, 'chromium-1280'],
  [chromium, { viewport: { width: 1440, height: 900 } }, 'chromium-1440'],
  [webkit, { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } }, 'iphone-webkit'],
]) {
  const browser = await engine.launch()
  try {
    const context = await browser.newContext({ ...options, serviceWorkers: 'block', reducedMotion: 'reduce' })
    const errors = []
    await context.route(/^https?:/, route => {
      const req = route.request()
      if (req.url() === url && req.method() === 'GET' && req.isNavigationRequest() &&
          req.resourceType() === 'document' && !req.frame().parentFrame()) return route.continue()
      errors.push('unexpected HTTP request: ' + req.url())
      return route.abort()
    })
    await context.routeWebSocket(/.*/, socket => {
      errors.push('unexpected WebSocket')
      return socket.close()
    })
    const page = await context.newPage()
    page.setDefaultTimeout(3000)
    page.on('pageerror', error => errors.push(String(error)))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    await page.goto(url)
    const press = locator => options.hasTouch ? locator.tap() : locator.click()
    for (const theme of ['light', 'dark']) {
      if (await page.locator('html').getAttribute('data-theme') !== theme) await press(page.locator('#theme'))
      for (const [mode, parent] of [['exam', '#attempt'], ['lesson', '#lesson']]) {
        await press(action(page, 'tab', mode))
        for (const question of [1, 2, 3, 4, 5, 6]) {
          await press(questionButton(page, question))
          await page.evaluate(() => scrollTo(0, 0))
          const svg = page.locator(parent + ' svg.pole')
          const label = [name, theme, mode, 'Q' + question].join(' ')
          if (mode === 'exam') {
            const prefill = action(page, 'prefill')
            if (await prefill.getAttribute('aria-pressed') === 'true') await pressDisclosed(prefill, press)
            await record(label + ' Chinese hover names', () => checkHoverName(page, svg, options.hasTouch))
            await record(label + ' manual high leads', async () => {
              await drawHighLeads(page, svg, question, options.hasTouch)
              if (process.env.TRAINER_SHOTS && question === 3 && theme === 'light') {
                await page.screenshot({ path: join(process.env.TRAINER_SHOTS, label + ' manual HV.png') })
              }
              await checkHighLengths(svg, question)
            })
            await record(label + ' manual geometry', () => checkLengthLayout(svg, label, true, true))
            await record(label + ' manual length toggle', () => checkLengthToggle(svg, options.hasTouch))
            while (await action(page, 'undo').isEnabled()) await press(action(page, 'undo'))
            await pressDisclosed(prefill, press)
          }
          await record(label + ' prefill or reference high lengths', () => checkHighLengths(svg, question))
          await record(label + ' flat drawing', () => checkFlatDrawing(svg, question))
          await record(label + ' names', () => checkNames(page, svg, parent, question))
          await record(label + ' geometry', () => checkLengthLayout(svg, label, true, true))
          await record(label + ' length toggle', () => checkLengthToggle(svg, options.hasTouch))
          await record(label + ' layout', () => checkWorkbench(page, svg, mode, options.hasTouch))
          if (process.env.TRAINER_SHOTS && [1, 6].includes(question)) {
            await mkdir(process.env.TRAINER_SHOTS, { recursive: true })
            await page.screenshot({ path: join(process.env.TRAINER_SHOTS, label + '.png') })
          }
        }
      }
    }
    await record(name + ' Q3 full manual solution 7/7', async () => {
      if (await page.locator('html').getAttribute('data-theme') !== 'light') await press(page.locator('#theme'))
      await press(action(page, 'tab', 'exam'))
      await press(questionButton(page, 2))
      await press(questionButton(page, 3))
      const prefill = action(page, 'prefill')
      if (await prefill.getAttribute('aria-pressed') === 'true') await pressDisclosed(prefill, press)
      const svg = page.locator('#attempt svg')
      await drawHighLeads(page, svg, 3, options.hasTouch)
      await finishQ3(svg, options.hasTouch)
      await checkHighLengths(svg, 3)
      await press(action(page, 'groove', 'top'))
      await press(action(page, 'submit'))
      assert.match(await page.locator('#attempt').getByText(/通過 7 \/ 7 項/).innerText(), /通過 7 \/ 7 項/)
      assert.equal(await page.locator('#attempt #result li.good').count(), 7)
      if (process.env.TRAINER_SHOTS) {
        await page.evaluate(() => scrollTo(0, 0))
        await page.screenshot({ path: join(process.env.TRAINER_SHOTS, name + ' light exam Q3 full manual 7 of 7.png') })
      }
      await record(name + ' Q3 full manual geometry', () => checkLengthLayout(svg, name + ' full Q3', true, true))
    })
    await record(name + ' direct arrester wiring feedback', async () => {
      await press(action(page, 'tab', 'exam'))
      await press(questionButton(page, 2))
      await press(questionButton(page, 3))
      const prefill = action(page, 'prefill')
      if (await prefill.getAttribute('aria-pressed') === 'true') await pressDisclosed(prefill, press)
      await drawHighLeads(page, page.locator('#attempt svg'), 3, options.hasTouch, true)
      await press(action(page, 'submit'))
      assert.match(await page.locator('#exam').innerText(), /高壓引線應先接熔絲鏈上端，再跳接避雷器上端/)
    })
    await record(name + ' terminal feedback under reduced motion', () => terminalFeedback(page, options.hasTouch,
      process.env.TRAINER_SHOTS && join(process.env.TRAINER_SHOTS, name + ' dark selected.png')))
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await record(name + ' terminal feedback', () => terminalFeedback(page, options.hasTouch))
    await record(name + ' runtime traffic and errors', () => assert.deepEqual(errors, []))
  } finally {
    await browser.close()
  }
}
assert.deepEqual(failures, [])
