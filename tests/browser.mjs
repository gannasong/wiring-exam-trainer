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
    const act=(name,value='')=>press('#exam [data-action="'+name+'"][data-value="'+value+'"]')
    const terminal=id=>act('terminal',id)
    const bus=index=>act('row',index)
    const settings=async (primary,groove)=>{
      await act('primary',primary)
      if (primary==='vv') await act('b-tie','shared')
      await act('short-all')
      await act('tank','right')
      await act('system','right')
      await act('la','left')
      await act('groove',groove)
    }
    await page.goto(url)
    assert.equal(await page.locator('#exam-title').textContent(),'盲抽練習')
    assert.equal(await page.locator('#attempt svg [data-wire]').count(),0)
    await page.evaluate(()=>localStorage.setItem('station3-mastery-v1',JSON.stringify([
      {attempts:3,passes:2,streak:1,time:90,errors:{lv:1}},
    ])))
    await page.reload()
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
          assert.equal(await page.locator('#lesson svg [data-sleeve="lv"]').count(),i%2 ? 3 : 4)
          assert.equal(await page.locator('#lesson svg [data-sleeve="system"]').count(),1)
          assert.equal(await page.locator('#lesson svg [data-cos-jumper]').count(),[4,5].includes(i)?2:3)
          assert.equal(await page.locator('#lesson svg [data-bushing]').count(),[4,5].includes(i)?2:[3,6].includes(i)?6:4)
          assert.equal(await page.locator('#lesson svg [data-wire^="lv"]').count(),i%2 ? 3 : 4)
        }
      }
    }
    await press('[data-action="tab"][data-value="exam"]')
    assert.match(await page.locator('[data-stat="1"]').textContent(),/3 次作答.*2 次通過.*未有時間紀錄/)
    await page.selectOption('#pick','2')
    assert.equal(await page.locator('[data-action="submit"]').textContent(),'交卷批改')
    assert.equal(await page.locator('[data-action="groove"][data-value="side"]').textContent(),'邊溝紮線')
    await act('submit')
    assert.match(await page.locator('#result h2').textContent(),/未通過/)
    assert.match(await page.locator('#result').textContent(),/190V 高腳/)
    assert.ok(await page.locator('[data-action="submit"]').isDisabled())
    await act('compare')
    assert.equal(await page.locator('#answer svg [data-wire="system"]').count(),1)
    assert.equal(await page.locator('#graded-layout [data-wire="system"].missing').count(),1)
    const verifyTargets=async expected=>{
      const hitTargets=await page.locator('#practice [data-node]').evaluateAll(nodes=>nodes.map(node=>{
        const {x,y,width,height}=node.getBoundingClientRect()
        return {x,y,width,height}
      }))
      assert.equal(hitTargets.length,expected)
      for (const [i,a] of hitTargets.entries()) {
        assert.ok(Math.floor(a.width)>=44&&Math.floor(a.height)>=44,JSON.stringify(a))
        for (const b of hitTargets.slice(i+1)) {
          assert.ok(a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y)
        }
      }
    }
    await verifyTargets(12)
    await settings('vv','side')
    await terminal('21')
    assert.equal(await page.locator('#practice [data-node="21"]').getAttribute('aria-pressed'),'true')
    await terminal('14')
    const wire=page.locator('#practice [data-wire="14-21"]')
    assert.equal(await wire.count(),1)
    await wire.scrollIntoViewIfNeeded()
    const hitSize=await wire.evaluate(path=>{
      const target=path.nextElementSibling
      const length=path.getTotalLength()
      const screen=part=>{
        const point=path.getPointAtLength(length*part)
        return new DOMPoint(point.x,point.y).matrixTransform(path.getScreenCTM())
      }
      const a=screen(.4), b=screen(.6), center=screen(.5)
      const span=Math.hypot(b.x-a.x,b.y-a.y)
      const hits=offset=>document.elementsFromPoint(center.x-(b.y-a.y)*offset/span,
        center.y+(b.x-a.x)*offset/span).includes(target)
      return [hits(21),hits(-21),hits(23),hits(-23),getComputedStyle(target).vectorEffect]
    })
    assert.deepEqual(hitSize,[true,true,false,false,'non-scaling-stroke'])
    await terminal('14')
    await terminal('23')
    const other=page.locator('#practice [data-wire="14-23"]')
    await wire.scrollIntoViewIfNeeded()
    const overlap=await wire.evaluate(path=>{
      const target=path.nextElementSibling
      const length=path.getTotalLength()
      for (let part=.24;part<.76;part+=.02) {
        const p=path.getPointAtLength(length*part)
        const {x,y}=new DOMPoint(p.x,p.y).matrixTransform(path.getScreenCTM())
        const hits=document.elementsFromPoint(x,y)
        if (hits[0]?.dataset.value==='14-23'&&hits.includes(target)) return [x,y]
      }
      return null
    })
    assert.ok(overlap,'The other wire overlays the centerline of the intended wire')
    if (options.hasTouch) await page.touchscreen.tap(...overlap)
    else await page.mouse.click(...overlap)
    assert.equal(await wire.count(),0)
    assert.equal(await other.count(),1)
    await page.locator('#practice .hit-wire[data-value="14-23"]').focus()
    await page.keyboard.press('Enter')
    assert.equal(await other.count(),0)
    await terminal('21')
    await terminal('14')
    const removeByPointer=async line=>{
      await line.scrollIntoViewIfNeeded()
      const point=await line.evaluate(path=>{
        for (const part of [.5,.35,.65]) {
          const at=path.getPointAtLength(path.getTotalLength()*part)
          const p=new DOMPoint(at.x,at.y).matrixTransform(path.getScreenCTM())
          if (document.elementFromPoint(p.x,p.y)?.getAttribute('data-action')==='remove-wire') return [p.x,p.y]
        }
        return null
      })
      assert.ok(point,'A rendered wire has a directly hittable section')
      if (options.hasTouch) await page.touchscreen.tap(...point)
      else await page.mouse.click(...point)
    }
    await removeByPointer(wire)
    assert.equal(await wire.count(),0)
    await terminal('21')
    await terminal('14')
    await terminal('13')
    await bus(0)
    const lvWire=page.locator('#practice [data-wire="lv0"]')
    assert.equal(await lvWire.count(),1)
    await removeByPointer(lvWire)
    assert.equal(await lvWire.count(),0)
    await bus(0)
    await terminal('13')
    for (const [offset,id] of ['14','11','24'].entries()) {
      await bus(offset+1)
      await terminal(id)
    }
    const x3=page.locator('#practice [data-node="13"]')
    await x3.focus()
    await page.keyboard.press('Enter')
    assert.equal(await x3.getAttribute('aria-pressed'),'true')
    await page.keyboard.press('Space')
    assert.equal(await x3.getAttribute('aria-pressed'),'false')
    await act('submit')
    assert.match(await page.locator('#result').textContent(),/全數通過/)
    assert.equal(await page.locator('#graded-layout [data-wire="lv0"].correct').count(),1)
    await press('[data-action="tab"][data-value="mastery"]')
    const last=page.locator('[data-stat="2"] time')
    const timestamp=await last.getAttribute('datetime')
    assert.ok(Math.abs(Date.now()-Date.parse(timestamp))<60000)
    assert.equal(await last.textContent(),await page.evaluate(value=>new Date(value).toLocaleString(),timestamp))
    await press('[data-action="tab"][data-value="exam"]')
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
    assert.equal(await last.getAttribute('datetime'),timestamp)
    page.once('dialog',dialog=>dialog.dismiss())
    await press('[data-action="reset"]')
    assert.match(await page.locator('[data-stat="2"]').textContent(),/2 次作答/)
    page.once('dialog',dialog=>dialog.accept())
    await press('[data-action="reset"]')
    assert.match(await page.locator('[data-stat="2"]').textContent(),/0 次作答/)
    await page.reload()
    await press('[data-action="tab"][data-value="mastery"]')
    assert.match(await page.locator('[data-stat="2"]').textContent(),/0 次作答/)
    assert.equal(await last.count(),0)
    await press('[data-action="tab"][data-value="exam"]')
    await press('[data-action="sequential"]')
    assert.equal(await page.locator('#exam-title').textContent(),'試題一')
    await press('[data-action="next"]')
    assert.equal(await page.locator('#exam-title').textContent(),'試題二')
    await press('#exam [data-action="weak"]')
    assert.equal(await page.locator('#exam-title').textContent(),'盲抽練習')
    const fixtures=[
      ['V–V · 3φ3W','vv',['14-21'],['14','11','24'],'top'],
      ['V–V · 3φ4W','vv',['14-21'],['12','14','11','24'],'side'],
      ['Δ–Δ · 3φ3W','delta',['14-21','24-31','11-34'],['14','11','31'],'top'],
      ['Λ（開 Y）–V · 3φ4W','open',['14-21'],['12','14','11','24'],'side'],
      ['Λ（開 Y）–V · 3φ3W','open',['14-21'],['14','11','24'],'top'],
      ['Δ–Y · 3φ4W','delta',['14-24','24-34'],['14','31','21','11'],'side'],
    ]
    const activeFixture=async()=>{
      const prompt=await page.locator('#attempt .secondary-text').textContent()
      return fixtures.findIndex(([type])=>prompt.startsWith(type))
    }
    const answerCard=async (index,fail)=>{
      const [,primary,links,rows,groove]=fixtures[index]
      await settings(primary,fail?(groove==='top'?'side':'top'):groove)
      for (const link of links) {
        for (const node of link.split('-')) await terminal(node)
      }
      for (const [i,node] of rows.entries()) {
        await terminal(node)
        await bus(i)
      }
      await act('submit')
      assert.match(await page.locator('#result h2').textContent(),fail?/未通過/:/全數通過/)
      assert.doesNotMatch(await page.locator('#result h2').textContent(),/試題[一二三四五六]/)
      assert.ok(await page.locator('[data-action="submit"]').isDisabled())
    }
    await act('blitz')
    const firstTime=await page.locator('#blitz-clock').textContent()
    await page.waitForFunction(initial=>document.querySelector('#blitz-clock').textContent!==initial,firstTime)
    const order=[]
    let miss
    for (let i=0;i<6;i++) {
      const index=await activeFixture()
      assert.ok(index>=0&&!order.includes(index))
      order.push(index)
      await verifyTargets([2,5].includes(index)?(index===2?15:16):index%2===0?11:12)
      assert.equal(await page.locator('#exam-title').textContent(),'計時練習')
      assert.equal(await page.locator('#pick').count(),0)
      if (i===2) miss=index
      await answerCard(index,i===2)
      if (i<5) await act('blitz-next')
    }
    assert.match(await page.locator('#blitz-summary').textContent(),/5\/6/)
    const frozen=await page.locator('#blitz-clock').textContent()
    await new Promise(resolve=>setTimeout(resolve,1150))
    assert.equal(await page.locator('#blitz-clock').textContent(),frozen)
    const names=['一','二','三','四','五','六']
    assert.match(await page.locator('#blitz-summary li').filter({hasText:'未通過'}).textContent(),new RegExp('試題'+names[miss]))
    if (process.env.TRAINER_SHOTS) {
      await page.evaluate(()=>scrollTo(0,0))
      await page.screenshot({path:resolve(process.env.TRAINER_SHOTS,engine.name()+'-blitz.png'),fullPage:true})
    }
    await act('retry')
    assert.equal(await activeFixture(),miss)
    await answerCard(miss,false)
    assert.match(await page.locator('#blitz-summary').textContent(),/1\/1/)
    assert.equal(await page.locator('[data-action="retry"]').count(),0)
    await press('[data-action="tab"][data-value="mastery"]')
    for (const i of order) {
      const record=page.locator('[data-stat="'+(i+1)+'"]')
      assert.match(await record.textContent(),i===miss?/2 次作答 · 1 次通過/:/1 次作答 · 1 次通過/)
      assert.equal(await record.locator('time').count(),1)
    }
    assert.deepEqual(errors,[])
    assert.deepEqual(requests,[])
    process.stdout.write(engine.name()+' '+browser.version()+' passed SVG pointer and keyboard wiring, persistence, six-card blitz and one-miss retry\n')
  } finally {
    await browser.close()
  }
}
