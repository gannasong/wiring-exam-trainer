import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { join, resolve } from 'node:path'
import { prompts } from './prompts.mjs'
const { chromium, webkit, devices } = await import(process.env.TRAINER_PLAYWRIGHT)
const target=process.env.TRAINER_TARGET ?? 'index.html'
const url=/^https:\/\//.test(target)?new URL(target).href:pathToFileURL(resolve(target)).href
const isLiveTarget=url.startsWith('https:')
const navigation=request=>request.isNavigationRequest()&&request.resourceType()==='document'&&
  !request.frame().parentFrame()&&request.method()==='GET'&&request.url()===url
const layoutFailures=[]

const secondary = [
  [['14-21','21-R0','11-R1','24-R2'],2,'top'],
  [['14-21','13-R0','11-R1','21-R2','24-R3'],2,'side'],
  [['14-21','24-31','11-34','21-R0','11-R1','31-R2'],3,'top'],
  [['14-21','13-R0','11-R1','21-R2','24-R3'],2,'side'],
  [['14-21','21-R0','11-R1','24-R2'],2,'top'],
  [['14-24','24-34','14-R0','11-R1','21-R2','31-R3'],3,'side'],
]
for (const [engine, options, name] of [
  [chromium,{viewport:{width:1280,height:900}},'chromium'],
  [webkit,{...devices['iPhone 13'],viewport:{width:390,height:844}},'iphone-webkit'],
]) {
  const browser=await engine.launch()
  try {
    const context=await browser.newContext(options)
    await context.route(/^https?:/,route=>isLiveTarget&&navigation(route.request())?route.continue():route.abort())
    const page=await context.newPage()
    const errors=[], requests=[]
    page.on('pageerror',error=>errors.push(String(error)))
    page.on('console',m=>{if(m.type()==='error') errors.push(m.text())})
    page.on('request',r=>{if(/^https?:/.test(r.url())&&!(isLiveTarget&&navigation(r))) requests.push(r.url())})
    const press=async locator=>options.hasTouch?locator.tap():locator.click()
    const control=(action,value='',parent='#exam')=>page.locator(parent+' [data-action="'+action+'"][data-value="'+value+'"]')
    const act=(action,value='',parent='#exam')=>press(control(action,value,parent))
    const tab=value=>act('tab',value,'nav')
    const pin=id=>page.locator('#attempt [data-node="'+id+'"] [role="button"]')
    const fixed=key=>page.locator('#attempt [data-fixed="'+key+'"]')
    const checkFixed=async i=>{
      const count=secondary[i][1]
      assert.equal(await page.locator('#attempt [data-fixed].jumper').count(),count)
      for (const key of ['12-13','22-23','32-33'].slice(0,count)) {
        assert.equal(await fixed(key).count(),1)
        assert.equal(await control('remove-wire',key).count(),0)
      }
    }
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
    const checkCanonicalDrops=async i=>{
      const actual=await page.locator('#lesson .pole').evaluate(svg=>
        [...svg.querySelectorAll('path.yellow')].map(path=>{
          const key=path.dataset.wire
          const length=path.getTotalLength()
          const start=path.getPointAtLength(0), end=path.getPointAtLength(length)
          const unrelated=[...svg.querySelectorAll('[data-node] circle')].filter(dot=>
            !key.split('-').includes(dot.parentNode.dataset.node))
          const hit=unrelated.some(dot=>{
            const y=dot.cy.baseVal.value
            return y>=start.y&&y<=end.y&&Math.abs(start.x-dot.cx.baseVal.value)<=dot.r.baseVal.value+1
          })
          return {key,x:start.x,end:end.x,hit}
        }))
      assert.deepEqual(actual.map(({key})=>key),secondary[i][0].filter(key=>/-R[0-3]$/.test(key)))
      assert.equal(new Set(actual.map(({x})=>x)).size,actual.length)
      for (const {x,end,hit} of actual) {
        assert.equal(x,end)
        assert.equal(hit,false)
      }
    }
    const checkGroundDots=async ()=>{
      assert.deepEqual(await page.locator('#lesson .pole').evaluate(svg=>
        [...svg.querySelectorAll('path.earth')].flatMap(path=>{
          const key=path.dataset.wire
          const length=path.getTotalLength(), steps=Math.ceil(length)
          const points=Array.from({length:steps+1},(_,i)=>path.getPointAtLength(i*length/steps))
          const dots=[...svg.querySelectorAll('[data-node] circle')].filter(dot=>
            !key.split('-').includes(dot.parentNode.dataset.node))
          return dots.filter(dot=>points.some(p=>Math.hypot(p.x-dot.cx.baseVal.value,p.y-dot.cy.baseVal.value)<dot.r.baseVal.value+1))
            .map(dot=>[key,dot.parentNode.dataset.node])
        })),[])
    }
    const checkCutLabelsAndBadges=async i=>{
      const failures=await page.locator('#lesson .pole').evaluate(svg=>{
        const canvas=document.createElement('canvas').getContext('2d')
        const ink=node=>{
          const style=getComputedStyle(node)
          canvas.font=style.fontSize+' '+style.fontFamily
          canvas.textAlign='center'
          const m=canvas.measureText(node.textContent)
          const x=Number(node.getAttribute('x')), y=Number(node.getAttribute('y'))
          return [x-m.actualBoundingBoxLeft,y-m.actualBoundingBoxAscent,x+m.actualBoundingBoxRight,y+m.actualBoundingBoxDescent]
        }
        const overlaps=([l,t,r,b],[L,T,R,B])=>l<R&&r>L&&t<B&&b>T
        const paths=[...svg.querySelectorAll('path[data-wire].orange')]
        const labels=[...svg.querySelectorAll('[data-length-for]')].filter(node=>
          paths.some(path=>path.dataset.wire===node.dataset.lengthFor))
        const failures=labels.flatMap(node=>{
          const {x,y,width,height}=node.getBBox()
          const distance=path=>{
            const length=path.getTotalLength(), steps=Math.ceil(length)
            return Math.min(...Array.from({length:steps+1},(_,j)=>{
              const point=path.getPointAtLength(j*length/steps)
              return Math.hypot(point.x-x-width/2,point.y-y-height/2)
            }))
          }
          const edge=node.dataset.lengthFor
          const own=distance(paths.find(path=>path.dataset.wire===edge))
          const other=Math.min(...paths.filter(path=>path.dataset.wire!==edge).map(distance))
          return (own>25||own+5>other)?[{edge,own,other}]:[]
        })
        const badge=svg.querySelector('[data-node="13"] .degree')
        if (badge) {
          const neighbors=[...svg.querySelectorAll('.tank-name,[data-node="11"] .degree,[data-node="12"] .degree')]
          for (const neighbor of neighbors) {
            if (overlaps(ink(badge),ink(neighbor))) failures.push({badge:'T1 X3',neighbor:neighbor.textContent})
          }
        }
        return failures
      })
      assert.deepEqual(failures,[],'Q'+(i+1)+' primary cut labels and X3 badge')
    }
    const shots=process.env.TRAINER_SHOTS
    await page.goto(url)
    await layout()
    const picker=await page.locator('.drill-picker').evaluate(card=>{
      const select=card.querySelector('#pick')
      const group=card.querySelector('.buttons')
      const buttons=[...group.querySelectorAll('button')]
      const rect=node=>node.getBoundingClientRect()
      const gap=(a,b)=>Math.max(a.left-b.right,b.left-a.right,a.top-b.bottom,b.top-a.bottom)
      const style=getComputedStyle(card)
      const actions=[select,...buttons].map(rect)
      return {
        width:rect(select).width,
        ratio:rect(select).width/rect(card).width,
        label:select.labels[0]?.textContent.startsWith('指定題目'),
        padding:Math.min(...['Top','Right','Bottom','Left'].map(side=>parseFloat(style['padding'+side]))),
        gap:Math.min(...actions.flatMap((a,i)=>actions.slice(i+1).map(b=>gap(a,b)))),
        pickerGap:gap(rect(select),rect(group)),
        computedGap:Math.min(parseFloat(style.gap),parseFloat(getComputedStyle(group).gap)),
        smallest:Math.min(...actions.flatMap(({width,height})=>[width,height])),
        primary:buttons.filter(button=>getComputedStyle(button).backgroundColor!==getComputedStyle(card).backgroundColor)
          .map(button=>button.dataset.action),
      }
    })
    assert.ok(picker.label)
    if (!options.hasTouch) assert.ok(picker.width<=360&&picker.ratio<.4)
    assert.ok(picker.padding>=16)
    assert.ok(picker.gap>=12&&picker.pickerGap>=12&&picker.computedGap>=12)
    assert.ok(picker.smallest>=44)
    assert.deepEqual(picker.primary,['random'])
    console.log(name+' picker '+JSON.stringify(picker))
    assert.equal(await page.locator('#exam-title').textContent(),'盲抽練習')
    const initialPrompt=await body('#attempt')
    assert.ok(prompts.some(p=>JSON.stringify(p)===JSON.stringify(initialPrompt)))
    await page.evaluate(()=>localStorage.setItem('station3-mastery-v1',JSON.stringify([
      {attempts:3,passes:2,streak:1,time:90,errors:{lv:1}},
    ])))
    await page.reload()
    await context.setOffline(true)
    await tab('exam')
    await page.locator('#pick').selectOption('1')
    await nodeWire('HB-CBU')
    const svg=page.locator('svg.practice')
    await svg.evaluate(node=>scrollTo(0,scrollY+node.getBoundingClientRect().top-100))
    const geometry=()=>svg.evaluate(node=>{
      const rect=element=>{
        const {x,y,width,height}=element.getBoundingClientRect()
        return [x,y,width,height]
      }
      const scroller=node.parentElement
      const status=scroller.previousElementSibling
      const undoBar=document.querySelector('#undo-bar')
      return {
        scrollY, top:node.getBoundingClientRect().top, height:node.getBoundingClientRect().height,
        status:rect(status), toolbar:[undoBar,status.previousElementSibling,
          ...undoBar.querySelectorAll('button'),...status.previousElementSibling.querySelectorAll('button')].map(rect),
      }
    })
    const tapPoint=point=>options.hasTouch?page.touchscreen.tap(point.x,point.y):page.mouse.click(point.x,point.y)
    const tapCenter=async locator=>{
      const point=await locator.evaluate(node=>{
        const {x,y,width,height}=node.getBoundingClientRect()
        const point={x:x+width/2,y:y+height/2}
        return document.elementFromPoint(point.x,point.y)===node?point:null
      })
      assert.ok(point,'target center is directly hittable')
      await tapPoint(point)
    }
    const emptyCanvas=()=>page.locator('#practice-scroll').evaluate(scroller=>{
      const {left,right,top,bottom}=scroller.getBoundingClientRect()
      for (let y=Math.max(top+10,60);y<Math.min(bottom,innerHeight)-5;y+=15)
        for (let x=left+10;x<Math.min(right,innerWidth)-5;x+=15)
          if (document.elementFromPoint(x,y)?.matches('svg.practice')) return {x,y}
      return null
    })
    const wirePoint=locator=>locator.evaluate(path=>{
      const p=path.getPointAtLength(path.getTotalLength()*.44)
      return new DOMPoint(p.x,p.y).matrixTransform(path.getScreenCTM()).toJSON()
    })
    const pair=edge('CBU-LBU'), seed=edge('CBU-HB')
    const peer=page.locator('#attempt [data-node="CBU"] .connected-peer')
    const chip=control('confirm-wire','CBU-HB')
    const baseline=await geometry()
    let previous=baseline
    const checkLayout=async (step,{selected=false,connected=false,wired=false,highlight=false}={})=>{
      assert.equal(await pin('LBU').getAttribute('aria-pressed'),String(selected),step)
      assert.equal(await peer.count(),Number(connected),step)
      if (connected) assert.match(await pin('CBU').getAttribute('aria-label'),/可拆線/)
      assert.equal(await pair.count(),Number(wired),step)
      assert.equal(await seed.count(),1,step)
      assert.equal(await chip.isVisible(),highlight,step)
      assert.equal(await page.locator('svg.practice .selected-wire').count(),Number(highlight),step)
      const current=await geometry()
      console.log(name,step,JSON.stringify(current))
      for (const [label,expected] of [['initial',baseline],['previous',previous]]) {
        try { assert.deepEqual(current,expected,name+' '+step+' vs '+label) }
        catch (error) { layoutFailures.push(error) }
      }
      previous=current
    }
    await checkLayout('idle')
    await tapCenter(pin('LBU'))
    await checkLayout('node without peers',{selected:true})
    await tapCenter(pin('CBU'))
    await checkLayout('add',{wired:true})
    await tapCenter(pin('LBU'))
    await checkLayout('node with peer',{selected:true,connected:true,wired:true})
    await tapCenter(pin('CBU'))
    await checkLayout('delete')
    await tapPoint(await wirePoint(seed))
    await checkLayout('highlight',{highlight:true})
    const blank=await emptyCanvas()
    assert.ok(blank)
    await tapPoint(blank)
    await checkLayout('cancel')
    await tapCenter(control('undo'))
    await checkLayout('undo',{wired:true})
    await tab('mastery')
    assert.match(await page.locator('[data-stat="1"]').innerText(),/3 次作答 · 2 次通過/)
    for (const i of [0,1,2,3,4,5]) {
      await tab('lesson')
      await act('lesson',i+1,'#lesson')
      await assertPrompt('#lesson',i)
      const learnBase=await page.locator('#lesson .pole-base').innerHTML()
      const all=await page.locator('#lesson [data-wire]').count()
      await checkCanonicalDrops(i)
      await checkGroundDots()
      if ([0,1,3,4].includes(i)) await checkCutLabelsAndBadges(i)
      const lengths=page.locator('#lesson [data-length-for]')
      assert.equal(await lengths.count(),[9,9,5,5,5,5][i])
      await act('lengths','','#lesson')
      assert.equal(await lengths.count(),0)
      await act('lengths','','#lesson')
      for (const layer of [1,2,3,4]) {
        await act('layer',layer,'#lesson')
        assert.ok(await page.locator('#lesson [data-wire]').count()<all)
        assert.equal(await page.locator('#lesson .pole-base').innerHTML(),learnBase)
        assert.equal(await lengths.count(),layer===1?[7,7,3,4,4,3][i]:layer===4?[2,2,2,1,1,2][i]:0)
      }
      await act('layer',0,'#lesson')
      await checkRodClearance('#lesson .pole','Q'+(i+1))
      if (shots) await page.locator('#lesson .pole').screenshot({path:join(shots,name+'-q'+(i+1)+'-learn.png')})
      await tab('exam')
      await page.locator('#pick').selectOption(String(i+1))
      assert.equal(await page.locator('#attempt .pole-base').innerHTML(),learnBase)
      await assertPrompt('#attempt',i)
      assert.equal(await control('lengths').count(),0)
      assert.equal(await page.locator('#attempt [data-length-for]').count(),0)
      assert.equal(await page.locator('#exam-title').textContent(),'試題'+'一二三四五六'[i])
      await layout()
      await checkFixed(i)
      assert.equal(await page.locator('#attempt path.rose').count(),0)
      const alternative=['14','12','14','12','14','34'][i]
      await nodeWire(alternative+'-R0')
      assert.equal(await edge(alternative+'-R0').count(),1)
      await checkRodClearance('#attempt .pole','Q'+(i+1)+' alternate R0')
    }
    await page.locator('#pick').selectOption('1')
    await page.evaluate(()=>scrollTo(0,0))
    const undo=control('undo')
    const initial=await undo.boundingBox()
    assert.ok(initial.y>=0&&initial.y+initial.height<=options.viewport.height&&initial.height>=44)
    if (shots&&options.hasTouch) await page.locator('#attempt .pole').screenshot({path:join(shots,'iphone-practice.png')})
    if (options.hasTouch) {
      await act('zoom','high')
      assert.deepEqual(await visiblePins(['HA','LAU','CAU']),[true,true,true])
      await act('zoom','low')
      assert.deepEqual(await visiblePins(['R0','left']),[true,true])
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
    assert.equal(await page.locator('[data-node="12"] .connected-peer').count(),0)
    await pin('12').focus()
    await page.keyboard.press('Space')
    await checkFixed(0)
    assert.ok(await control('undo').isDisabled())
    await nodeWire('HA-CAU')
    await page.keyboard.press('Meta+z')
    assert.equal(await edge('CAU-HA').count(),0)
    await nodeWire('HA-CAU')
    await nodeWire('CAU-LAU')
    await nodeWire('14-21')
    await nodeWire('14-R0')
    await nodeWire('G1-left')
    await nodeWire('R0-left')
    for (const id of ['CAU','14','left']) {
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
    assert.equal(await page.locator('[data-node="21"] .connected-peer').count(),1)
    assert.match(await pin('21').getAttribute('aria-label'),/可拆線/)
    await press(pin('21'))
    assert.equal(await edge('14-21').count(),0)
    assert.equal(await edge('14-R0').count(),1)
    await page.keyboard.press('Meta+z')
    assert.equal(await edge('14-21').count(),1)
    await nodeWire('21-14')
    assert.equal(await edge('14-21').count(),0)
    await page.locator('#pick').focus()
    await page.keyboard.press('Control+z')
    assert.equal(await edge('14-21').count(),0)
    await pin('21').focus()
    await page.keyboard.press('Control+z')
    assert.equal(await edge('14-21').count(),1)
    await act('remove-wire','14-21','#exam .wire-list')
    assert.equal(await edge('14-21').count(),0)
    assert.equal(await edge('14-R0').count(),1)
    const live=edge('14-R0')
    await live.evaluate(path=>path.scrollIntoView({block:'center',inline:'center'}))
    const location=await wirePoint(live)
    assert.equal(await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.dataset.value,location),'14-R0')
    await tapPoint(location)
    assert.equal(await live.count(),1)
    const confirm=control('confirm-wire','14-R0')
    const floating=await confirm.boundingBox()
    assert.ok(floating?.width>=44&&floating.height>=44)
    const canvas=await page.locator('#practice-scroll').boundingBox()
    assert.ok(floating.x>=Math.max(0,canvas.x)&&floating.x+44<=Math.min(options.viewport.width,canvas.x+canvas.width))
    assert.ok(floating.y>=Math.max(0,canvas.y)&&floating.y+44<=Math.min(options.viewport.height,canvas.y+canvas.height))
    const sticky=await undo.boundingBox()
    assert.ok(sticky.y>=0&&sticky.y+sticky.height<=options.viewport.height)
    if (shots) await page.screenshot({path:join(shots,name+'-wire-confirm.png')})
    const empty=await emptyCanvas()
    assert.ok(empty)
    await tapPoint(empty)
    assert.equal(await confirm.count(),0)
    assert.equal(await live.count(),1)
    const wireTarget=control('select-wire','14-R0')
    await wireTarget.focus()
    await page.keyboard.press('Enter')
    assert.equal(await confirm.evaluate(button=>button===document.activeElement),true)
    await page.keyboard.press('Escape')
    assert.equal(await wireTarget.evaluate(path=>path===document.activeElement),true)
    await tapPoint(location)
    await press(confirm)
    assert.equal(await live.count(),0)
    assert.equal(await edge('R0-left').count(),1)
    await act('undo')
    assert.equal(await live.count(),1)
    await nodeWire('G1-R0')
    await act('prefill')
    await press(pin('HA'))
    assert.equal(await page.locator('[data-node="CAU"] .connected-peer').count(),0)
    await press(pin('CAU'))
    assert.equal(await control('select-wire','CAU-HA').count(),0)
    await act('prefill')
    assert.equal(await edge('CAU-HA').count(),1)
    assert.equal(await edge('G1-R0').count(),1)
    await act('submit')
    assert.ok(await control('submit').isDisabled())
    assert.match(await page.locator('#result').innerText(),/不允許：T1 外殼 ↔ N 被接地/)
    await act('compare')
    assert.ok(await page.locator('#answer .pole').isVisible())
    assert.equal(await page.locator('#answer [data-wire="G1-left"]').count(),1)
    assert.match(await page.locator('#answer figcaption').innerText(),/線對線 220V/)
    assert.equal(await page.locator('#answer [data-fixed="12-13"].jumper').count(),1)
    assert.equal(await page.locator('#answer [data-length-for]').count(),0)
    await act('lengths','','#answer')
    assert.equal(await page.locator('#answer [data-length-for="P12-P21"]').textContent(),'60')
    await page.locator('#pick').selectOption('3')
    await nodeWire('14-21')
    await nodeWire('24-31')
    await act('clear')
    assert.equal(await page.locator('#attempt [data-wire]').count(),0)
    await act('undo')
    assert.equal(await page.locator('#attempt [data-wire]').count(),2)
    assert.equal(await page.locator('#attempt [data-locked]').count(),6)
    await checkFixed(2)

    async function activeIndex() {
      const actual=await body('#attempt')
      const i=prompts.findIndex(p=>JSON.stringify(p)===JSON.stringify(actual))
      assert.ok(i>=0)
      return i
    }
    async function solve(i,classic=false,full=false) {
      const [links,tanks,groove]=secondary[i]
      const la=[3,4].includes(i)?['LAD-LCD']:['LAD-LBD','LBD-LCD']
      if (i%2===0||classic||full) {
        const phases=[3,4].includes(i)?['A','C']:['A','B','C']
        const feeds=tanks===3?[]:phases.length===2?['CAD-P11','CCD-P21']:classic?
          ['CAD-P11','CBD-P12','P12-P21','CCD-P22']:['CAD-P11','P12-P21','CCD-P21','CBD-P22']
        for (const key of [...phases.flatMap(p=>['H'+p+'-C'+p+'U','C'+p+'U-L'+p+'U']),...feeds]) {
          await nodeWire(key)
        }
      } else {
        await act('prefill')
      }
      await checkFixed(i)
      for (const key of [...links,'G1-G2',...(tanks===3?['G2-G3']:[]),'G1-left','R0-left',
        ...la,'LAD-right']) await nodeWire(key)
      await act('groove',groove)
    }
    await page.locator('#pick').selectOption('2')
    await solve(1,true)
    await nodeWire('13-R0')
    await nodeWire('12-R0')
    await nodeWire('G1-R0')
    await nodeWire('24-R1')
    await act('submit')
    await act('clear-wrong')
    assert.equal(await edge('G1-R0').count(),0)
    assert.equal(await edge('24-R1').count(),0)
    assert.equal(await edge('12-R0').count(),1)
    assert.equal(await edge('CBD-P12').count(),1)
    await act('undo')
    assert.equal(await edge('G1-R0').count(),1)
    assert.equal(await edge('24-R1').count(),1)
    await nodeWire('G1-R0')
    await nodeWire('24-R1')
    await nodeWire('12-R0')
    await nodeWire('13-R0')
    for (const key of ['13-R0','21-R2','G1-left','R0-left','LAD-right']) assert.equal(await edge(key).count(),1)
    await act('submit')
    assert.match(await page.locator('#result h2').textContent(),/全數通過/)
    assert.match(await page.locator('#result').innerText(),/電氣正確！學校範本是共用 C 相（COS2→T2右、COS3→T2左）/)
    for (const i of [0,1,2,3,4,5]) {
      await page.locator('#pick').selectOption(String(i+1))
      await solve(i,false,true)
      await act('submit')
      assert.match(await page.locator('#result h2').textContent(),/全數通過/)
      await act('compare')
      await act('lengths','','#answer')
      if (shots) {
        for (const [selector,role] of [['#attempt .pole','practice'],['#answer .pole','compare']]) {
          await page.locator(selector).screenshot({path:join(shots,name+'-q'+(i+1)+'-'+role+'.png')})
        }
      }
    }
    await tab('lesson')
    await act('lesson',2,'#lesson')
    const colors=()=>page.locator('#lesson .pole').evaluate(svg=>{
      const selectors=['.rose','.tap','.orange','.yellow','.red','.purple','.earth']
      const background=getComputedStyle(svg).getPropertyValue('--panel').trim()
      return [background,...selectors.map(selector=>getComputedStyle(svg.querySelector(selector)).stroke)]
    })
    const luminance=channels=>channels.reduce((sum,value,i)=>{
      const s=value/255
      return sum+[.2126,.7152,.0722][i]*(s<=.04045?s/12.92:((s+.055)/1.055)**2.4)
    },0)
    const checkContrast=async background=>{
      const [, ...wires]=await colors()
      const bg=luminance(background)
      for (const wire of wires) {
        const ink=luminance(wire.match(/\d+/g).map(Number))
        assert.ok((Math.max(bg,ink)+.05)/(Math.min(bg,ink)+.05)>=3,wire)
      }
    }
    assert.deepEqual(await colors(),['#fff','rgb(165, 27, 112)','rgb(41, 125, 168)','rgb(183, 76, 19)','rgb(134, 99, 0)','rgb(181, 43, 54)','rgb(104, 69, 152)','rgb(8, 119, 78)'])
    await checkContrast([255,255,255])
    await press(page.locator('#theme'))
    assert.deepEqual(await colors(),['#172731','rgb(255, 130, 203)','rgb(124, 207, 255)','rgb(255, 150, 93)','rgb(244, 213, 85)','rgb(255, 136, 145)','rgb(212, 179, 255)','rgb(117, 223, 169)'])
    await checkContrast([23,39,49])
    for (const i of [0,1,3,4]) {
      await act('lesson',i+1,'#lesson')
      await checkCutLabelsAndBadges(i)
      if (shots) await page.locator('#lesson .pole').screenshot({path:join(shots,name+'-q'+(i+1)+'-dark.png')})
    }
    await tab('exam')
    await act('blitz')
    const seen=new Set()
    for (let round=0;round<6;round++) {
      const i=await activeIndex()
      seen.add(i)
      await assertPrompt('#attempt',i)
      assert.equal(await page.locator('#exam-title').textContent(),'計時練習')
      assert.doesNotMatch(await page.locator('#attempt figcaption').innerText(),/110V|190V|220V|380V/)
      assert.equal(await control('lengths').count(),0)
      await checkFixed(i)
      assert.equal(await page.locator('#attempt path.rose').count(),0)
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
    assert.equal(await page.locator('html').getAttribute('data-theme'),'dark')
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
if (layoutFailures.length) throw new AggregateError(layoutFailures,'Practice layout moved')
