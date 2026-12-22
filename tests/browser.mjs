import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
const { chromium, webkit, devices } = await import(process.env.TRAINER_PLAYWRIGHT)
const url = pathToFileURL(resolve('index.html')).href

for (const [engine, options] of [
  [chromium, {viewport:{width:1280,height:900}}],
  [webkit, {...devices['iPhone 13'],viewport:{width:390,height:844}}],
]) {
  const browser = await engine.launch()
  try {
    const context = await browser.newContext({...options,offline:engine===chromium})
    await context.route(/^https?:/,route=>route.abort())
    const page = await context.newPage()
    const errors = []
    const requests = []
    page.on('pageerror',error=>errors.push(String(error)))
    page.on('console',message=>{if(message.type()==='error') errors.push(message.text())})
    page.on('request',request=>{if(/^https?:/.test(request.url())) requests.push(request.url())})
    const press = async selector => options.hasTouch ? page.locator(selector).tap() : page.locator(selector).click()
    await page.goto(url)
    assert.equal(await page.locator('#exam-title').textContent(),'盲抽練習')
    assert.equal(await page.locator('#attempt svg [data-wire]').count(),0)
    for (const selector of ['#lesson','#exam','#mastery']) {
      await press('[data-action="tab"][data-value="'+selector.slice(1)+'"]')
      assert.ok(await page.locator(selector).isVisible())
      const sizes = await page.evaluate(()=>({
        width:document.documentElement.scrollWidth, viewport:innerWidth,
        small:[...document.querySelectorAll('button,select')].filter(x=>x.getClientRects().length)
          .filter(x=>{const b=x.getBoundingClientRect();return b.width<44||b.height<44}).map(x=>x.textContent),
      }))
      assert.equal(sizes.width,sizes.viewport)
      assert.deepEqual(sizes.small,[])
      if (selector === '#lesson') {
        for (let i=1;i<=6;i++) {
          await press('[data-action="lesson"][data-value="'+i+'"]')
          assert.equal(await page.locator('#lesson svg [data-wire="system"]').count(),1)
          assert.equal(await page.locator('#lesson svg [data-wire="tank"]').count(),1)
          assert.equal(await page.locator('#lesson svg [data-wire^="lv"]').count(),i%2 ? 3 : 4)
        }
      }
    }
    await press('[data-action="tab"][data-value="exam"]')
    await page.selectOption('#pick','2')
    await press('[data-action="submit"]')
    assert.match(await page.locator('#result').textContent(),/190V 高腳/)
    assert.ok(await page.locator('[data-action="submit"]').isDisabled())
    await press('[data-action="compare"]')
    assert.equal(await page.locator('#answer svg [data-wire="system"]').count(),1)
    assert.equal(await page.locator('#attempt svg [data-wire="system"].missing').count(),1)
    await page.selectOption('#primary','vv')
    await press('[data-action="short-all"]')
    const terminal = id => press('[data-action="terminal"][data-value="'+id+'"]')
    await terminal('21')
    await terminal('14')
    assert.equal(await page.locator('#attempt svg [data-wire="14-21"]').count(),1)
    for (const [index,id] of ['13','14','11','24'].entries()) {
      await press('[data-action="row"][data-value="'+index+'"]')
      await terminal(id)
    }
    await page.selectOption('#tank','right')
    await page.selectOption('#system','right')
    await page.selectOption('#la','left')
    await page.selectOption('#groove','side')
    await press('[data-action="submit"]')
    assert.match(await page.locator('#result').textContent(),/全數通過/)
    assert.equal(await page.locator('#attempt svg [data-wire="lv0"].correct').count(),1)
    assert.equal(await page.locator('#attempt svg [data-wire="lv0"].missing').count(),0)
    if (process.env.TRAINER_SHOTS) {
      await page.evaluate(()=>scrollTo(0,0))
      await page.screenshot({path:resolve(process.env.TRAINER_SHOTS,engine.name()+'-exam.png'),fullPage:true})
      await press('[data-action="tab"][data-value="lesson"]')
      await press('[data-action="lesson"][data-value="6"]')
      await page.evaluate(()=>scrollTo(0,0))
      await page.screenshot({path:resolve(process.env.TRAINER_SHOTS,engine.name()+'-lesson.png'),fullPage:true})
    }
    await page.reload()
    await press('[data-action="tab"][data-value="mastery"]')
    assert.match(await page.locator('[data-stat="2"]').textContent(),/2 次作答.*1 次通過/)
    page.once('dialog',dialog=>dialog.dismiss())
    await press('[data-action="reset"]')
    assert.match(await page.locator('[data-stat="2"]').textContent(),/2 次作答/)
    page.once('dialog',dialog=>dialog.accept())
    await press('[data-action="reset"]')
    assert.match(await page.locator('[data-stat="2"]').textContent(),/0 次作答/)
    await page.reload()
    await press('[data-action="tab"][data-value="mastery"]')
    assert.match(await page.locator('[data-stat="2"]').textContent(),/0 次作答/)
    await press('[data-action="tab"][data-value="exam"]')
    await press('[data-action="sequential"]')
    assert.equal(await page.locator('#exam-title').textContent(),'試題一')
    await press('[data-action="next"]')
    assert.equal(await page.locator('#exam-title').textContent(),'試題二')
    await press('#exam [data-action="weak"]')
    assert.equal(await page.locator('#exam-title').textContent(),'盲抽練習')
    assert.deepEqual(errors,[])
    assert.deepEqual(requests,[])
    process.stdout.write(engine.name()+' '+browser.version()+' passed offline interaction, layout, SVG, persistence and reset\n')
  } finally {
    await browser.close()
  }
}
