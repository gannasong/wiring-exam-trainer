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
  const a = {primary, bTie:primary==='vv'?'shared':'', links, lv, groove, shorts: primary === 'delta' ? [true,true,true] : [true,true], tank:'right', system:'right', la:'left'}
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
    tank:{tank:'left'}, system:{system:'left'}, la:{la:'right'}, groove:{groove:groove === 'top' ? 'side' : 'top'},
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
  if (q !== 3 && q !== 6) {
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
const delta = {primary:'delta',shorts:[true,true,true],tank:'right',system:'right',la:'left'}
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
