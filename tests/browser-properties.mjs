import { aliases, lengths } from './lengths.mjs'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { questionButton, pressDisclosed } from './browser-v3.mjs'
import { prompts } from './prompts.mjs'

const { chromium, webkit, devices } = await import(process.env.TRAINER_PLAYWRIGHT)
const target = process.env.TRAINER_TARGET ?? 'index.html'
const location = target.startsWith('https:') ? new URL(target) : pathToFileURL(resolve(target))
assert.ok(!location.username && !location.password && !location.hash, 'Use a document URL without credentials or a fragment')
const url = location.href
const seeds = [66, 24301]
const key = (a, b) => [a, b].sort().join('-')
const alternatives = ['14', '12', '14', '12', '14', '34']
const prefilledFor = question => {
  const open = [4, 5].includes(question)
  const phases = open ? ['A', 'C'] : ['A', 'B', 'C']
  const taps = phases.flatMap(p => [key('H' + p, 'C' + p + 'U'), key('C' + p + 'U', 'L' + p + 'U')])
  const feeds = [3, 6].includes(question) ? [] : open ?
    ['CAD-P11', 'CCD-P21'] : ['CAD-P11', 'P12-P21', 'CCD-P21', 'CBD-P22']
  return [...taps, ...feeds]
}
const randomFor = seed => () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 2 ** 32
}

async function isolatedContext(browser, options, seed) {
  const context = await browser.newContext({ ...options, serviceWorkers: 'block' })
  const blocked = []
  await context.route(/^https?:/, async route => {
    const request = route.request()
    if (url.startsWith('https:') && request.url() === url && request.method() === 'GET' &&
        request.isNavigationRequest() && request.resourceType() === 'document' &&
        !request.frame().parentFrame()) {
      const response = await route.fetch({ maxRedirects: 0 })
      if (response.status() !== 200) {
        blocked.push(`target returned HTTP ${response.status()}`)
        return route.abort()
      }
      return route.fulfill({ response })
    }
    blocked.push('unexpected HTTP request')
    return route.abort()
  })
  await context.routeWebSocket(/.*/, socket => {
    blocked.push('unexpected WebSocket connection')
    return socket.close()
  })
  await context.addInitScript(seed => {
    Math.random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 2 ** 32
    }
  }, seed)
  return { context, blocked }
}

function driver(page, touch, geometryFailures = []) {
  const control = (action, value = '', parent = '#exam') =>
    action === 'question' ? questionButton(page, value) :
      page.locator(`${parent} [data-action="${action}"]${value === '' ? '' : `[data-value="${value}"]`}`)
  const pin = id => page.locator(`#attempt [data-node="${id}"] [role="button"]`)
  const press = locator => touch ? locator.tap() : locator.click()
  const act = (action, value, parent) => pressDisclosed(control(action, value, parent), press)
  const geometry = () => page.locator('#practice-scroll').evaluate(scroller => {
    const rect = node => {
      const { x, y, width, height } = node.getBoundingClientRect()
      return [x, y, width, height]
    }
    const status = scroller.previousElementSibling
    return [scrollY, scroller.scrollTop, scroller.scrollLeft, rect(scroller.firstElementChild),
      rect(status), ...[...document.querySelectorAll('#undo-bar, #undo-bar button, .practice-zoom, .practice-zoom button')].map(rect)]
  })
  const stablePress = async locator => {
    await locator.scrollIntoViewIfNeeded()
    const hittableCenter = () => locator.evaluate(node => {
      const box = node.getBoundingClientRect()
      const x = box.x + box.width / 2, y = box.y + box.height / 2
      return document.elementFromPoint(x, y) === node ? { x, y } : null
    })
    let point = await hittableCenter()
    if (!point) {
      // WebKit can leave a terminal underneath the sticky Undo bar after locator scrolling.
      await locator.evaluate(node => node.scrollIntoView({ block: 'center', inline: 'center' }))
      point = await hittableCenter()
    }
    assert.ok(point, locator.toString() + ' has a hittable center before measuring')
    const before = await geometry()
    if (touch) await page.touchscreen.tap(point.x, point.y)
    else await page.mouse.click(point.x, point.y)
    const after = await geometry()
    try {
      assert.deepEqual(after, before, 'canvas, scroll and controls must move 0 px')
    } catch (error) {
      geometryFailures.push(new Error(locator.toString() + ' ' + JSON.stringify({ before, after }), { cause: error }))
    }
  }
  return { control, pin, press, act, geometry, stablePress }
}

async function traceQuestion(page, touch, question, seed, trace) {
  const geometryFailures = []
  const { control, pin, act, stablePress, geometry } = driver(page, touch, geometryFailures)
  const list = page.locator('#exam .wire-list [data-action="remove-wire"]')
  const fixed = page.locator('#attempt [data-fixed], #attempt [data-locked]')
  const svgEdges = page.locator('#attempt path[data-wire]')
  const values = (locator, field) => locator.evaluateAll((nodes, field) =>
    nodes.map(node => node.dataset[field]).sort(), field)
  const fixedExpected = ['12-13', '22-23', ...([3, 6].includes(question) ? ['32-33'] : [])]
  await act('question', String(question), '')
  assert.deepEqual(await page.locator('#attempt .prompt li').allTextContents(), prompts[question - 1])
  const pole = page.locator('#attempt svg')
  const labels = await pole.locator('text.pole-label:is(.la-top,.la-bottom,.cos-top,.cos-bottom)').allTextContents()
  assert.ok(labels.length > 0 && labels.every(label => label.trim() === ''), 'LA/COS labels appear in the diagram')
  assert.equal(await pole.locator('.pole-base path[d="M4 260C13 260 10 244 20 244C28 244 25 253 32 253"]').count(), 0,
    'the original black LA/COS jumper must not be in the empty pole')
  const originalFixed = await fixed.evaluateAll(nodes => nodes.map(node => node.outerHTML))
  assert.equal(originalFixed.length, fixedExpected.length + ([3, 6].includes(question) ? 6 : 0))
  const supplied = prefilledFor(question)
  let edges = [], history = [], prefill = false
  const replace = next => {
    history = [...history, edges]
    edges = next
  }
  const undo = async () => {
    await stablePress(control('undo'))
    edges = history.at(-1)
    history = history.slice(0, -1)
  }
  const verify = async () => {
    const editable = edges.filter(edge => !(prefill && supplied.includes(edge)))
    assert.deepEqual(await values(list, 'value'), [...editable].sort())
    const shown = [...new Set([...edges, ...(prefill ? supplied : [])])].sort()
    assert.deepEqual(await values(svgEdges, 'wire'), shown)
    const measured = {...lengths[question-1], ...aliases[question-1]}
    const expected = shown.filter(edge => Object.hasOwn(measured,edge)).map(edge => [edge, measured[edge]])
    const labels = await pole.locator('[data-length-for]').evaluateAll(nodes => nodes.map(node =>
      [node.dataset.lengthFor, Number(node.textContent.trim())]).sort(([a],[b]) => a.localeCompare(b,'en')))
    assert.deepEqual(Object.fromEntries(labels),Object.fromEntries(expected))
    assert.equal(labels.length,expected.length)
    assert.equal(await control('undo').isEnabled(), history.length > 0)
    assert.equal(await control('clear').isEnabled(), editable.length > 0)
    assert.deepEqual(await fixed.evaluateAll(nodes => nodes.map(node => node.outerHTML)), originalFixed)
    assert.deepEqual(await values(page.locator('#attempt path[data-fixed]'), 'fixed'), fixedExpected)
  }
  const step = async (description, action) => {
    trace.push(description)
    await action()
    await verify()
  }
  const pair = (a, b, locked = false) => step(`tap ${a} ${b}`, async () => {
    await stablePress(pin(a))
    assert.equal(await pin(a).getAttribute('aria-pressed'), 'true')
    await stablePress(pin(b))
    assert.equal(await pin(a).getAttribute('aria-pressed'), 'false')
    if (locked) return
    const edge = key(a, b)
    replace(edges.includes(edge) ? edges.filter(value => value !== edge) : [...edges, edge])
  })

  await verify()
  trace.push('viewport and SVG controls')
  await checkViewport(page, touch, pin)
  await pair('12', '13', true)
  await pair('11', '14')
  await pair('11', '21')
  await pair('14', '11')
  await step('undo reverse deletion', undo)
  await step('list delete 11-21', async () => {
    await act('remove-wire', '11-21')
    replace(edges.filter(edge => edge !== '11-21'))
  })
  await step('undo list deletion', undo)
  if (question === 1) await step('nearest overlapping wire gets the pointer hit', async () => {
    await checkOverlap(page, touch, control)
  })
  await wireConfirmation(page, touch, control, geometry, step, () => {
    replace(edges.filter(edge => edge !== '11-14'))
  })
  const random = randomFor(seed ^ question)
  const pairs = [['11', '14'], ['11', '21'], ['14', '21'], ['G1', 'R0']]
  for (let i = 0; i < 8; i++) {
    const index = Math.floor(random() * 6)
    if (index === 4 && history.length) await step('undo random edit', undo)
    else if (index === 5 && edges.length) {
      await step('clear editable wires', async () => {
        await act('clear')
        replace([])
      })
    } else {
      const endpoints = pairs[index % pairs.length]
      await pair(...(random() < .5 ? endpoints : [...endpoints].reverse()))
    }
  }
  if (edges.length) await step('clear before grading', async () => { await act('clear'); replace([]) })
  if (![3, 6].includes(question)) await pair('HA', 'CAU')
  await step('enter prefill', async () => { await act('prefill'); prefill = true })
  if (![3, 6].includes(question)) {
    assert.ok((await values(svgEdges, 'wire')).includes('CAU-HA'))
    await pair('CAU', 'HA', true)
  }
  await pair(alternatives[question - 1], 'R0')
  await pair('G1', 'R0')
  await step('submit and clear wrong', async () => {
    await act('submit')
    await act('clear-wrong')
    replace(edges.filter(edge => edge !== 'G1-R0'))
  })
  await step('undo clear wrong', undo)
  await step('exit prefill', async () => { await act('prefill'); prefill = false })
  await step('change question and reset edit state', async () => {
    await act('question', String(question % 6 + 1), '')
    await act('question', String(question), '')
    edges = []
    history = []
  })
  if (geometryFailures.length) {
    throw new AggregateError(geometryFailures, `${geometryFailures.length} exact geometry counterexamples`)
  }
}

async function checkViewport(page, touch, pin) {
  assert.equal(await page.locator('#attempt [data-action="zoom"], #attempt [data-action="layer"]').count(), 0)
  const controls = page.locator('button[data-action="tab"], #undo-bar button')
  for (const {width, height} of await controls.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()))) {
    assert.ok(width >= 44 && height >= 44, JSON.stringify({width, height}))
  }
  const svg = page.locator('#attempt svg.practice')
  await svg.evaluate(node => node.scrollIntoView({block:'center',inline:'nearest'}))
  const view = await svg.getAttribute('viewBox')
  for (const id of ['HA','LAU','CAU','R0','left','11','12','13','14','13','12']) {
    const terminal = pin(id)
    const point = await terminal.evaluate(node => {
      const circle = node.parentElement.querySelector('circle')
      const center = new DOMPoint(circle.cx.baseVal.value, circle.cy.baseVal.value)
        .matrixTransform(circle.getScreenCTM())
      return {x:Math.round(center.x), y:Math.round(center.y + 6)}
    })
    assert.ok(await page.evaluate(({x,y}) => x >= 0 && y >= 0 && x < innerWidth && y < innerHeight, point), id)
    const tap = () => touch ? page.touchscreen.tap(point.x,point.y) : page.mouse.click(point.x,point.y)
    await tap()
    assert.equal(await terminal.getAttribute('aria-pressed'), 'true', id)
    await tap()
    assert.equal(await terminal.getAttribute('aria-pressed'), 'false', id)
    assert.equal(await svg.getAttribute('viewBox'), view)
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
}

async function checkOverlap(page, touch, control) {
  const hit = control('select-wire', '11-14')
  await hit.evaluate(path => path.scrollIntoView({ block: 'center', inline: 'center' }))
  const point = await hit.evaluate(path => {
    const style = getComputedStyle(path)
    if (parseFloat(style.strokeWidth) !== 44 || style.vectorEffect !== 'non-scaling-stroke') return null
    const other = path.closest('svg').querySelector('.hit-wire[data-value="11-21"]')
    const screenPoint = (wire, length) => {
      const { x, y } = wire.getPointAtLength(length)
      return new DOMPoint(x, y).matrixTransform(wire.getScreenCTM())
    }
    const sample = wire => Array.from({length:401}, (_, i) =>
      screenPoint(wire, wire.getTotalLength() * i / 400))
    const ownPoints = sample(path), otherPoints = sample(other)
    const terminals = [...path.closest('svg').querySelectorAll('.node-hit')].map(node => {
      const rect = node.getBoundingClientRect()
      return {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2}
    })
    let fallback = null
    for (const center of ownPoints.filter((_, i) => i % 10 === 0)) {
      for (const dx of [0,-4,4,-8,8,-12,12]) {
        for (const dy of [0,-4,4,-8,8,-12,12]) {
          const x = Math.round(center.x + dx), y = Math.round(center.y + dy)
          const nearest = points => Math.min(...points.map(p => Math.hypot(p.x-x,p.y-y)))
          const own = nearest(ownPoints), competitor = nearest(otherPoints)
          if (competitor > 21 || competitor - own < 4 || nearest(terminals) - own < 3) continue
          const elements = document.elementsFromPoint(x, y)
          if (!elements.includes(path) || elements[0]?.matches('.node-hit')) continue
          if (elements[0] === other) return {x,y}
          if (elements[0] === path) fallback ??= {x,y}
        }
      }
    }
    if (fallback) return fallback
    return null
  })
  assert.ok(point, 'the 44px hit areas must overlap along the intended wire')
  await (touch ? page.touchscreen.tap(point.x, point.y) : page.mouse.click(point.x, point.y))
  assert.equal(await control('confirm-wire', '11-14').count(), 1)
  assert.equal(await control('confirm-wire', '11-21').count(), 0)
  await page.keyboard.press('Escape')
  assert.equal(await control('confirm-wire', '11-14').count(), 0)
}

async function wireConfirmation(page, touch, control, geometry, step, remove) {
  const target = control('select-wire', '11-14')
  const confirm = control('confirm-wire', '11-14')
  const highlight = async () => {
    await target.scrollIntoViewIfNeeded()
    const before = await geometry()
    await target.focus()
    await page.keyboard.press('Enter')
    assert.deepEqual(await geometry(), before, 'highlight moves canvas')
    assert.equal(await page.locator('#attempt .selected-wire').count(), 1)
    const box = await confirm.boundingBox()
    const viewport = page.viewportSize()
    assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.y >= 0 &&
      box.x + box.width <= viewport.width && box.y + box.height <= viewport.height, JSON.stringify(box))
    return before
  }
  await step('highlight then Escape', async () => {
    const before = await highlight()
    await page.keyboard.press('Escape')
    assert.equal(await confirm.count(), 0)
    assert.deepEqual(await geometry(), before, 'cancel moves canvas')
  })
  await step('highlight then confirm', async () => {
    await highlight()
    await (touch ? confirm.tap() : confirm.click())
    remove()
  })
}

async function checkModes(page, touch) {
  const { act, control } = driver(page, touch)
  await act('question', 1, '')
  assert.equal(await questionButton(page, 1).getAttribute('aria-pressed'), 'true')
  await act('blitz', '', '')
  assert.ok(await page.locator('#blitz-clock').isVisible())
  await act('submit')
  assert.ok(await control('undo').isDisabled())
  assert.equal(await page.locator('#attempt .node-hit').count(), 0)
  assert.ok(await control('blitz-next').isEnabled())
  await act('blitz-next')
  assert.ok(await control('submit').isEnabled())
  await act('blitz', '', '')
  assert.equal(await page.locator('#blitz-clock').isVisible(), false)
  await act('tab', 'lesson', '')
  const stats = page.locator('#mastery [data-stat]')
  assert.equal(await stats.count(), 6)
  assert.ok((await stats.allTextContents()).some(text => /[1-9] 次作答/.test(text)))
  page.once('dialog', dialog => dialog.dismiss())
  await act('reset', '', '#mastery')
  assert.ok((await stats.allTextContents()).some(text => /[1-9] 次作答/.test(text)))
  page.once('dialog', dialog => dialog.accept())
  await act('reset', '', '#mastery')
  for (const stat of await stats.allTextContents()) assert.match(stat, /0 次作答 · 0 次通過/)
  await page.reload()
  await act('tab', 'lesson', '')
  for (const stat of await stats.allTextContents()) assert.match(stat, /0 次作答 · 0 次通過/)
}

const failures = []
for (const [engine, options] of [
  [chromium, { viewport: { width: 1280, height: 900 } }],
  [webkit, { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } }],
]) {
  const browser = await engine.launch()
  try {
    for (const seed of seeds) {
      const { context, blocked } = await isolatedContext(browser, options, seed)
      try {
        const page = await context.newPage()
        page.setDefaultTimeout(3500)
        const errors = []
        page.on('pageerror', error => errors.push(String(error)))
        await page.goto(url)
        for (let question = 1; question <= 6; question++) {
          const trace = []
          const label = `${engine.name()} Q${question} seed=${seed}`
          try {
            await traceQuestion(page, Boolean(options.hasTouch), question, seed, trace)
            console.info(label, 'passed', trace.length, JSON.stringify(trace))
          } catch (error) {
            console.error(label, 'failed', trace.length, JSON.stringify(trace), error.message)
            failures.push(new Error(label + ' ' + JSON.stringify(trace), { cause: error }))
          }
        }
        await checkModes(page, Boolean(options.hasTouch))
        assert.deepEqual(blocked, [])
        assert.deepEqual(errors, [])
        console.info(engine.name(), 'seed=' + seed, 'mode/reset and traffic checks passed')
      } catch (error) {
        failures.push(new Error(engine.name() + ' seed=' + seed + ' context', { cause: error }))
      } finally {
        await context.close()
      }
    }
  } finally {
    await browser.close()
  }
}
if (failures.length) throw new AggregateError(failures, 'Seeded browser journeys failed')
