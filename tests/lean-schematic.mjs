import assert from 'node:assert/strict'

export async function checkFlatDrawing(svg, question) {
  const faults = await svg.evaluate((root, phases) => {
    const labels = [...root.querySelectorAll('text')].filter(node => node.getClientRects().length)
    const equipment = labels.filter(node => /熔絲鏈|避雷器/.test(node.textContent))
    const cuts = labels.filter(node => node.hasAttribute('data-length-for'))
    const painted = [...root.querySelectorAll('path,rect,circle,ellipse,line,polygon,g')]
      .filter(node => node.getClientRects().length)
    const faults = []
    if (labels.some(node => /^\d+$/.test(node.textContent.trim()) &&
        !node.hasAttribute('data-length-for'))) faults.push('terminal degree digits are painted')
    if (labels.some(node => node.textContent.includes('未使用'))) faults.push('inactive bus label is painted')
    if (painted.some(node => {
      const { fill, stroke, filter } = getComputedStyle(node)
      return /url\(/.test(fill + stroke) || filter !== 'none'
    })) faults.push('hardware still uses gradient or filter paint')
    for (const name of ['熔絲鏈', '避雷器']) {
      if (equipment.filter(node => node.textContent.includes(name)).length !== phases) {
        faults.push(name + ' label missing or duplicated')
      }
    }
    for (const label of [...equipment, ...cuts]) {
      const matrix = label.getScreenCTM()
      const font = parseFloat(getComputedStyle(label).fontSize)
      const limit = equipment.includes(label) ? 12 : 16
      const rendered = font * Math.hypot(matrix.c, matrix.d)
      if (rendered > limit * Math.hypot(matrix.c, matrix.d) || label.getBoundingClientRect().height <= 0) {
        faults.push(label.textContent + ' rendered at ' + rendered.toFixed(2) + ' CSS px (font ' + font + ' SVG units)')
      }
    }
    return faults
  }, [4, 5].includes(question) ? 2 : 3)
  assert.deepEqual(faults, [])
}

const wireSelector = 'path:is([data-wire],[data-fixed],[data-locked])'
const annotation = '[data-length-for]'
const press = (locator, touch) => touch ? locator.tap() : locator.click()

export async function checkLengthToggle(svg, touch) {
  const toggle = svg.locator('xpath=ancestor::figure').getByRole('button', { name: /顯示線長|顯示學校裁線長度/ })
  assert.equal(await toggle.count(), 1, 'visible length control for this schematic')
  assert.match(await toggle.innerText(), /顯示線長/, 'length control label')
  assert.equal(await toggle.getAttribute('aria-pressed'), 'true')
  const read = () => svg.evaluate((root, selector) => {
    const { x, y, width, height } = root.getBoundingClientRect()
    return { box: [x, y + scrollY, width, height], documentHeight: document.documentElement.scrollHeight,
      wires: [...root.querySelectorAll(selector)].map(wire => wire.getAttribute('d')) }
  }, wireSelector)
  const labels = svg.locator(annotation)
  const baseline = await read()
  const values = await labels.allTextContents()
  assert.ok(values.length, 'exercise toggle with actual wire annotations')
  await press(toggle, touch)
  assert.equal(await toggle.getAttribute('aria-pressed'), 'false')
  assert.equal(await labels.count(), 0)
  assert.deepEqual(await read(), baseline)
  await press(toggle, touch)
  assert.equal(await toggle.getAttribute('aria-pressed'), 'true')
  assert.deepEqual(await labels.allTextContents(), values)
  assert.deepEqual(await read(), baseline)
}

function phasesFor(question) {
  return [4, 5].includes(question) ? [['A', '170'], ['C', '100']] :
    [['A', '170'], ['B', '80'], ['C', '100']]
}

export async function checkHighLengths(svg, question) {
  for (const [phase, length] of phasesFor(question)) {
    const key = 'C' + phase + 'U-H' + phase
    const wire = svg.locator('path[data-wire="' + key + '"]')
    assert.equal(await wire.count(), 1, key)
    assert.ok(await wire.evaluate(path => {
      const [red, green, blue] = getComputedStyle(path).stroke.match(/\d+/g).map(Number)
      return blue > green && green > red
    }), key + ' has the blue HV tap paint')
    assert.deepEqual(await svg.locator(annotation + '[data-length-for="' + key + '"]').allTextContents(), [length], key)
  }
  if ([4, 5].includes(question)) {
    assert.equal(await svg.locator('[data-node="HB"],[data-length-for="CBU-HB"]').count(), 0)
  }
}

export async function checkHoverName(page, svg, touch) {
  if (touch) return
  await svg.locator('[data-node="CAU"] [role="button"]').hover()
  const figure = svg.locator('xpath=ancestor::figure')
  assert.ok(await figure.getByText('A 熔絲鏈上端', { exact: true }).isVisible(), 'hover shows fuse-chain terminal name')
  await svg.locator('[data-node="LAU"] [role="button"]').hover()
  assert.ok(await figure.getByText('A 相避雷器上端', { exact: true }).isVisible(), 'hover shows arrester terminal name')
}

export async function drawHighLeads(page, svg, question, touch, wrong = false) {
  const hit = id => svg.locator('[data-node="' + id + '"] [role="button"]')
  for (const [phase] of phasesFor(question)) {
    const equipment = hit((wrong ? 'L' : 'C') + phase + 'U')
    const hot = hit('H' + phase)
    const name = wrong ? '避雷器上端' : '熔絲鏈上端'
    assert.match(await equipment.getAttribute('aria-label'), new RegExp(name))
    const status = svg.locator('xpath=ancestor::figure').getByRole('status')
    const order = phase === 'B' ? [hot, equipment] : [equipment, hot]
    await press(order[0], touch)
    assert.match(await status.innerText(), new RegExp(phase === 'B' ? '活線夾' : name))
    await press(order[1], touch)
    if (wrong) {
      const key = 'H' + phase + '-L' + phase + 'U'
      assert.equal(await svg.locator('path[data-wire="' + key + '"]').count(), 1, key)
      assert.equal(await svg.locator(annotation + '[data-length-for="' + key + '"]').count(), 0, key)
    }
  }
}

export async function finishQ3(svg, touch) {
  const remaining = ['CAU-LAU', 'CBU-LBU', 'CCU-LCU',
    '14-21', '24-31', '11-34', '21-R0', '11-R1', '31-R2',
    'G1-G2', 'G2-G3', 'G1-left', 'R0-left', 'LAD-LBD', 'LBD-LCD', 'LAD-right']
  for (const key of remaining) {
    for (const id of key.split('-')) {
      await press(svg.locator('[data-node="' + id + '"] [role="button"]'), touch)
    }
    assert.equal(await svg.locator('path[data-wire="' + key + '"]').count(), 1, key)
  }
}
