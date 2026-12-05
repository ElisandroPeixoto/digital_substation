// Solver do SystemLab com abertura monofásica: `npm test` (node --test). Empacota solver.ts com o esbuild do Vite e confere as redes de sequência.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { build } from 'esbuild'

const out = await build({ entryPoints: ['src/systemlab/solver.ts'], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'error' })
const mod = { exports: {} }
new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url))
const { solve } = mod.exports

const mk = (id, kind, p) => ({ id, kind, x: 0, y: 0, rot: 0, name: kind + id, p })
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} ≠ ${b}`)
const SRC = { vkv: 69, ang: 0, zmode: 0, ssc: 500, xr: 10, r0r1: 1, x0x1: 3, gnd: true, pct: 100 }
const LINE = { len: 20, r1: 0.1, x1: 0.4, r0: 0.3, x0: 1.2 }
const LOAD = { p: 10, fp: 0.92, cap: false }
const W = [{ id: 10, a: [1, 0], b: [2, 0] }, { id: 11, a: [2, 1], b: [3, 0] }, { id: 12, a: [3, 1], b: [4, 0] }]
const radial = (bk, extra = []) => [mk(1, 'source', SRC), mk(2, 'breaker', { dc: false, ...bk }), mk(3, 'line', LINE), mk(4, 'load', LOAD), ...extra]

test('fase aberta: corrente zero no polo aberto e tensão igual nos polos fechados', () => {
  const ref = solve(radial({ closed: true }), W, true, false)
  const iref = ref.res.get(2).i[0].mag
  const r = solve(radial({ closed: false, pole: 1, pa: true, pb: false, pc: true }), W, true, true)
  assert.ok(r.terms, 'estudo desequilibrado calculado sem falta')
  assert.equal(r.fault, null)
  const t = r.terms.get(2)
  assert.ok(r.res.get(2).v[0].mag <= 69.5, `tensão de linha do terminal em kV (${r.res.get(2).v[0].mag}) não passa da nominal`)
  near(t[0].i.b.mag, 0, 1e-3, 'IB')
  near(t[0].i.a.mag, t[0].i.c.mag, 1e-3, '|IA| = |IC|')
  near(t[0].i.a.mag, (iref * Math.sqrt(3)) / 2, 0.05, 'carga sem neutro: I = √3/2 · I0')
  for (const ph of ['a', 'c']) near(t[0].v[ph].mag, t[1].v[ph].mag, 1e-3, `V${ph} igual dos dois lados do polo fechado`)
  for (const ph of ['a', 'b', 'c']) near(t[0].i[ph].mag, t[1].i[ph].mag, 1e-3, 'corrente que entra = que sai')
})

test('disjuntor monofásico com os três polos fechados não faz estudo desequilibrado', () => {
  const r = solve(radial({ closed: true, pole: 1, pa: true, pb: true, pc: true }), W, true, true)
  assert.equal(r.terms, undefined)
})

test('falta A-terra: polo A aberto elimina a corrente de A no disjuntor e reduz a falta', () => {
  const flt = mk(5, 'fault', { type: 1, rf: 0, on: true, pos: 50 })
  const wires = [...W, { id: 13, a: [5, 0], b: [4, 0] }]
  const closed = solve(radial({ closed: true, pole: 1, pa: true, pb: true, pc: true }, [flt]), wires, true, true)
  const open = solve(radial({ closed: false, pole: 1, pa: false, pb: true, pc: true }, [flt]), wires, true, true)
  const iFault = (s) => s.terms.get(5)[0].i.a.mag
  near(open.terms.get(2)[0].i.a.mag, 0, 1e-3, 'IA no disjuntor')
  assert.ok(iFault(open) < iFault(closed) / 10, `falta ${iFault(open)} < ${iFault(closed)}/10`)
})

test('caminho em fases reproduz o de sequências: disjuntor-figurante não altera a falta (10 tipos × Rf)', () => {
  const stub = [mk(6, 'breaker', { closed: false, dc: false, pole: 1, pa: true, pb: false, pc: true })]
  for (let ft = 0; ft <= 9; ft++) for (const rf of [0, 3]) {
    const flt = mk(5, 'fault', { type: ft, rf, on: true, pos: 50 })
    const wires = [...W, { id: 13, a: [5, 0], b: [4, 0] }]
    const a = solve(radial({ closed: true }, [flt]), wires, true, true)
    const b = solve(radial({ closed: true }, [flt, ...stub]), [...wires, { id: 14, a: [6, 0], b: [1, 0] }], true, true)
    for (const id of [1, 2, 3, 4, 5]) a.terms.get(id).forEach((t, k) => ['a', 'b', 'c'].forEach((ph) => {
      near(t.i[ph].mag, b.terms.get(id)[k].i[ph].mag, 1e-4 * (1 + t.i[ph].mag), `tipo ${ft} Rf ${rf} el ${id} I${ph}`)
      near(t.v[ph].mag, b.terms.get(id)[k].v[ph].mag, 1e-4 * (1 + t.v[ph].mag), `tipo ${ft} Rf ${rf} el ${id} V${ph}`)
    }))
  }
})
