import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { join, resolve } from 'node:path'
import { prompts } from './prompts.mjs'
const { chromium, webkit, devices } = await import(process.env.TRAINER_PLAYWRIGHT)
const url = pathToFileURL(resolve('index.html')).href

const secondary = [
  [['14-21','14-R0','11-R1','24-R2'],2,'top'],
  [['14-21','12-R0','14-R1','11-R2','24-R3'],2,'side'],
  [['14-21','24-31','11-34','14-R0','11-R1','31-R2'],3,'top'],
  [['14-21','12-R0','14-R1','11-R2','24-R3'],2,'side'],
  [['14-21','14-R0','11-R1','24-R2'],2,'top'],
  [['14-24','24-34','14-R0','31-R1','21-R2','11-R3'],3,'side'],
]
for (const [engine, options, name] of [
  [chromium,{viewport:{width:1280,height:900}},'chromium'],
  [webkit,{...devices['iPhone 13'],viewport:{width:390,height:844}},'iphone-webkit'],
]) {
  const browser=await engine.launch()
  try {
    const context=await browser.newContext(options)
    await context.route(/^https?:/,route=>route.abort())
    const page=await context.newPage()
    const errors=[], requests=[]
    page.on('pageerror',error=>errors.push(String(error)))
    page.on('console',m=>{if(m.type()==='error') errors.push(m.text())})
    page.on('request',r=>{if(/^https?:/.test(r.url())) requests.push(r.url())})
    const press=async locator=>options.hasTouch?locator.tap():locator.click()
    const control=(action,value='',parent='#exam')=>page.locator(parent+' [data-action="'+action+'"][data-value="'+value+'"]')
    const act=(action,value='',parent='#exam')=>press(control(action,value,parent))
    const tab=value=>act('tab',value,'nav')
    const pin=id=>page.locator('#attempt [data-node="'+id+'"] [role="button"]')
    const edge=key=>page.locator('#attempt [data-wire="'+key+'"]')
    const nodeWire=async key=>{
      const [a,b]=key.split('-')
      await press(pin(a))
      await press(pin(b))
    }
    const visiblePins=ids=>page.locator('#practice-scroll').evaluate((scroller,ids)=>{
      const area=scroller.getBoundingClientRect()
      return ids.map(id=>{
        const node=scroller.querySelector('[data-node="'+id+'"] [role="button"]')
        const {left,right,top,bottom,width,height}=node.getBoundingClientRect()
        return left>=area.left&&right<=area.left+scroller.clientWidth&&top>=area.top&&
          bottom<=area.top+scroller.clientHeight&&width>=44&&height>=44
      })
    },ids)
    const layout=async ()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    const body=parent=>page.locator(parent+' .prompt li').allTextContents()
    const assertPrompt=async (parent,i)=>{
      assert.deepEqual(await body(parent),prompts[i])
      assert.equal(await page.locator(parent+' .prompt p').textContent(),'（檢定時間：九十分鐘）')
    }
    const checkRodClearance=async (selector,label)=>{
      const violations=await page.locator(selector).evaluate(svg=>{
        const rods=['left','right'].map(id=>[id,svg.querySelector('[data-node="'+id+'"] circle')])
        return [...svg.querySelectorAll('path[data-wire],path[data-locked]')].flatMap(path=>{
          const wire=path.dataset.wire??path.dataset.locked
          const length=path.getTotalLength()
          const steps=Math.ceil(length/0.25)
          const halfStroke=parseFloat(getComputedStyle(path).strokeWidth)/2
          return rods.flatMap(([id,dot])=>{
            if (wire.split('-').includes(id)) return []
            let gap=Infinity
            for (let i=0;i<=steps;i++) {
              const point=path.getPointAtLength(i*length/steps)
              gap=Math.min(gap,Math.hypot(point.x-dot.cx.baseVal.value,point.y-dot.cy.baseVal.value))
            }
            gap-=dot.r.baseVal.value+halfStroke
            return gap<8?[{wire,id,gap}]:[]
          })
        })
      })
      assert.deepEqual(violations,[], label+' rod clearance')
    }
    const shots=process.env.TRAINER_SHOTS
    await page.goto(url)
    assert.equal(await page.locator('#exam-title').textContent(),'盲抽練習')
    const initialPrompt=await body('#attempt')
    assert.ok(prompts.some(p=>JSON.stringify(p)===JSON.stringify(initialPrompt)))
    await page.evaluate(()=>localStorage.setItem('station3-mastery-v1',JSON.stringify([
      {attempts:3,passes:2,streak:1,time:90,errors:{lv:1}},
    ])))
    await page.reload()
    await context.setOffline(true)
    await tab('mastery')
    assert.match(await page.locator('[data-stat="1"]').innerText(),/3 次作答 · 2 次通過/)
    for (const i of [0,1,2,3,4,5]) {
      await tab('lesson')
      await act('lesson',i+1,'#lesson')
      await assertPrompt('#lesson',i)
      const learnBase=await page.locator('#lesson .pole-base').innerHTML()
      const all=await page.locator('#lesson [data-wire]').count()
      for (const layer of [1,2,3,4]) {
        await act('layer',layer,'#lesson')
        assert.ok(await page.locator('#lesson [data-wire]').count()<all)
        assert.equal(await page.locator('#lesson .pole-base').innerHTML(),learnBase)
      }
      await act('layer',0,'#lesson')
      await checkRodClearance('#lesson .pole','Q'+(i+1))
      if (shots) await page.locator('#lesson .pole').screenshot({path:join(shots,name+'-q'+(i+1)+'-learn.png')})
      await tab('exam')
      await page.locator('#pick').selectOption(String(i+1))
      assert.equal(await page.locator('#attempt .pole-base').innerHTML(),learnBase)
      await assertPrompt('#attempt',i)
      assert.equal(await page.locator('#exam-title').textContent(),'試題'+'一二三四五六'[i])
      await layout()
      const alternative=['21','13','21','13','21','34'][i]
      await nodeWire(alternative+'-R0')
      assert.equal(await edge(alternative+'-R0').count(),1)
      await checkRodClearance('#attempt .pole','Q'+(i+1)+' alternate R0')
    }
    await page.locator('#pick').selectOption('1')
    if (shots&&options.hasTouch) await page.locator('#attempt .pole').screenshot({path:join(shots,'iphone-practice.png')})
    if (options.hasTouch) {
      await act('zoom','high')
      assert.deepEqual(await visiblePins(['HA','LAU','CAU']),[true,true,true])
      await act('zoom','low')
      assert.deepEqual(await visiblePins(['R0','right']),[true,true])
      await act('zoom','coils')
      assert.deepEqual(await visiblePins(['11','13','12','14']),[true,true,true,true])
      await layout()
      if (shots) {
        await page.locator('#practice-scroll').evaluate(node=>node.scrollIntoView({block:'center'}))
        await page.screenshot({path:join(shots,'iphone-practice-zoom.png')})
      }
    }
    await pin('13').focus()
    await page.keyboard.press('Enter')
    await pin('12').focus()
    await page.keyboard.press('Space')
    assert.equal(await edge('12-13').count(),1)
    await act('undo')
    assert.equal(await edge('12-13').count(),0)
    await nodeWire('HA-CAU')
    await nodeWire('CAU-LAU')
    await nodeWire('14-21')
    await nodeWire('14-R0')
    await nodeWire('G1-right')
    await nodeWire('R0-right')
    for (const id of ['CAU','14','right']) {
      assert.equal(await page.locator('#attempt [data-node="'+id+'"] [data-degree]').textContent(),'2')
    }
    await press(pin('14'))
    assert.equal(await pin('14').getAttribute('aria-pressed'),'true')
    if (options.hasTouch) {
      await act('zoom','full')
      assert.equal(await pin('14').getAttribute('aria-pressed'),'true')
      await act('zoom','low')
      assert.equal(await pin('14').getAttribute('aria-pressed'),'true')
      await act('zoom','coils')
      assert.deepEqual(await visiblePins(['14']),[true])
    }
    await press(pin('14'))
    await nodeWire('21-14')
    assert.equal(await edge('14-21').count(),1)
    await act('remove-wire','14-21','#exam .wire-list')
    assert.equal(await edge('14-21').count(),0)
    assert.equal(await edge('14-R0').count(),1)
    const live=edge('14-R0')
    await live.scrollIntoViewIfNeeded()
    const location=await live.evaluate(path=>{
      const p=path.getPointAtLength(path.getTotalLength()*.44)
      return new DOMPoint(p.x,p.y).matrixTransform(path.getScreenCTM()).toJSON()
    })
    if (options.hasTouch) await page.touchscreen.tap(location.x,location.y)
    else await page.mouse.click(location.x,location.y)
    assert.equal(await live.count(),0)
    assert.equal(await edge('R0-right').count(),1)
    await act('undo')
    assert.equal(await edge('R0-right').count(),0)
    await nodeWire('G1-R0')
    await act('prefill')
    await act('prefill')
    assert.equal(await edge('CAU-HA').count(),1)
    assert.equal(await edge('G1-R0').count(),1)
    await act('submit')
    assert.ok(await control('submit').isDisabled())
    assert.match(await page.locator('#result').innerText(),/不允許：T1 外殼 ↔ N 被接地/)
    await act('compare')
    assert.ok(await page.locator('#answer .pole').isVisible())
    assert.equal(await page.locator('#answer [data-wire="G2-right"]').count(),1)
    assert.match(await page.locator('#answer figcaption').innerText(),/線對線 220V/)
    assert.equal(await page.locator('#answer [data-wire="12-13"].jumper').count(),1)
    await page.locator('#pick').selectOption('3')
    await nodeWire('14-21')
    await act('clear')
    assert.equal(await page.locator('#attempt [data-wire]').count(),0)
    assert.equal(await page.locator('#attempt [data-locked]').count(),6)

    async function activeIndex() {
      const actual=await body('#attempt')
      const i=prompts.findIndex(p=>JSON.stringify(p)===JSON.stringify(actual))
      assert.ok(i>=0)
      return i
    }
    async function solve(i) {
      const [links,tanks,groove]=secondary[i]
      const la=[3,4].includes(i)?['LAD-LCD']:['LAD-LBD','LBD-LCD']
      if (i%2===0) {
        const phases=[3,4].includes(i)?['A','C']:['A','B','C']
        const feeds=i===2?[]:i===4?['CAD-P11','CCD-P21']:['CAD-P11','CBD-P12','CBD-P21','CCD-P22']
        for (const key of [...phases.flatMap(p=>['H'+p+'-C'+p+'U','C'+p+'U-L'+p+'U']),...feeds]) {
          await nodeWire(key)
        }
      } else {
        await act('prefill')
      }
      await act('short-all')
      for (const key of [...links,'G1-G2',...(tanks===3?['G2-G3']:[]),'G1-right','R0-right',
        ...la,'LAD-left']) await nodeWire(key)
      await act('groove',groove)
    }
    await act('blitz')
    const seen=new Set()
    for (let round=0;round<6;round++) {
      const i=await activeIndex()
      seen.add(i)
      await assertPrompt('#attempt',i)
      assert.equal(await page.locator('#exam-title').textContent(),'計時練習')
      assert.doesNotMatch(await page.locator('#attempt figcaption').innerText(),/110V|190V|220V|380V/)
      if (round!==0) await solve(i)
      await act('submit')
      assert.match(await page.locator('#result h2').textContent(),round===0?/未通過/:/全數通過/)
      if (round<5) await act('blitz-next')
    }
    assert.equal(seen.size,6)
    assert.match(await page.locator('#blitz-summary').innerText(),/連刷結果 · 5\/6[\s\S]*總用時 \d+:\d+/)
    await act('retry')
    await solve(await activeIndex())
    await act('submit')
    assert.match(await page.locator('#blitz-summary').innerText(),/連刷結果 · 1\/1/)
    await context.setOffline(false)
    await page.reload()
    await context.setOffline(true)
    await tab('mastery')
    assert.equal(await page.locator('#mastery [data-stat]').count(),6)
    assert.ok((await page.locator('#mastery [data-stat] progress').evaluateAll(items=>items.some(p=>p.value>0))))
    await act('weak','','#mastery')
    await assertPrompt('#attempt',await activeIndex())
    assert.equal(await page.locator('#exam-title').textContent(),'盲抽練習')
    assert.deepEqual(errors,[])
    assert.deepEqual(requests,[])
    console.log(name+' passed')
  } finally {
    await browser.close()
  }
}
