import assert from 'node:assert/strict'

export async function checkLengthLayout(svg, description, allLabels = false, lean = false) {
  const failures = await svg.evaluate((root, { allLabels, lean }) => {
    const context = document.createElement('canvas').getContext('2d')
    const rect = root.getBoundingClientRect()
    const bounds = [Math.max(0, rect.left), rect.top, Math.min(innerWidth, rect.right), rect.bottom]
    const boxes = [...root.querySelectorAll('text')].flatMap(node => {
      const style = getComputedStyle(node)
      if (!node.textContent.trim() || style.display === 'none' || style.visibility !== 'visible' ||
          !node.getClientRects().length) return []
      context.font = [style.fontWeight, style.fontSize, style.fontFamily].join(' ')
      context.textAlign = {start:'left',middle:'center',end:'right'}[style.textAnchor]
      const metrics = context.measureText(node.textContent)
      const x = node.x.baseVal.getItem(0).value
      const y = node.y.baseVal.getItem(0).value
      const halo = style.stroke === 'none' ? 0 : parseFloat(style.strokeWidth) / 2
      const matrix = node.getScreenCTM()
      const project = padding => {
        const points = [x - metrics.actualBoundingBoxLeft - padding, x + metrics.actualBoundingBoxRight + padding]
          .flatMap(px => [y - metrics.actualBoundingBoxAscent - padding, y + metrics.actualBoundingBoxDescent + padding]
          .map(py => new DOMPoint(px, py).matrixTransform(matrix)))
        return [Math.min(...points.map(p => p.x)), Math.min(...points.map(p => p.y)),
          Math.max(...points.map(p => p.x)), Math.max(...points.map(p => p.y))]
      }
      return [{node, ink:project(0), box:project(halo)}]
    })
    const luminance = color => {
      context.fillStyle = color.trim()
      const channels = context.fillStyle.slice(1).match(/../g).map(value => parseInt(value,16)/255)
      return channels.reduce((sum, value, i) =>
        sum + [.2126,.7152,.0722][i] * (value <= .04045 ? value / 12.92 : ((value + .055)/1.055)**2.4), 0)
    }
    const background = getComputedStyle(root).getPropertyValue('--panel')
    const overlaps = ([l,t,r,b],[L,T,R,B]) => l < R && r > L && t < B && b > T
    const glyphs = [...root.querySelectorAll('[data-node] circle:not(.connected-peer), [data-sleeve]')]
      .filter(node => Number(getComputedStyle(node).opacity) > 0)
    const busRails = [...root.querySelectorAll('[data-bus-rail]')]
    if (busRails.length !== 4) throw new Error('Expected four bus rails in the diagram')
    const intersectsGlyph = ([l,t,r,b], g, radius, circle) => {
      if (!circle) return overlaps([l,t,r,b],[g.left-radius,g.top-radius,g.right+radius,g.bottom+radius])
      const x = (g.left+g.right)/2, y = (g.top+g.bottom)/2
      return (Math.max(l-x,0,x-r)/(g.width/2+radius))**2 +
        (Math.max(t-y,0,y-b)/(g.height/2+radius))**2 < 1
    }
    const routes = lean ? [...root.querySelectorAll('path:is([data-wire],[data-fixed],[data-locked])')]
      .map(path => {
        const key = path.dataset.wire || path.dataset.fixed || path.dataset.locked
        const matrix = path.getScreenCTM()
        const scale = Math.hypot(matrix.a, matrix.b)
        const style = getComputedStyle(path)
        const stroke = parseFloat(style.strokeWidth) *
          (style.vectorEffect === 'non-scaling-stroke' ? 1 : scale) / 2
        const length = path.getTotalLength()
        const steps = Math.max(1, Math.ceil(length * scale * 3))
        const points = Array.from({length: steps + 1}, (_, i) =>
          path.getPointAtLength(length * i / steps).matrixTransform(matrix))
        return { key, stroke, points }
      }) : []
    const hardware = lean ? [...root.querySelectorAll('.pole-base :is(path,rect,circle,ellipse,polygon)')]
      .filter(shape => !shape.closest('[data-pipe],[data-bus-rail],[data-length-rail]') &&
        shape.getBBox().height < root.viewBox.baseVal.height / 2)
      .map(shape => ({ shape, rect: shape.getBoundingClientRect(), style: getComputedStyle(shape),
        inverse: shape.getScreenCTM().inverse() })) : []
    const touches = ([left, top, right, bottom], points, radius) => points.some(({x,y}) =>
      Math.hypot(Math.max(left-x, 0, x-right), Math.max(top-y, 0, y-bottom)) <= radius)
    const hardwareContact = ([left, top, right, bottom], {shape, rect, style, inverse}) => {
      if (!overlaps([left,top,right,bottom], [rect.left-1,rect.top-1,rect.right+1,rect.bottom+1])) return false
      const cols = Math.max(1, Math.ceil((right-left)*3)), rows = Math.max(1, Math.ceil((bottom-top)*3))
      for (let i = 0; i <= cols; i++) for (let j = 0; j <= rows; j++) {
        const point = new DOMPoint(left+(right-left)*i/cols, top+(bottom-top)*j/rows).matrixTransform(inverse)
        if (style.stroke !== 'none' && shape.isPointInStroke(point)) return true
        if (style.fill !== 'none' && shape.isPointInFill(point)) return true
      }
      return false
    }
    return boxes.filter(({node}) => allLabels || node.hasAttribute('data-length-for')).flatMap(({node,box,ink}) => {
      const id = node.dataset.lengthFor || node.textContent
      const issues = []
      const [l,t,r,b] = box
      if (l < bounds[0] || t < bounds[1] || r > bounds[2] || b > bounds[3]) issues.push('clipped')
      const style = getComputedStyle(node)
      if (node.hasAttribute('data-length-for')) {
        const a = luminance(style.fill), c = luminance(background)
        if (style.visibility !== 'visible' || Number(style.opacity) < 1 ||
            !((Math.max(a,c)+.05)/(Math.min(a,c)+.05) >= 4.5)) issues.push('contrast or visibility')
      }
      if (lean && (node.hasAttribute('data-length-for') || /熔絲鏈|避雷器/.test(node.textContent))) {
        const own = routes.find(route => route.key === node.dataset.lengthFor)
        if (node.hasAttribute('data-length-for') && (!own || !touches(box, own.points, own.stroke + 24 * Math.hypot(root.getScreenCTM().a, root.getScreenCTM().b)))) {
          issues.push('not adjacent to its own route')
        }
        if (own && touches(ink, own.points, 0)) issues.push('own route crosses ink')
        for (const {key, stroke, points} of routes) {
          if (key !== node.dataset.lengthFor && touches(box, points, stroke)) {
            issues.push('foreign wire ' + key + (touches(ink, points, 0) ? ' (centerline crosses ink)' : ' (stroke meets halo)'))
          }
        }
        const obstacle = hardware.find(item => hardwareContact(box, item))
        if (obstacle) issues.push('equipment shape ' + obstacle.shape.outerHTML.slice(0, 140) +
          (hardwareContact(ink, obstacle) ? ' (ink bounds)' : ' (halo bounds)'))
      }
      for (const other of boxes) {
        if (node !== other.node && overlaps(box,other.box)) {
          issues.push('text '+(other.node.dataset.lengthFor || other.node.textContent)+
            (overlaps(ink,other.ink) ? ' (ink bounds)' : ' (halo bounds)'))
        }
      }
      for (const glyph of [...glyphs, ...busRails, ...(allLabels ? root.querySelectorAll('[data-length-rail]') : [])]) {
        const g = glyph.getBoundingClientRect()
        const style = getComputedStyle(glyph)
        const matrix = glyph.getScreenCTM()
        const scale = style.vectorEffect === 'non-scaling-stroke'
          ? 1 : Math.max(Math.hypot(matrix.a,matrix.b),Math.hypot(matrix.c,matrix.d))
        const radius = style.stroke === 'none' ? 0 : parseFloat(style.strokeWidth) * scale / 2
        const circle = glyph.localName === 'circle'
        if (intersectsGlyph(box,g,radius,circle)) {
          issues.push('glyph '+(glyph.closest('[data-node]')?.dataset.node ||
            glyph.getAttribute('data-sleeve') || (glyph.hasAttribute('data-bus-rail') ? 'bus rail' : 'phase rail'))+
            (intersectsGlyph(ink,g,radius,circle) ? ' (ink bounds)' : ' (halo bounds)'))
        }
      }
      return issues.length ? [{id,issues}] : []
    })
  }, { allLabels, lean })
  assert.deepEqual(failures, [], description)
}
