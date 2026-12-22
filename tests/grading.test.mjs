import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const grade = runInNewContext(html.match(/<script id="domain">([\s\S]*?)<\/script>/)[1] + '\ngrade')
const rows = [
  ['vv', ['14-21'], ['14','11','24'], 'top'],
  ['vv', ['14-21'], ['12','14','11','24'], 'side'],
  ['delta', ['14-21','24-31','11-34'], ['14','11','31'], 'top'],
  ['open', ['14-21'], ['12','14','11','24'], 'side'],
  ['open', ['14-21'], ['14','11','24'], 'top'],
  ['delta', ['14-24','24-34'], ['14','31','21','11'], 'side'],
]
for (const [i, [primary, links, lv, groove]] of rows.entries()) {
  const a = {primary, bTie:primary==='vv'?'shared':'', links, lv, groove, shorts: primary === 'delta' ? [true,true,true] : [true,true], tank:'left', system:'left', la:'right'}
  const q = i + 1
  test(`Q${q} V3`, () => assert.ok(grade(q,a).every(x => x.ok)))
  if ([1,2].includes(q)) {
    for (const bTie of ['','open']) {
      test(`Q${q} requires the shared B phase instead of ${bTie || 'no selection'}`, () =>
        assert.equal(grade(q,{...a,bTie}).find(x=>x.key==='bTie').ok,false))
    }
  }
  const failures = {
    primary: {primary:''}, links: {links:[]}, lv: {lv:lv.map(()=>lv[0])},
    tank:{tank:'right'}, system:{system:'right'}, la:{la:'left'}, groove:{groove:groove === 'top' ? 'side' : 'top'},
  }
  for (const [key, patch] of Object.entries(failures)) {
    test(`Q${q} rejects ${key}`, () => assert.equal(grade(q,{...a,...patch}).find(x => x.key === key).ok,false))
  }
  for (const key of ['tank','system','la']) {
    test(`Q${q} requires ${key} ground`, () => assert.equal(grade(q,{...a,[key]:''}).find(x=>x.key===key).ok,false))
  }
  test(`Q${q} tank may not ground through LV`, () => assert.equal(grade(q,{...a,tank:'via-lv'}).find(x=>x.key==='tank').ok,false))
  for (const [j] of a.shorts.entries()) {
    test(`Q${q} requires jumper T${j + 1}`, () => assert.equal(grade(q,{...a,shorts:a.shorts.map((_,k)=>k!==j)}).find(x=>x.key===`short${j}`).ok,false))
  }
  for (const bad of [[...links,links[0].split('-').reverse().join('-')],['11-21'],[...links,'11-21']]) {
    test(`Q${q} rejects link set ${bad}`, () => assert.equal(grade(q,{...a,links:bad}).find(x=>x.key==='links').ok,false))
  }
  for (const wrong of ['vv','open','delta'].filter(value=>value!==primary)) {
    test(`Q${q} rejects primary ${wrong}`, () => {
      const result=grade(q,{...a,primary:wrong}).find(x=>x.key==='primary')
      assert.equal(result.ok,false)
      assert.match(result.hint,/（二）/)
    })
  }
  for (const edge of links) {
    test(`Q${q} rejects missing edge ${edge}`, () => {
      const result=grade(q,{...a,links:links.filter(link=>link!==edge)})
      assert.equal(result.find(x=>x.key==='links').ok,false)
    })
  }
  if ([2,4].includes(q)) {
    test(`Q${q} rejects T2 X4 on a lighting row`, () => {
      for (const mapping of [['12','24','11','14'],['12','14','24','11']]) {
        const result=grade(q,{...a,lv:mapping}).find(x=>x.key==='lv')
        assert.equal(result.ok,false)
        assert.match(result.hint,/190V 高腳.*燈力/)
      }
    })
  }
  const alternatives = [
    [['21-14'],['21','11','24']],
    [['21-14'],['13','14','11','24']],
    [['21-14','31-24','34-11'],['24','34','21']],
    [['21-14'],['13','14','11','24']],
    [['21-14'],['21','11','24']],
    [['34-14','24-14'],['34','11','31','21']],
  ]
  test(`Q${q} electrical equivalent`, () => {
    const [links,lv] = alternatives[i]
    assert.ok(grade(q,{...a,links,lv}).every(x=>x.ok))
  })
  if (q === 1 || q === 5) {
    test(`Q${q} row order is strict`, () => {
      const [n,b,c,...rest] = lv
      assert.equal(grade(q,{...a,lv:[n,c,b,...rest]}).find(x=>x.key==='lv').ok,false)
    })
  }
}

const permutations = ([first,...rest]) => first === undefined ? [[]] : [
  ...permutations(rest).map(p=>[first,...p]),
  ...rest.flatMap((entry,i)=>permutations([first,...rest.filter((_,j)=>i!==j)]).map(p=>[entry,...p])),
]
const delta = {primary:'delta',shorts:[true,true,true],tank:'left',system:'left',la:'right'}
test('Q3 accepts all 48 corner endpoint and ordering combinations', () => {
  const corners=[['14','21'],['11','34'],['24','31']]
  for (let mask=0;mask<8;mask++) {
    for (const lv of permutations(corners.map((pair,i)=>pair[(mask>>i)&1]))) {
      assert.ok(grade(3,{...delta,groove:'top', links:['21-14','31-24','34-11'],lv}).every(x=>x.ok))
    }
  }
})
test('Q6 accepts all 54 tree, neutral and phase ordering combinations', () => {
  for (const links of [['14-24','24-34'],['34-14','24-14'],['14-34','34-24']]) {
    for (const neutral of ['14','24','34']) {
      for (const phases of permutations(['11','21','31'])) {
        assert.ok(grade(6,{...delta,groove:'side',links,lv:[neutral,...phases]}).every(x=>x.ok))
      }
    }
  }
})
test('Q6 rejects the full X4 triangle before mapping neutral', () => {
  const attempt={...delta,groove:'side',links:['14-24','24-34','14-34'],lv:['14','31','21','11']}
  const findings=grade(6,attempt)
  assert.equal(findings.find(x=>x.key==='links').ok,false)
  assert.equal(findings.find(x=>x.key==='lv').ok,false)
})

const graph = runInNewContext(html.match(/<script id="domain">([\s\S]*?)<\/script>/)[1] + '\n({gradeGraph,scenes,toggleEdge})')
test('Q2 school scene uses the C-shared primary, independent right rod and direct drops',()=>{
  const s=graph.scenes[1]
  for (const edge of ['CAD-P11','P12-P21','CCD-P21','CBD-P22','LAD-right','G1-left','R0-left']) {
    assert.ok(s.solution.includes(edge),edge)
  }
  assert.equal(s.nodes.left.x,291)
  assert.equal(s.nodes.right.x,306)
  for (const [i,pin] of ['13','11','21','24'].entries()) assert.equal(s.nodes['R'+i].x,s.nodes[pin].x)
})
const classicEdges=['CAD-P11','CBD-P12','P12-P21','CCD-P22']
const classicNote='電氣正確！學校範本是共用 C 相（COS2→T2右、COS3→T2左）'
const schoolPins = [['21','11','24'],['13','11','21','24'],['21','11','31'],['13','11','21','24'],['21','11','24'],['14','11','21','31']]
const equipment = ['ABC','ABC','ABC','AC','AC','ABC']
for (const [i, [,links,,groove]] of rows.entries()) {
  const phases = [...equipment[i]]
  const tanks = phases.length === 3 && [2,5].includes(i) ? 3 : 2
  const high = phases.flatMap(p=>['H'+p+'-C'+p+'U','C'+p+'U-L'+p+'U'])
  const feeds = tanks===3 ? [] : phases.length===2 ?
    ['CA D-P11','CC D-P21'] : ['CA D-P11','P12-P21','CC D-P21','CB D-P22']
  const prefill = [...high,...feeds.map(s=>s.replace(' ',''))]
  const low = [...links,...schoolPins[i].map((p,j)=>p+'-R'+j),
    'G1-G2','G1-left','R0-left',...(tanks===3?['G2-G3']:[]),
    ...phases.slice(1).map((p,j)=>'L'+phases[j]+'D-L'+p+'D'),'LA D-right'.replace(' ','')]
  for (const scoped of [false,true]) {
    const state = {edges:scoped?low:[...prefill,...low],groove,prefill:scoped}
    test('Q'+(i+1)+' literal graph '+(scoped?'prefill':'full'),()=>{
      assert.deepEqual(Array.from(graph.gradeGraph(i+1,state).filter(x=>!x.ok)),[])
    })
    if (!scoped) {
      for (const p of phases) {
        const jumper='C'+p+'U-L'+p+'U'
        const other=phases.find(phase=>phase!==p)
        const missing=state.edges.filter(key=>key!==jumper)
        for (const [fault,edges] of [['missing',missing],['wrong phase',[...missing,'C'+p+'U-L'+other+'U']],
          ['duplicate',[...state.edges,jumper.split('-').reverse().join('-')]]]) {
          test('Q'+(i+1)+' rejects '+fault+' '+jumper,()=>{
            assert.ok(graph.gradeGraph(i+1,{...state,edges}).some(item=>item.key==='primary'&&!item.ok))
          })
        }
      }
    }
    for (const extra of ['G1-R0','R0-right','14-R1','G1-left','bogus-R0']) {
      test('Q'+(i+1)+' rejects graph '+extra+' (scope '+scoped+')',()=>{
        assert.ok(graph.gradeGraph(i+1,{...state,edges:[...state.edges,extra]}).some(x=>!x.ok && x.hint))
      })
    }
  }
}

const solution = i => [...graph.scenes[i].solution]
const verifyGraph = (i, edges) => graph.gradeGraph(i+1,{edges,groove:rows[i][3]})
for (const i of [0,1]) {
  test('Q'+(i+1)+' requires a complete C-shared or B-shared topology',()=>{
    const school=solution(i)
    const common=school.filter(key=>!['CAD-P11','P12-P21','CCD-P21','CBD-P22'].includes(key))
    const classic=[...common,...classicEdges]
    const correct=verifyGraph(i,classic)
    assert.ok(correct.every(result=>result.ok))
    assert.ok(correct.some(result=>result.hint===classicNote))
    for (const edges of [
      classic.filter(key=>key!=='P12-P21'),
      classic.filter(key=>key!=='CAU-HA'),
      [...classic,'CBD-P12'],
      [...classic,'CCD-P21'],
      [...classic,'G1-P11'],
      school.map(key=>key==='CBD-P22'?'CBD-P12':key),
      school.map(key=>key==='P12-P21'?'P11-P21':key),
    ]) {
      const result=verifyGraph(i,edges)
      assert.ok(result.some(item=>!item.ok))
      assert.ok(result.every(item=>item.hint!==classicNote))
    }
    assert.ok(graph.gradeGraph(i+1,{edges:classicEdges,prefill:true,groove:rows[i][3]}).some(item=>item.key==='primary'&&!item.ok))
  })
}
for (const i of [1,3]) {
  test('Q'+(i+1)+' accepts each distinct lighting phase in either row with both tap aliases',()=>{
    for (const neutral of ['12','13']) {
      for (const tied of ['14','21']) {
        for (const pair of [['11',tied],[tied,'11']]) {
          const base=solution(i).filter(key=>!/-R[012]$/.test(key))
          const edges=[...base,neutral+'-R0',pair[0]+'-R1',pair[1]+'-R2']
          assert.ok(verifyGraph(i,edges).every(item=>item.ok))
        }
      }
    }
    const duplicatePhase=solution(i).map(key=>key==='11-R1'?'14-R1':key)
    assert.ok(verifyGraph(i,duplicatePhase).some(item=>item.key==='lv'&&!item.ok))
  })
}
test('only verified school edges have cut lengths, and every bus dot is under its school pin',()=>{
  for (const [i,s] of graph.scenes.entries()) {
    const two=[3,4].includes(i)
    const expected={'CAU-HA':170,'CCU-HC':100,...(two?{'LAD-LCD':180}:{'CBU-HB':80,'LAD-LBD':160,'LBD-LCD':70}),
      ...(two?{'CAD-P11':120,'CCD-P21':120}:i<2?{'CAD-P11':90,'P12-P21':60,'CCD-P21':120,'CBD-P22':80}:{})}
    assert.deepEqual({...s.lengths},expected)
    for (const [row,pin] of schoolPins[i].entries()) {
      assert.equal(s.nodes['R'+row].x,s.nodes[pin].x)
      assert.ok(s.solution.includes(pin+'-R'+row))
    }
  }
})
test('Q3 accepts alternate tank and LA branch endpoints while retaining the separate LV branch',()=>{
  const changes={'G1-G2':'G1-G3','G1-left':'G3-left','LAD-LBD':'LAD-LCD','LAD-right':'LCD-right'}
  const alternate=solution(2).map(key=>changes[key]??key)
  assert.ok(verifyGraph(2,alternate).every(item=>item.ok))
  assert.ok(verifyGraph(2,alternate.filter(key=>key!=='R0-left')).some(item=>item.key==='system'&&!item.ok))
  assert.ok(verifyGraph(2,[...alternate,'G2-left']).some(item=>item.key==='tank'&&!item.ok))
})
for (const [i, from, to] of [
  [0,'21-R0','14-R0'],[4,'21-R0','14-R0'],[2,'21-R0','14-R0'],
  [5,'24-34','14-34'],[1,'13-R0','12-R0'],[3,'13-R0','12-R0'],
]) {
  test('Q'+(i+1)+' accepts physical equivalent '+to,()=>{
    assert.ok(verifyGraph(i,solution(i).map(key=>key===from?to:key)).every(x=>x.ok))
  })
}
for (const [i, remove, extra, message] of [
  [0,'H'+'A-CAU','CAU-HB','A 相 COS 上端'],
  [0,'CBD-P22','','B 相 COS 下端'],
  [1,'11-R1','24-R1','190V'],[3,'21-R2','24-R2','190V'],
  [0,'G1-left','G1-R0','T1 外殼'],
  [0,'LAD-right','LAD-left','A 相 LA 下端'],
  [2,'','P11-P32','重複接線'],
  [5,'','14-34','T1 X4'],[4,'','HBU-R1','端點無效'],
]) {
  test('Q'+(i+1)+' rejects '+(extra||'missing '+remove),()=>{
    const key = remove.split('-').sort().join('-')
    const edges = solution(i).filter(e=>e!==key).concat(extra?[extra]:[])
    assert.ok(verifyGraph(i,edges).some(x=>!x.ok&&x.hint.includes(message)))
  })
}
test('Q3 and Q6 share only the six physical preset paths with two isolated humps',()=>{
  const presets=i=>graph.scenes[i].fixed.filter(([,points])=>points)
  assert.deepEqual(presets(2),presets(5))
  assert.equal(presets(2).length,6)
  assert.equal(presets(2).flatMap(route=>route[2]).length,2)
})
test('Q5 matches Q4 equipment coordinates and omits the B loop and devices',()=>{
  const equipmentNodes = s => JSON.stringify(Object.values(s.nodes).filter(n=>!['bus','rod'].includes(n.kind)))
  assert.equal(equipmentNodes(graph.scenes[3]),equipmentNodes(graph.scenes[4]))
  for (const id of ['HB','CBU','CBD','LBU','LBD','R3']) assert.equal(graph.scenes[4].nodes[id],undefined)
})

test('The two pipe terminals follow the source top heights and the school model uses separate left branches',()=>{
  const tops=[[426,519],[426,519],[340,541],[340,535],[426,535],[340,541]]
  for (const [i,s] of graph.scenes.entries()) {
    assert.equal(s.nodes.right.y,tops[i][0])
    assert.equal(s.nodes.left.y,tops[i][1])
    assert.ok(s.nodes.left.x<s.nodes.right.x)
    assert.ok(s.solution.includes('G1-left'))
    assert.ok(s.solution.includes('R0-left'))
    assert.ok(verifyGraph(i,solution(i)).every(x=>x.ok))
  }
})

function wrongWires(number,edges,prefill=false) {
  const wrong=new Set()
  graph.gradeGraph(number,{edges,prefill,groove:rows[number-1][3]},wrong)
  return [...wrong].sort()
}
const schoolVAttempt=['CAU-HA','CBU-HB','CCU-HC','CAU-LAU','CBU-LBU','CCU-LCU',
  'CAD-P11','P12-P21','CCD-P21','CBD-P22','14-21','13-R0','11-R1','21-R2','24-R3',
  'G1-G2','G1-left','R0-left','LAD-LBD','LBD-LCD','LAD-right']
test('pair toggle preserves ordered peers and ignores fixed or prefilled edges',()=>{
  const s=graph.scenes[1], a={edges:['14-R0','14-21','CAU-HA'],prefill:true}
  for (const pair of [['14','21'],['21','14']]) {
    assert.deepEqual(Array.from(graph.toggleEdge(s,a,...pair)),['14-R0','CAU-HA'])
  }
  for (const pair of [['12','13'],['HA','CAU'],['21','21']]) {
    assert.equal(graph.toggleEdge(s,a,...pair),a.edges)
  }
  assert.deepEqual(Array.from(graph.toggleEdge(s,a,'G1','left')),[...a.edges,'G1-left'])
})
test('wrong wire keys are physical, normalized and independent of good wire count',()=>{
  assert.deepEqual(wrongWires(2,['11-R1','R0-G1']),['G1-R0'])
  assert.deepEqual(wrongWires(2,[...schoolVAttempt,'R0-G1','G2-right','LAD-left','24-R2']),
    ['24-R2','G1-R0','G2-right','LAD-left'])
  assert.deepEqual(wrongWires(2,schoolVAttempt.slice(0,-1)),[])
})
test('B-shared primary retains its consistently supported variant',()=>{
  const other=schoolVAttempt.filter(key=>!['CAD-P11','P12-P21','CCD-P21','CBD-P22'].includes(key))
  assert.deepEqual(wrongWires(2,[...other,...classicEdges,'CCD-P21','CBD-P22']),[])
  assert.deepEqual(wrongWires(2,[...other,...classicEdges,'CBD-P22']),['CBD-P22'])
})
for (const number of [2,4]) {
  test('Q'+number+' preserves both neutral tap aliases and diagnoses an extra high leg',()=>{
    const remaining=['11-R1','21-R2','24-R3','14-21']
    for (const alias of ['12','13']) {
      assert.deepEqual(wrongWires(number,[...remaining,alias+'-R0','24-R1']),['24-R1'])
    }
    assert.deepEqual(wrongWires(number,[...remaining,'12-R0','13-R0']),[])
  })
}
test('supported LV assignment beats a conflicting extra; tied valid assignments stay',()=>{
  assert.deepEqual(wrongWires(2,['11-R1','21-R2','11-R2']),['11-R2'])
  assert.deepEqual(wrongWires(2,['11-R1','21-R2','21-R1','11-R2']),[])
})
test('equivalent star and ground cycles retain eligible edges but remove unrelated links',()=>{
  assert.deepEqual(wrongWires(6,['14-24','24-34','14-34','11-21','G1-G2','G2-G3',
    'G1-G3','G1-left','G2-left']),['11-21'])
})
