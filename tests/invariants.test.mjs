import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { prompts } from './prompts.mjs'

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const domain = html.match(/<script id="domain">([\s\S]*?)<\/script>/)[1]
const examText = html.match(/^const examText = (\[[\s\S]*?^\])$/m)[1]
const model = runInNewContext(domain + '\n({questions, scenes, grade, gradeGraph, keyLink, toggleEdge, editableEdges, rowCandidates})')

const pairs = values => values.flatMap((a, index) => values.slice(index + 1).map(b => [a,b]))
const wire = (a,b) => a < b ? a+'-'+b : b+'-'+a
const reverse = key => key.split('-').reverse().join('-')
const subsets = values => values.reduce((sets, value) => [...sets, ...sets.map(set => [...set,value])], [[]])
const product = lists => lists.reduce((rows, list) => rows.flatMap(row => list.map(value => [...row,value])), [[]])
const orders = values => product(values.map(() => values)).filter(row => new Set(row).size === values.length)
const unique = values => [...new Set(values)]
const plain = value => JSON.parse(JSON.stringify(value))
const schoolV = ['CAD-P11','P12-P21','CCD-P21','CBD-P22']
const classicV = ['CAD-P11','P12-P21','CBD-P12','CCD-P22']
const open = ['CAD-P11','CCD-P21']
const preset = ['P11-P32','CAD-P11','CBD-P21','P12-P21','CCD-P31','P22-P31']
const deltaLinks = ['14-21','24-31','11-34']
const star = ['14-24','24-34','14-34']
const vLinks = [['14-21']]
const starLinks = pairs(star)

const fixtures = [
  ['一','vv','V–V','3φ3W 220V','低壓側三相 V 共用點接地','ABC',2,'top',vLinks,['21','11','24']],
  ['二','vv','V–V','3φ4W 110/220V 燈力併供','低壓側三相三線 V 一線捲中性點接地','ABC',2,'side',vLinks,['13','11','21','24']],
  ['三','delta','Δ–Δ','3φ3W 220V','低壓側三相三線 Δ 接地','ABC',3,'top',[deltaLinks],['21','11','31']],
  ['四','open','Λ（開 Y）–V','3φ4W 110/220V 燈力併供','低壓側三相三線 V 一線捲中性點接地','AC',2,'side',vLinks,['13','11','21','24']],
  ['五','open','Λ（開 Y）–V','3φ3W 220V','低壓側三相 V 共用點接地','AC',2,'top',vLinks,['21','11','24']],
  ['六','delta','Δ–Y','3φ4W 220V/380V','低壓側三相 Y 中性點直接接地','ABC',3,'side',starLinks,['14','11','21','31']],
]

function rowsFor(number) {
  if (number === 3) return orders([0,1,2]).flatMap(order =>
    product(order.map(corner => deltaLinks[corner].split('-'))))
  if (number === 6) return ['14','24','34'].flatMap(neutral =>
    orders(['11','21','31']).map(phases => [neutral,...phases]))
  if (number === 2 || number === 4) return ['12','13'].flatMap(neutral =>
    ['14','21'].flatMap(common => orders(['11',common]).map(phases => [neutral,...phases,'24'])))
  return ['14','21'].map(neutral => [neutral,'11','24'])
}

const drops = row => row.map((pin,index) => wire(pin,'R'+index))
const span = nodes => nodes.slice(1).map((node,index) => wire(nodes[index],node))
const ground = (nodes,rod) => [...span(nodes),wire(nodes[0],rod)]
const bit = (result,key) => result.find(item => item.key === key).ok

test('all 24 official prompt clauses match the public prompt fixture', () => {
  assert.deepEqual(JSON.parse(examText), prompts)
  assert.equal(prompts.length, 6)
  for (const clauses of prompts) assert.equal(clauses.length, 4)
})

for (const [index, fixture] of fixtures.entries()) {
  const [name,primary,type,supply,groundText,phaseString,count,groove,links,lv] = fixture
  const number = index+1
  const scene = model.scenes[index]
  const phases = [...phaseString]
  const transformers = Array.from({length:count}, (_, i) => String(i+1))
  const pins = product([transformers,['1','2','3','4']]).map(parts => parts.join(''))
  const tanks = transformers.map(id => 'G'+id)
  const arresters = phases.map(p => 'L'+p+'D')
  const buses = lv.map((_,i) => 'R'+i)
  const bushings = product([transformers,primary==='open'?['1']:['1','2']]).map(parts => 'P'+parts.join(''))
  const equipment = phases.flatMap(p => ['H'+p,'C'+p+'U','C'+p+'D','L'+p+'U','L'+p+'D'])
  const nodeIds = [...pins,...tanks,...buses,...bushings,...equipment,'left','right']
  const bridges = transformers.map(id => id+'2-'+id+'3')
  const fixed = count === 3 ? [...preset,...bridges] : bridges
  const highBase = phases.flatMap(p => [wire('H'+p,'C'+p+'U'),wire('C'+p+'U','L'+p+'U')])
  const high = [...highBase,...(primary==='vv'?schoolV:primary==='open'?open:[])]
  const highs = primary==='vv' ? [high,[...highBase,...classicV]] : [high]
  const groundEdges = [...ground(tanks,'left'),...ground(arresters,'right'),'R0-left']
  const solution = [...high,...links[0],...drops(lv),...groundEdges]
  const rows = rowsFor(number)
  const rowSet = new Set(rows.map(row => row.join(',')))
  const rowsOfEdges = rows.map(drops)
  const attempt = {primary, bTie:'shared', shorts:tanks.map(()=>true), links:links[0], lv, groove,
    tank:'left', system:'left', la:'right'}
  const graph = (edges,prefill=false,wrong) => model.gradeGraph(number,{edges,prefill,groove},wrong)
  const accepted = (edges,prefill) => assert.deepEqual(plain(graph(edges,prefill).filter(item => !item.ok)), [], JSON.stringify(edges))
  const wrong = (edges,prefill) => {
    const keys = new Set()
    graph(edges,prefill,keys)
    return [...keys].sort()
  }

  test('Q'+number+' public fixture, terminal universe, fixed/prefill sets and cut table', () => {
    assert.equal(model.questions.length,fixtures.length)
    assert.deepEqual(plain(model.questions[index]), {name,primary,type,supply,ground:groundText,
      links:number===6?['14-24','24-34']:links[0],lv,groove})
    assert.deepEqual(Object.keys(scene.nodes).sort(),nodeIds.slice().sort())
    assert.deepEqual(Array.from(scene.fixed, ([key])=>key).sort(),fixed.slice().sort())
    assert.deepEqual(Array.from(scene.high).sort(),high.slice().sort())
    assert.deepEqual(Array.from(scene.solution).sort(),solution.slice().sort())
    const lengths = { 'CAU-HA':170,'CCU-HC':100,
      ...(phaseString==='ABC'?{'CBU-HB':80,'LAD-LBD':160,'LBD-LCD':70}:{'LAD-LCD':180}),
      ...(primary==='vv'?{'CAD-P11':90,'P12-P21':60,'CCD-P21':120,'CBD-P22':80}:
        primary==='open'?{'CAD-P11':120,'CCD-P21':120}:{}) }
    assert.deepEqual(plain(scene.lengths),lengths)
    assert.deepEqual(plain(model.rowCandidates[index]).map(row=>row.join(',')).sort(),
      rowsOfEdges.map(row=>row.join(',')).sort())
  })

  test('Q'+number+' every pair toggles symmetrically with exact protection in both scopes', t => {
    const universe = pairs(nodeIds)
    for (const prefill of [false,true]) {
      const protectedKeys = new Set(prefill?[...fixed,...high]:fixed)
      for (const [a,b] of universe) {
        const key = wire(a,b)
        const peers = solution.filter(edge => edge !== key)
        const initial = [...peers]
        for (const [from,to] of [[a,b],[b,a]]) {
          assert.equal(model.keyLink(from,to),key)
          for (const edges of [peers,[...peers,key]]) {
            const state = {edges,prefill}
            const result = model.toggleEdge(scene,state,from,to)
            if (protectedKeys.has(key)) assert.equal(result,edges,key)
            else assert.deepEqual(Array.from(result),edges.length===peers.length?[...peers,key]:peers,key)
          }
        }
        assert.deepEqual(peers,initial,key)
      }
      const edges = universe.map(pair=>wire(...pair))
      assert.deepEqual(Array.from(model.editableEdges(scene,{edges,prefill})),edges.filter(key=>!protectedKeys.has(key)))
      for (const id of nodeIds) assert.equal(model.toggleEdge(scene,{edges,prefill},id,id),edges)
    }
    t.diagnostic(universe.length+' unordered pairs, four toggle checks per scope, '+nodeIds.length+' self-pairs per scope')
  })

  test('Q'+number+' exhaustive feeder matrix and complete topology products', t => {
    const feederDomain = product(buses.map(()=>pins))
    for (const lv of feederDomain) {
      const expected = rowSet.has(lv.join(','))
      assert.equal(bit(model.grade(number,{...attempt,lv}),'lv'),expected,lv.join(','))
      assert.equal(bit(graph([...high,...links[0],...groundEdges,...drops(lv)]),'lv'),expected,lv.join(','))
    }
    // Grade groups ignore insertion order. Exercise both orientations and reverse order
    // on the whole graph, plus every single relocation on the official answer.
    let complete = 0
    for (const [primaryEdges, linkEdges, feeders] of product([highs,links,rowsOfEdges])) {
      for (const prefill of primaryEdges===high ? [false,true] : [false]) {
        const edges = [...(prefill?[]:primaryEdges),...linkEdges,...feeders,...groundEdges]
        accepted(edges,prefill)
        accepted(edges.slice().reverse().map(reverse),prefill)
        assert.deepEqual(wrong(edges,prefill),[])
        complete++
      }
    }
    for (const [position,key] of solution.entries()) {
      accepted([reverse(key),...solution.filter((_,i)=>i!==position)],false)
    }
    t.diagnostic(feederDomain.length+' tuples per grader, '+rows.length+' accepted rows, '+complete+
      ' complete primary/link/feeder/scope combinations checked twice, '+solution.length+' single relocations')
  })

  test('Q'+number+' scalar exam choices and every subset of primary candidate wires', t => {
    const choices = {
      primary:['','vv','open','delta'], groove:['','top','side'],
      tank:['','left','right','via-lv'], system:['','left','right'], la:['','left','right'],
      ...(primary==='vv'?{bTie:['','shared','classic','open']}:{}),
    }
    let scalarCount = 0
    for (const [key,values] of Object.entries(choices)) {
      for (const value of values) {
        assert.equal(bit(model.grade(number,{...attempt,[key]:value}),key),
          value===attempt[key] || key==='bTie'&&value==='classic',key+'='+value)
        scalarCount++
      }
    }
    const jumperStates = product(tanks.map(()=>[false,true]))
    for (const shorts of jumperStates) {
      const result = model.grade(number,{...attempt,shorts})
      for (const [index,installed] of shorts.entries()) assert.equal(bit(result,'short'+index),installed)
    }
    const primaryDomain = subsets(unique(highs.flat()))
    const low = [...links[0],...drops(lv),...groundEdges]
    for (const edges of primaryDomain) {
      const matches = candidate=>candidate.length===edges.length&&candidate.every(key=>edges.includes(key))
      assert.equal(bit(graph([...edges,...low]),'primary'),highs.some(matches),edges.join(','))
    }
    t.diagnostic(scalarCount+' scalar choices, '+jumperStates.length+' jumper vectors, '+primaryDomain.length+' primary wire subsets')
  })

  test('Q'+number+' exhaustive independent tank and LA branch graphs', t => {
    // Each branch has disjoint classified edges and its own result key. Test all
    // subsets against a valid other branch and the correct system connection.
    let total = 0
    const base = [...high,...links[0],...drops(lv),'R0-left']
    for (const [group,nodes,rod,other] of [
      ['tank',tanks,'left',ground(arresters,'right')],['la',arresters,'right',ground(tanks,'left')],
    ]) {
      const candidates = pairs(nodes).map(pair=>wire(...pair))
      const trees = subsets(candidates).filter(edges=>edges.length===nodes.length-1)
      const allowed = new Set(product([trees,nodes]).map(([tree,node])=>[...tree,wire(node,rod)].sort().join(',')))
      const domain = subsets([...candidates,...nodes.map(node=>wire(node,rod))])
      for (const edges of domain) {
        const result = graph([...base,...other,...edges])
        assert.equal(bit(result,group),allowed.has(edges.slice().sort().join(',')),JSON.stringify(edges))
        assert.equal(bit(result,group==='tank'?'la':'tank'),true)
        assert.equal(bit(result,'system'),true)
        assert.deepEqual(wrong([...base,...other,...edges]),[])
        total++
      }
    }
    assert.equal(bit(graph(solution.filter(key=>key!=='R0-left')),'system'),false)
    t.diagnostic(total+' branch subsets, plus one missing system branch')
  })

  test('Q'+number+' all graph pairs classify and wrong-wire removal preserves supported wires', t => {
    const tankDomain = [...tanks,'left']
    const laDomain = [...arresters,'right']
    const both = (pair,group) => pair.every(id=>group.includes(id))
    const knownPrimary = unique(highs.flat())
    const highNodes = [...equipment.filter(id=>!arresters.includes(id)),...bushings]
    const forbiddenGroups = [['primary',highNodes],['tank',tanks],['la',arresters]]
    const possible = pairs(nodeIds)
    for (const pair of possible) {
      const key = wire(...pair)
      const result = graph([reverse(key)])
      const outside = !fixed.includes(key) && !knownPrimary.includes(key) &&
        !both(pair,pins) && !(pair.some(id=>pins.includes(id))&&pair.some(id=>buses.includes(id))) &&
        !both(pair,tankDomain) && !both(pair,laDomain) && key!=='R0-left'
      const group = forbiddenGroups.find(([,nodes])=>pair.some(id=>nodes.includes(id)))?.[0] ?? 'system'
      assert.deepEqual(Array.from(result.filter(item=>item.hint.startsWith('不允許：')),item=>item.key),
        outside?[group]:[],key)
      for (const prefill of [false,true]) {
        const base = prefill?solution.filter(edge=>!high.includes(edge)):solution
        const keys = wrong([...base,key],prefill)
        assert.ok(keys.every(edge=>!base.includes(edge)),JSON.stringify({key,prefill,keys}))
        if (outside) assert.deepEqual(keys,[key])
      }
      if (fixed.includes(key) || solution.includes(key)) continue
      assert.ok(graph([...solution,key]).some(item=>!item.ok),key)
    }
    for (const [index,key] of solution.entries()) {
      const partial = solution.filter((_,i)=>i!==index)
      assert.ok(graph(partial).some(item=>!item.ok),key)
      assert.deepEqual(wrong(partial),[],key)
      assert.ok(graph([...solution,reverse(key)]).some(item=>!item.ok),key)
    }
    for (const bad of ['bogus-R0','R0','R0-R0','14-R0-R1','-R0',null,42]) {
      assert.ok(graph([...solution,bad]).some(item=>!item.ok&&item.hint.startsWith('端點無效：')),String(bad))
    }
    t.diagnostic(possible.length+' pair classifications and overlays in both scopes, '+solution.length+
      ' single omissions and duplicates, 7 malformed inputs')
  })

  test('Q'+number+' candidate support keeps all tied best completions', t => {
    // Shared primary edges add the same score to every candidate. Enumerate
    // the symmetric difference, all link subsets, and every pair of LV
    // completions with each single physical feeder overlaid.
    const common = highs[0].filter(key=>highs.every(candidate=>candidate.includes(key)))
    const primaryDomain = subsets(unique(highs.flat()).filter(key=>!common.includes(key)))
    const linkDomain = subsets(unique(links.flat()))
    const feeders = product([pins,buses]).map(pair=>wire(...pair))
    const lvDomain = product([rowsOfEdges,rowsOfEdges,feeders]).map(([a,b,key])=>unique([...a,...b,key]))
    const check = (edges,candidates,prefill=false) => {
      const score = candidate=>candidate.reduce((n,key)=>n+Number(edges.includes(key)),0)
      const best = Math.max(...candidates.map(score))
      const survivors = new Set(candidates.filter(candidate=>score(candidate)===best).flat())
      assert.deepEqual(wrong(edges,prefill),edges.filter(key=>!survivors.has(key)).sort(),edges.join(','))
    }
    for (const edges of primaryDomain) {
      check(edges,highs)
      check(edges,[high],true)
    }
    for (const edges of linkDomain) check(edges,links)
    for (const edges of lvDomain) check(edges,rowsOfEdges)
    t.diagnostic(primaryDomain.length+' primary subsets per scope, '+linkDomain.length+
      ' link subsets, '+lvDomain.length+' candidate pair plus feeder combinations')
  })
}
