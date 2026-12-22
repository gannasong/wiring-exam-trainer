import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { runInNewContext } from 'node:vm'

const [baseline, candidate, suite] = process.argv.slice(2)
assert.ok(baseline && candidate && suite && process.env.TRAINER_PLAYWRIGHT,
  'Usage: TRAINER_PLAYWRIGHT=… PLAYWRIGHT_BROWSERS_PATH=… node tests/benchmark.mjs BASE.html CANDIDATE.html PINNED_TEST.mjs')
const { chromium, webkit, devices } = await import(process.env.TRAINER_PLAYWRIGHT)
const emit = record => process.stdout.write(JSON.stringify(record) + '\n')

function inventory(html) {
  // Literal source tables only. Geometry embedded in renderer functions is counted as logic.
  const data = /^const (?:primaryConfigs|questions|starTrees|phaseGeometry|rodHeights|schoolV|classicV|schoolOpen|presetGeometry|schoolPrimaryRoutes|deltaSecondaryRoutes|cutLabelPositions|examText)\s*=/
  const partition = { examDataAndGeometry: { lines: 0, bytes: 0 }, logicAndCss: { lines: 0, bytes: 0 }, documentMarkup: { lines: 0, bytes: 0 } }
  let inData = false
  let declarations = 0
  let code = false
  for (const line of html.match(/[^\n]*\n|[^\n]+$/g)) {
    if (/^<(style|script)\b/.test(line)) code = true
    if (/^<\/(style|script)>/.test(line)) code = false
    const markup = /^<(\/?script|\/?style)\b/.test(line) || !code
    if (data.test(line)) {
      inData = true
      declarations++
    }
    const bucket = markup ? partition.documentMarkup :
      inData ? partition.examDataAndGeometry : partition.logicAndCss
    if ((data.test(line) && line.trimEnd().endsWith(';')) || /^[}\]](?:\);)?\n$/.test(line)) inData = false
    bucket.lines++
    bucket.bytes += Buffer.byteLength(line)
  }
  assert.equal(declarations, 13)
  assert.equal(inData, false)
  return partition
}

function nodeSample(suiteFile, html) {
  const domain = html.match(/<script id="domain">([\s\S]*?)<\/script>/)[1]
  const bootStart = performance.now()
  const { bootMs, run, candidates } = runInNewContext(domain + `
    ({
      bootMs: performance.now()-bootStart,
      candidates: JSON.stringify(rowCandidates),
      run: loops => {
        const started = performance.now();
        let passed = 0;
        for (let i = 0; i < loops; i++) for (const [index,q] of questions.entries()) {
          const s = scenes[index];
          passed += grade(index+1,canonical(q)).filter(row=>row.ok).length;
          passed += gradeGraph(index+1,{edges:s.solution,groove:q.groove}).filter(row=>row.ok).length;
          passed += Object.hasOwn(s.nodes,'14');
        }
        return { ms: performance.now()-started, passed };
      },
    })
  `, { performance, bootStart })
  const warmup = run(20)
  const grading = run(250)
  assert.equal(grading.passed * 20, warmup.passed * 250)
  const started = performance.now()
  const tap = execFileSync(process.execPath, ['--test', suiteFile], { encoding: 'utf8' })
  const suiteMs = performance.now() - started
  const count = Number(tap.match(/^# tests (\d+)/m)?.[1])
  assert.equal(count, 294)
  assert.match(tap, /^# fail 0$/m)
  return { timings: { bootMs, grading, suiteMs, tests: count }, candidates }
}

async function browserSample(browser, options, file) {
  const context = await browser.newContext({ ...options, serviceWorkers: 'block' })
  try {
    const page = await context.newPage()
    const issues = []
    page.on('pageerror', error => issues.push(error.message))
    await context.route(/^https?:/, route => {
      issues.push('unexpected HTTP request')
      return route.abort()
    })
    await context.routeWebSocket(/.*/, socket => {
      issues.push('unexpected WebSocket connection')
      return socket.close()
    })
    await page.addInitScript(() => {
      window.renders = []
      document.addEventListener('click', event => {
        if (event.target.closest('[data-action="groove"]')) performance.mark('groove-start')
      }, true)
    })
    await page.goto(pathToFileURL(file).href)
    const initMs = await page.evaluate(() => performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd)
    await page.locator('nav [data-value="exam"]').click()
    await page.locator('#pick').selectOption('3')
    await page.evaluate(() => {
      document.addEventListener('click', event => {
        if (!event.target.closest('[data-action="groove"]')) return
        const svg = document.querySelector('#attempt svg')
        const { x, y, width, height } = svg.getBoundingClientRect()
        const ms = performance.now() - performance.getEntriesByName('groove-start').at(-1).startTime
        window.renders.push({ ms, bounds: [x, y, width, height] })
      })
    })
    const snapshots = []
    const renders = []
    for (let i = 0; i < 6; i++) {
      const control = page.locator('#exam [data-action="groove"][data-value="' + (i % 2 ? 'top' : 'side') + '"]')
      if (options.hasTouch) await control.tap()
      else await control.press('Enter')
      const result = await control.evaluate(button => {
        const svg = document.querySelector('#attempt svg')
        return { ...window.renders.at(-1), svg: svg.outerHTML, pressed: button.getAttribute('aria-pressed') }
      })
      assert.equal(result.pressed, 'true')
      const { ms, ...snapshot } = result
      renders.push(ms)
      snapshots.push(snapshot)
    }
    assert.deepEqual(issues, [])
    return { initMs, renders, snapshots }
  } finally {
    await context.close()
  }
}

async function compare() {
  const files = [baseline, candidate].map(file => resolve(file))
  const html = files.map(file => readFileSync(file, 'utf8'))
  emit({ files, inventory: html.map(inventory) })
  const temp = mkdtempSync(join(tmpdir(), 'trainer-benchmark-'))
  try {
    const suites = files.map((file, side) => {
      const root = join(temp, String(side))
      mkdirSync(join(root, 'tests'), { recursive: true })
      const dest = join(root, 'tests', 'grading.test.mjs')
      copyFileSync(file, join(root, 'index.html'))
      copyFileSync(suite, dest)
      return dest
    })
    for (let run = 0; run < 7; run++) {
      const samples = []
      for (const side of [run % 2, 1 - run % 2]) {
        samples[side] = nodeSample(suites[side], html[side])
        emit({ run, side, ...samples[side].timings })
      }
      const [before, after] = samples
      assert.equal(after.candidates, before.candidates)
      assert.equal(after.timings.grading.passed, before.timings.grading.passed)
    }
  } finally {
    rmSync(temp, { recursive: true })
  }
  for (const [engine, options] of [
    [chromium, { viewport: { width: 1280, height: 900 } }],
    [webkit, { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } }],
  ]) {
    const browser = await engine.launch()
    try {
      for (let run = 0; run < 7; run++) {
        const samples = []
        for (const side of [run % 2, 1 - run % 2]) {
          const { snapshots, ...timings } = await browserSample(browser, options, files[side])
          samples[side] = snapshots
          emit({ engine: engine.name(), run, side, ...timings })
        }
        assert.deepEqual(samples[1], samples[0])
      }
    } finally {
      await browser.close()
    }
  }
}

await compare()
