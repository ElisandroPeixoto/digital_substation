// Exportação geral da simulação do Eclipse: um único JSON com os relés do DigitalRelay, o diagrama do SystemLab, o projeto IEC61850,
// os links Mirrored Bits, o estado do SCADA e a lista de todas as interconexões entre eles.
import { api } from '../api'
import type { IecProject, IecStatus, MbStatus, SessionBrief } from '../types'
import { APP_VERSION, BUILD_DATE, GIT_COMMIT } from './version'

export const SIMULATION_FORMAT = 'eclipse-simulation'
export const SIMULATION_VERSION = 1

/** Lê uma chave JSON do localStorage (null se ausente ou inválida). */
export function readLocal(key: string): unknown {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') } catch { return null }
}

/** Baixa um objeto como arquivo .json. */
export function downloadJson(obj: unknown, name: string): void {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'eclipse'}.json`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

/** Exporta o IED simulado: ajustes (com as edições), arquivos originais e estado vindos do backend, mais o que só existe no
 *  navegador — textos personalizados (entradas, saídas, VB/RB/CB) e títulos dos botões do frontal. */
export async function buildRelayExport(sid: string, relayId: string) {
  const data = await api.exportSession(sid)
  return {
    ...data,
    exported_at: new Date().toISOString(),
    front_panel: {
      texts: readLocal(`sel751.texts.${relayId}`) ?? {},           // textos ajustados (aba Textos / frontal)
      pb_titles: readLocal(`sel751.pbtitles.${relayId}`),          // textos centrais dos botões PB1–PB8 (null = padrão)
    },
  }
}

// ------------------------------------------------------------------ interconexões
interface DgEl {
  id: number; kind: string; name: string; sid?: string; model?: string; windings?: number
  links?: Partial<Record<'breaker' | 'breaker2' | 'breaker3' | 'tc' | 'tc2' | 'tc3' | 'tp' | 'tps', number>>
  sigs?: { id: number; name: string; ied?: number; inp?: string }[]
  trip?: { id: number; ied?: number; out?: string }[]
  close?: { id: number; ied?: number; out?: string }[]
  bkst?: { id: number; ied?: number; out?: string }[]
}
interface Diagram { els?: DgEl[]; wires?: unknown[] }

/** Interconexões entre os apps, com os relés identificados pelo id da sessão (`sid`) e pelo nome (`device`). */
export function buildConnections(
  sessions: SessionBrief[], diagram: Diagram | null, iecProject: IecProject | null, iec: IecStatus | null, mb: MbStatus | null, scadaSids: string[],
) {
  const dev = (sid: string) => sessions.find((s) => s.id === sid)?.device ?? null
  const els = diagram?.els ?? []
  const byId = new Map(els.map((e) => [e.id, e]))
  const ref = (id?: number) => { const e = id != null ? byId.get(id) : undefined; return e ? { id: e.id, name: e.name, kind: e.kind } : null }
  const ied = (id?: number) => { const e = id != null ? byId.get(id) : undefined; return e?.sid ? { element: e.name, sid: e.sid, device: dev(e.sid) } : null }
  const iedEls = els.filter((e) => e.kind === 'ied' && e.sid)

  // SystemLab: IED do diagrama ↔ relé do DigitalRelay, e os equipamentos que ele monitora (TC, TP, disjuntores)
  const slIeds = iedEls.map((e) => ({
    element: { id: e.id, name: e.name }, sid: e.sid!, device: dev(e.sid!), model: e.model ?? sessions.find((s) => s.id === e.sid)?.model ?? null,
    links: Object.fromEntries(Object.entries(e.links ?? {}).map(([k, v]) => [k, ref(v)])),
  }))
  // Disjuntores compartilhados entre relés (monitores, TRIP/CLOSE por saídas digitais, estado em entradas digitais)
  const breakers = els.filter((e) => e.kind === 'breaker').map((b) => {
    const monitors: { sid: string; device: string | null; winding: number }[] = []
    for (const i of iedEls) {
      const L = i.links ?? {}
      const m787 = (i.model ?? sessions.find((s) => s.id === i.sid)?.model) === '787'
      if (L.breaker === b.id) monitors.push({ sid: i.sid!, device: dev(i.sid!), winding: 1 })
      if (m787 && L.breaker2 === b.id) monitors.push({ sid: i.sid!, device: dev(i.sid!), winding: 2 })
      if (m787 && L.breaker3 === b.id) monitors.push({ sid: i.sid!, device: dev(i.sid!), winding: 3 })
    }
    const outs = (l?: { ied?: number; out?: string }[]) => (l ?? []).flatMap((r) => { const x = ied(r.ied); return x && r.out ? [{ ...x, var: r.out }] : [] })
    return { breaker: { id: b.id, name: b.name }, monitors, trip: outs(b.trip), close: outs(b.close), status_inputs: outs(b.bkst) }
  }).filter((b) => b.monitors.length || b.trip.length || b.close.length || b.status_inputs.length)
  // Sinalizações de equipamentos (disjuntor, transformadores) ligadas a entradas digitais de relés
  const signals = els.flatMap((e) => (e.sigs ?? []).flatMap((s) => {
    const x = ied(s.ied)
    return x && s.inp ? [{ equipment: { id: e.id, name: e.name, kind: e.kind }, signal: s.name, ...x, input: s.inp }] : []
  }))

  // IEC61850: IED do SCL ↔ relé, e os GOOSE entre eles
  const bindings = Object.entries(iec?.bindings ?? {}).map(([sid, name]) => ({ sid, device: dev(sid), ied: name }))
  const sidOfIed = (name: string) => bindings.find((b) => b.ied === name)?.sid ?? null
  const goose = (iecProject?.ieds ?? []).flatMap((i) => i.gcbs.flatMap((g) => (g.subscribers ?? []).map((s) => ({
    publisher: { ied: i.name, sid: sidOfIed(i.name), device: sidOfIed(i.name) ? dev(sidOfIed(i.name)!) : null }, control_block: g.name,
    subscriber: { ied: s.ied, sid: sidOfIed(s.ied), device: sidOfIed(s.ied) ? dev(sidOfIed(s.ied)!) : null }, status_vb: s.status_vb, vbs: s.vbs,
  }))))

  // Mirrored Bits: relé/porta ↔ relé/porta
  const mbLinks = (mb?.links ?? []).map((l) => ({
    id: l.id, a: { sid: l.a.sid, device: dev(l.a.sid), port: l.a.port }, b: { sid: l.b.sid, device: dev(l.b.sid), port: l.b.port }, cut: l.cut, loss_pct: l.loss_pct,
  }))

  return {
    systemlab: { ieds: slIeds, shared_breakers: breakers, equipment_signals: signals },
    iec61850: { bindings, goose },
    mirrored_bits: { links: mbLinks },
    scada: { relays: scadaSids.map((sid) => ({ sid, device: dev(sid) })) },
  }
}

// ------------------------------------------------------------------ exportação geral
/** Reúne tudo o que a simulação tem hoje (backend + navegador) num único objeto. */
export async function buildSimulationExport() {
  const sessions = await api.sessions()
  const relays = []
  for (const s of sessions) relays.push({ sid: s.id, ...(await buildRelayExport(s.id, s.relay_id)) })

  const diagram = readLocal('systemlab.diagram') as Diagram | null
  const slSettings = readLocal('systemlab.settings') as Record<string, unknown> | null
  const [iecProject, iec, mb, iecState] = await Promise.all([
    api.iecProject().catch(() => null), api.iecStatus().catch(() => null), api.mbStatus().catch(() => null), api.iecState().catch(() => null),
  ])
  const scada = readLocal('scada.state') as { sids?: string[] } | null
  const scadaSids = (scada?.sids ?? []).filter((sid) => sessions.some((s) => s.id === sid))

  return {
    format: SIMULATION_FORMAT,
    version: SIMULATION_VERSION,
    exported_at: new Date().toISOString(),
    eclipse: { version: APP_VERSION, build: BUILD_DATE, commit: GIT_COMMIT },
    digitalrelay: { relays },                                  // um item por relé, no formato da exportação individual (+ sid)
    systemlab: diagram && (diagram.els?.length ?? 0) > 0 ? { format: 'eclipse-systemlab', version: 1, settings: slSettings, diagram } : null,
    iec61850: iecProject && iec ? {
      project: iecProject,                                     // visão: IEDs do SCL com as edições feitas e os assinantes de cada GOOSE
      state: iecState,                                         // estado completo (IEDs editados + originais do arquivo): é o que a importação restaura
      network: { latency_ms: iec.latency_ms, loss_pct: iec.loss_pct, status_on_loss: iec.status_on_loss, vlan_aware: iec.vlan_aware, cut: iec.ieds.filter((i) => i.cut).map((i) => i.name) },
    } : null,
    mirrored_bits: mb ? { links: mb.links.map((l) => ({ id: l.id, a: l.a, b: l.b, cut: l.cut, loss_pct: l.loss_pct })) } : null,
    scada: scada ? { state: scada } : null,
    connections: buildConnections(sessions, diagram, iecProject, iec, mb, scadaSids),
  }
}

/** Gera e baixa o JSON geral. Devolve um resumo para o aviso na tela. */
export async function exportSimulation(): Promise<string> {
  const data = await buildSimulationExport()
  const n = data.digitalrelay.relays.length
  const els = data.systemlab?.diagram.els?.length ?? 0
  if (n === 0 && els === 0 && !data.mirrored_bits?.links.length && !data.iec61850?.project.ieds.length) throw new Error('Não há nada para exportar: nenhum relé, diagrama, IEC61850 ou link Mirrored Bits.')
  downloadJson(data, `eclipse-simulacao-${new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-')}`)
  return `${n} relé(s), ${els} elemento(s) do SystemLab, ${data.iec61850?.project.ieds.length ?? 0} IED(s) IEC61850, ${data.mirrored_bits?.links.length ?? 0} link(s) Mirrored Bits`
}
