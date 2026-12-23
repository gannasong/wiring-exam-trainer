import { checkLengthLayout } from './length-layout.mjs'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { join, resolve } from 'node:path'
import { questionButton, pressDisclosed } from './browser-v3.mjs'
import { aliases, busRows, lengths as measured } from './lengths.mjs'
import { prompts } from './prompts.mjs'
const { chromium, webkit, devices } = await import(process.env.TRAINER_PLAYWRIGHT)
const target=process.env.TRAINER_TARGET ?? 'index.html'
const url=/^https:\/\//.test(target)?new URL(target).href:pathToFileURL(resolve(target)).href
const isLiveTarget=url.startsWith('https:')
const navigation=request=>request.isNavigationRequest()&&request.resourceType()==='document'&&
  !request.frame().parentFrame()&&request.method()==='GET'&&request.url()===url
const layoutFailures=[]
async function probeLengthLayout(svg, label) {
  try { await checkLengthLayout(svg,label,true) }
  catch (error) { layoutFailures.push(error); console.error(label, error.message) }
}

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
  [chromium,{viewport:{width:1440,height:900}},'chromium-1440'],
  [webkit,{...devices['iPhone 13'],viewport:{width:390,height:844}},'iphone-webkit'],
]) {
  const browser=await engine.launch()
  try {
    const context=await browser.newContext({...options,serviceWorkers:'block'})
    const requests=[]
    await context.routeWebSocket(/.*/,socket=>{requests.push('unexpected WebSocket'); return socket.close()})
    await context.route(/^https?:/,route=>isLiveTarget&&navigation(route.request())?route.continue():route.abort())
    const page=await context.newPage()
    page.setDefaultTimeout(3500)
    const errors=[]
    page.on('pageerror',error=>errors.push(String(error)))
    page.on('console',m=>{if(m.type()==='error') errors.push(m.text())})
    page.on('request',r=>{if(/^https?:/.test(r.url())&&!(isLiveTarget&&navigation(r))) requests.push(r.url())})
    const press=async locator=>options.hasTouch?locator.tap():locator.click()
    const control=(action,value='',parent='#exam')=>page.locator(parent+' [data-action="'+action+'"][data-value="'+value+'"]')
    const act=(action,value='',parent='#exam')=>pressDisclosed(control(action,value,parent),press)
    const tab=value=>press(page.locator(`button[data-action="tab"][data-value="${value}"]`))
    const result=page.locator('#result')
    const gradeStatus=()=>result.locator('summary').textContent()
    const gradeDetails=async ()=>{
      if (await result.getAttribute('open')===null) await press(result.locator('summary'))
      return result.innerText()
    }
    const compare=async ()=>{
      const action=control('compare')
      if (await action.count()) await pressDisclosed(action,press)
      else await tab('lesson')
    }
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
    const checkLengths = async (parent, expected) => {
      const rows = await page.locator(parent+' [data-length-for]').evaluateAll(nodes =>
        nodes.map(node => [node.dataset.lengthFor, Number(node.textContent.trim())]))
      assert.equal(rows.length, Object.keys(expected).length)
      assert.deepEqual(Object.fromEntries(rows), expected)
    }
    const busType = text => text.trim().replace(/（(?:最?上|最?下)方橫線）$/, '')
    const checkBusRows = async (parent, i) => {
      const expected = busRows[i]
      for (const [row, type] of expected.entries()) {
        const node = page.locator(parent+' [data-node="R'+row+'"]')
        const text = await node.locator('text:not([data-degree])').allTextContents()
        if (text.join('').trim()) assert.equal(busType(text.join('')),type, parent+' bus '+row)
        if (parent === '#attempt') {
          const label = await node.locator('[role="button"]').getAttribute('aria-label')
          assert.equal(busType(label.split('，')[0]),type)
        }
      }
      const furniture = await page.locator(parent+' [data-bus-rail]').evaluateAll(rails =>
        rails.sort((a,b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
          .map(rail => rail.parentElement.querySelector('text')?.textContent).filter(Boolean))
      assert.deepEqual(furniture.map(busType), expected)
    }
    const checkBusConnection = (text, type) => {
      const parts = text.split('↔').map(busType)
      assert.ok(parts.includes(type), text)
    }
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
          const unrelated=[...svg.querySelectorAll('[data-node] circle:not(.terminal-ring,.connected-peer)')].filter(dot=>
            !key.split('-').includes(dot.closest('[data-node]').dataset.node))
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
          const dots=[...svg.querySelectorAll('[data-node] circle:not(.terminal-ring,.connected-peer)')].filter(dot=>
            !key.split('-').includes(dot.closest('[data-node]').dataset.node))
          return dots.filter(dot=>points.some(p=>Math.hypot(p.x-dot.cx.baseVal.value,p.y-dot.cy.baseVal.value)<dot.r.baseVal.value+1))
            .map(dot=>[key,dot.closest('[data-node]').dataset.node])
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
    const initialPrompt=await body('#attempt')
    assert.ok(prompts.some(p=>JSON.stringify(p)===JSON.stringify(initialPrompt)))
    await page.evaluate(()=>localStorage.setItem('station3-mastery-v1',JSON.stringify([
      {attempts:3,passes:2,streak:1,time:90,errors:{lv:1}},
    ])))
    await page.reload()
    await context.setOffline(true)
    await tab('exam')
    await press(questionButton(page, '1'))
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
        status:rect(status), toolbar:[undoBar,...undoBar.querySelectorAll('button')].map(rect),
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
    await tapCenter(page.locator('#undo-bar button'))
    await checkLayout('undo',{wired:true})
    await tab('lesson')
    assert.match(await page.locator('[data-stat="1"]').innerText(),/3 次作答 · 2 次通過/)
    for (const i of [0,1,2,3,4,5]) {
      await tab('lesson')
      await press(questionButton(page, i+1))
      await assertPrompt('#lesson',i)
      assert.equal(await control('layer',0,'#lesson').getAttribute('aria-pressed'),'true')
      await checkBusRows('#lesson',i)
      const learnBase=await page.locator('#lesson .pole-base').innerHTML()
      const all=await page.locator('#lesson [data-wire]').count()
      await checkCanonicalDrops(i)
      await checkGroundDots()
      if ([0,1,3,4].includes(i)) await checkCutLabelsAndBadges(i)
      const lengths=page.locator('#lesson [data-length-for]')
      await checkLengths('#lesson', measured[i])
      const table = await page.locator('#lesson table tbody tr').evaluateAll(rows =>
        rows.map(row => [row.cells[0].textContent, Number(row.cells[1].textContent)]))
      assert.deepEqual(table.map(([,cm]) => cm).sort((a,b)=>a-b),
        Object.values(measured[i]).sort((a,b)=>a-b))
      for (const [row, key] of busRows[i].map((_, row) =>
        [row, Object.keys(measured[i]).find(edge => edge.endsWith('-R'+row))])) {
        const [description] = table.find(([line, cm]) => cm === measured[i][key] &&
          line.split('↔').map(busType).includes(busRows[i][row])) ?? []
        assert.ok(description, key)
      }
      await probeLengthLayout(page.locator('#lesson svg.pole'), name+' Reference Q'+(i+1))
      await act('lengths','','#lesson')
      assert.equal(await lengths.count(),0)
      await act('lengths','','#lesson')
      for (const layer of [1,2,3,4]) {
        await act('layer',layer,'#lesson')
        assert.ok(await page.locator('#lesson [data-wire]').count()<all)
        assert.equal(await page.locator('#lesson .pole-base').innerHTML(),learnBase)
        assert.equal(await lengths.count(),[[7,7,3,4,4,3],[1,1,3,1,1,2],[3,4,3,4,3,4],[3,3,4,2,2,4]][layer-1][i])
      }
      await act('layer',0,'#lesson')
      await checkRodClearance('#lesson .pole','Q'+(i+1))
      if (shots) await page.locator('#lesson .pole').screenshot({path:join(shots,name+'-q'+(i+1)+'-learn.png')})
      await tab('exam')
      await press(questionButton(page, String(i+1)))
      assert.equal(await page.locator('#attempt .pole-base').innerHTML(),learnBase)
      await assertPrompt('#attempt',i)
      await checkBusRows('#attempt',i)
      assert.equal(await page.locator('#attempt .practice-status').innerText(),'點兩個端點接線。')
      assert.equal(await page.locator('#attempt [data-action="zoom"], #attempt [data-action="layer"]').count(),0)
      assert.equal(await control('lengths').getAttribute('aria-pressed'),'true')
      assert.equal(await page.locator('#attempt [data-length-for]').count(),0)
      assert.equal(await questionButton(page,i+1).getAttribute('aria-pressed'),'true')
      await layout()
      await checkFixed(i)
      assert.equal(await page.locator('#attempt path.rose').count(),0)
      const alternative=['14','12','14','12','14','34'][i]
      await press(pin('R0'))
      assert.match(await page.locator('#attempt .practice-status').innerText(), /接地/)
      assert.doesNotMatch(await page.locator('#attempt .practice-status').innerText(), /\bN\b/)
      await press(pin(alternative))
      assert.equal(await edge(alternative+'-R0').count(),1)
      await checkLengths('#attempt', aliases[i])
      checkBusConnection(await control('remove-wire',alternative+'-R0','#exam .wire-list').evaluate(node =>
        node.closest('li').textContent.replace(/拆線|刪除|×/g,'')), '接地')
      await checkRodClearance('#attempt .pole','Q'+(i+1)+' alternate R0')
    }
    await press(questionButton(page, '1'))
    await page.evaluate(()=>scrollTo(0,0))
    const undo=page.locator('#undo-bar button')
    const initial=await undo.boundingBox()
    assert.ok(initial.y>=0&&initial.y+initial.height<=options.viewport.height&&initial.height>=44)
    if (shots&&options.hasTouch) await page.locator('#attempt .pole').screenshot({path:join(shots,'iphone-practice.png')})
    await pin('13').focus()
    await page.keyboard.press('Enter')
    assert.equal(await page.locator('[data-node="12"] .connected-peer').count(),0)
    await pin('12').focus()
    await page.keyboard.press('Space')
    await checkFixed(0)
    assert.ok(await page.locator('#undo-bar button').isDisabled())
    await nodeWire('HA-CAU')
    await page.locator('#attempt').focus()
    await page.keyboard.press('Meta+z')
    assert.equal(await edge('CAU-HA').count(),0)
    await nodeWire('HA-CAU')
    await nodeWire('CAU-LAU')
    await nodeWire('14-21')
    await nodeWire('14-R0')
    await nodeWire('G1-left')
    await nodeWire('R0-left')
    for (const id of ['CAU','14','left']) {
      assert.match(await pin(id).getAttribute('aria-label'),/2 條線/)
      assert.equal(await page.locator('#attempt [data-node="'+id+'"] [data-degree]').count(),0)
    }
    await press(pin('14'))
    assert.equal(await pin('14').getAttribute('aria-pressed'),'true')
    assert.equal(await page.locator('[data-node="21"] .connected-peer').count(),1)
    assert.match(await pin('21').getAttribute('aria-label'),/可拆線/)
    await press(pin('21'))
    assert.equal(await edge('14-21').count(),0)
    assert.equal(await edge('14-R0').count(),1)
    await page.locator('#attempt').focus()
    await page.keyboard.press('Meta+z')
    assert.equal(await edge('14-21').count(),1)
    await nodeWire('21-14')
    assert.equal(await edge('14-21').count(),0)
    await questionButton(page, 1).focus()
    await page.keyboard.press('Control+z')
    assert.equal(await edge('14-21').count(),0)
    await page.locator('#attempt').focus()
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
    await checkLengths('#attempt', {...Object.fromEntries(Object.entries(measured[0]).filter(([key])=>
      /^(?:C[ABC][UD]-|P12-)/.test(key))), '14-R0':170})
    await press(pin('HA'))
    assert.equal(await page.locator('[data-node="CAU"] .connected-peer').count(),0)
    await press(pin('CAU'))
    assert.equal(await control('select-wire','CAU-HA').count(),0)
    await act('prefill')
    assert.equal(await edge('CAU-HA').count(),1)
    assert.equal(await edge('G1-R0').count(),1)
    await act('submit')
    assert.ok(await control('submit').isDisabled())
    assert.match(await gradeDetails(),/不允許：T1 外殼 ↔ (?:第\s*1\s*列\s*)?(?:被)?接地/)
    await compare()
    assert.equal(await page.locator('#exam #answer').count(),0)
    assert.ok(await page.locator('#lesson .pole').isVisible())
    assert.equal(await page.locator('#lesson [data-wire="G1-left"]').count(),1)
    assert.match(await page.locator('#lesson figcaption').innerText(),/線對線 220V/)
    assert.equal(await page.locator('#lesson [data-fixed="12-13"].jumper').count(),1)
    if (!(await page.locator('#lesson [data-length-for]').count())) await act('lengths','','#lesson')
    assert.equal(await page.locator('#lesson [data-length-for="P12-P21"]').textContent(),'60')
    await tab('exam')
    await press(questionButton(page, '3'))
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
    async function solve(i,classic=false,full=false,prefill=false) {
      const draw = async key => {
        await nodeWire(key)
        if (!full) return
        const canonical = key.split('-').sort().join('-')
        const label = page.locator('#attempt [data-length-for="'+canonical+'"]')
        if (Object.hasOwn(measured[i],canonical)) assert.equal(Number(await label.textContent()),measured[i][canonical])
        else assert.equal(await label.count(),0,canonical)
      }
      const [links,tanks,groove]=secondary[i]
      const la=[3,4].includes(i)?['LAD-LCD']:['LAD-LBD','LBD-LCD']
      if (!prefill&&(i%2===0||classic||full)) {
        const phases=[3,4].includes(i)?['A','C']:['A','B','C']
        const feeds=tanks===3?[]:phases.length===2?['CAD-P11','CCD-P21']:classic?
          ['CAD-P11','CBD-P12','P12-P21','CCD-P22']:['CAD-P11','P12-P21','CCD-P21','CBD-P22']
        for (const key of [...phases.flatMap(p=>['H'+p+'-C'+p+'U','C'+p+'U-L'+p+'U']),...feeds]) {
          await draw(key)
        }
      } else {
        await act('prefill')
      }
      await checkFixed(i)
      for (const key of [...links,'G1-G2',...(tanks===3?['G2-G3']:[]),'G1-left','R0-left',
        ...la,'LAD-right']) await draw(key)
      await act('groove',groove)
    }
    await press(questionButton(page, '2'))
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
    assert.match(await gradeStatus(),/全數通過/)
    assert.match(await gradeDetails(),/電氣正確！學校範本是共用 C 相（B 熔絲鏈接 T2 右套管、C 熔絲鏈接 T2 左套管）/)
    for (const i of [0,1,2,3,4,5]) {
      await tab('exam')
      await press(questionButton(page, String(i+1)))
      await solve(i,false,true)
      await checkLengths('#attempt', measured[i])
      for (const theme of ['initial','alternate']) {
        await probeLengthLayout(page.locator('#attempt svg.practice'), name+' Practice '+theme+' Q'+(i+1))
        await press(page.locator('#theme'))
      }
      await act('submit')
      assert.match(await gradeStatus(),/全數通過/)
      if (shots) await page.locator('#attempt .pole').screenshot({path:join(shots,name+'-q'+(i+1)+'-practice.png')})
      await compare()
      assert.ok(await page.locator('#lesson .pole').isVisible())
    }
    await tab('lesson')
    await press(questionButton(page, 2))
    const colors=()=>page.locator('#lesson .pole').evaluate(svg=>{
      const selectors=['.rose','.tap','.orange','.yellow','.red','.purple','.earth','path.jumper']
      const background=getComputedStyle(svg).getPropertyValue('--panel').trim()
      const context=document.createElement('canvas').getContext('2d')
      context.fillStyle=background
      const terminal=getComputedStyle(svg.querySelector('[data-node="13"] circle')).fill
      return [context.fillStyle,...selectors.map(selector=>getComputedStyle(svg.querySelector(selector)).stroke),terminal]
    })
    const luminance=channels=>channels.reduce((sum,value,i)=>{
      const s=value/255
      return sum+[.2126,.7152,.0722][i]*(s<=.04045?s/12.92:((s+.055)/1.055)**2.4)
    },0)
    const checkContrast=async ()=>{
      const [background, ...wires]=await colors()
      assert.match(background,/^#[0-9a-f]{6}$/i)
      const bg=luminance(background.slice(1).match(/../g).map(value=>parseInt(value,16)))
      for (const wire of wires) {
        const ink=luminance(wire.match(/\d+/g).map(Number))
        assert.ok((Math.max(bg,ink)+.05)/(Math.min(bg,ink)+.05)>=3,wire)
      }
    }
    await checkContrast()
    await press(page.locator('#theme'))
    await checkContrast()
    for (const i of [0,1,2,3,4,5]) {
      await press(questionButton(page, i+1))
      await checkLengths('#lesson', measured[i])
      await probeLengthLayout(page.locator('#lesson svg.pole'), name+' Reference dark Q'+(i+1))
      if ([0,1,3,4].includes(i)) await checkCutLabelsAndBadges(i)
      if (shots) await page.locator('#lesson .pole').screenshot({path:join(shots,name+'-q'+(i+1)+'-dark.png')})
    }
    await tab('exam')
    await press(page.locator('button[data-action="blitz"]'))
    const seen=new Set()
    for (let round=0;round<6;round++) {
      const i=await activeIndex()
      seen.add(i)
      await assertPrompt('#attempt',i)
      assert.ok(await page.locator('#blitz-clock').isVisible())
      assert.doesNotMatch(await page.locator('#attempt figcaption').allTextContents().then(parts=>parts.join(' ')),/110V|190V|220V|380V/)
      assert.equal(await control('lengths').getAttribute('aria-pressed'),'true')
      await checkFixed(i)
      assert.equal(await page.locator('#attempt path.rose').count(),0)
      if (round!==0) await solve(i)
      await act('submit')
      assert.match(await gradeStatus(),round===0?/未通過/:/全數通過/)
      if (round<5) await act('blitz-next')
    }
    assert.equal(seen.size,6)
    assert.match(await page.locator('#blitz-summary').innerText(),/連刷結果 · 5\/6[\s\S]*總用時 \d+:\d+/)
    await act('retry')
    await solve(await activeIndex())
    await act('submit')
    assert.match(await page.locator('#blitz-summary').innerText(),/連刷結果 · 1\/1/)
    const blitzButton=page.locator('button[data-action="blitz"]')
    await press(blitzButton)
    await press(blitzButton)
    for (let round=0;round<6;round++) {
      await solve(await activeIndex(),false,false,true)
      await act('submit')
      assert.match(await gradeStatus(),/全數通過/)
      if (round<5) await act('blitz-next')
    }
    const completeRun=await page.locator('#blitz-summary').innerText()
    assert.match(completeRun,/連刷結果 · 6\/6/)
    const best=completeRun.match(/總用時 (\d+:\d+)/)?.[1]
    assert.ok(best)
    await context.setOffline(false)
    await page.reload()
    await context.setOffline(true)
    assert.equal(await page.locator('html').getAttribute('data-theme'),'dark')
    await tab('lesson')
    assert.equal(await page.locator('#mastery [data-stat]').count(),6)
    assert.ok((await page.locator('#mastery').innerText()).includes(best))
    assert.ok((await page.locator('#mastery [data-stat] progress').evaluateAll(items=>items.some(p=>p.value>0))))
    await tab('exam')
    await act('weak')
    assert.equal(await page.locator('#attempt').isVisible(),true)
    await assertPrompt('#attempt',await activeIndex())
    assert.deepEqual(errors,[])
    assert.deepEqual(requests,[])
    console.log(name+' passed')
  } finally {
    await browser.close()
  }
}
if (layoutFailures.length) throw new AggregateError(layoutFailures,'Diagram geometry or label layout regressions')
