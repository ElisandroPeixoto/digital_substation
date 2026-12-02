// Importação geral da simulação do Eclipse: lê o JSON gerado por `exportSimulation` (eclipse/exportAll.ts) e recria relés, projeto IEC61850,
// links Mirrored Bits, diagrama do SystemLab e estado do SCADA, refazendo todas as interconexões com os novos ids de sessão.
import { api } from '../api'
import { SIMULATION_FORMAT, SIMULATION_VERSION } from './exportAll'

export const MAX_IMPORT_BYTES = 300 * 1024 * 1024

interface RelayItem { sid?: string; relay_id?: string; device?: string; front_panel?: { texts?: unknown; pb_titles?: unknown }; [k: string]: unknown }
interface SimFile {
  format: string; version: number
  digitalrelay?: { relays?: RelayItem[] }
  systemlab?: { settings?: unknown; diagram?: { els?: { sid?: string; [k: string]: unknown }[]; [k: string]: unknown } } | null
  iec61850?: { state?: unknown; project?: { files?: unknown[]; ieds?: unknown[] }; network?: { latency_ms?: number; loss_pct?: number; status_on_loss?: boolean; vlan_aware?: boolean; cut?: string[] } } | null
  mirrored_bits?: { links?: { a: { sid: string; port: number }; b: { sid: string; port: number }; cut?: boolean; loss_pct?: number }[] } | null
  scada?: { state?: { sids?: string[]; [k: string]: unknown } } | null
}

/** Lê e valida o arquivo (formato e versão); lança Error com o motivo. */
export function parseSimulation(text: string): SimFile {
  let j: unknown
  try { j = JSON.parse(text) } catch { throw new Error('O arquivo não é um JSON válido.') }
  const o = j as Partial<SimFile> | null
  if (!o || typeof o !== 'object' || o.format !== SIMULATION_FORMAT) throw new Error('O arquivo não é uma exportação da simulação do Eclipse (use "Exportar simulação" no header).')
  if (typeof o.version !== 'number' || o.version > SIMULATION_VERSION) throw new Error(`Versão do arquivo (${String(o.version)}) mais nova que a suportada (${SIMULATION_VERSION}). Atualize o Eclipse.`)
  if (!Array.isArray(o.digitalrelay?.relays)) throw new Error('Arquivo inválido: faltam os relés (digitalrelay.relays).')
  return o as SimFile
}

/** Estado do projeto IEC61850 do arquivo: o `state` completo; exportações antigas só têm a visão `project` (sem os originais do SCL, então o "restaurar original" passa a valer para o estado importado). */
function iecState(f: SimFile): unknown {
  const i = f.iec61850
  if (!i) return null
  if (i.state) return i.state
  return i.project?.ieds ? { files: i.project.files ?? [], vlan_aware: i.network?.vlan_aware ?? true, ieds: i.project.ieds } : null
}

/** Resumo do que o arquivo traz, para a confirmação. */
export function describeSimulation(f: SimFile): string {
  const n = f.digitalrelay?.relays?.length ?? 0
  const els = f.systemlab?.diagram?.els?.length ?? 0
  const ieds = (iecState(f) as { ieds?: unknown[] } | null)?.ieds?.length ?? 0
  const mb = f.mirrored_bits?.links?.length ?? 0
  return `${n} relé(s), ${els} elemento(s) do SystemLab, ${ieds} IED(s) IEC61850, ${mb} link(s) Mirrored Bits${f.scada?.state ? ', estado do SCADA' : ''}`
}

/** Apaga a simulação atual do backend (relés, links Mirrored Bits, projeto IEC61850). */
async function clearCurrent(): Promise<void> {
  for (const s of await api.sessions()) {
    await api.iecBind(s.id, null).catch(() => undefined)
    await api.deleteSession(s.id).catch(() => undefined)
  }
  const mb = await api.mbStatus().catch(() => null)
  for (const l of mb?.links ?? []) await api.mbDeleteLink(l.id).catch(() => undefined)
  await api.iecClear().catch(() => undefined)
}

const setLocal = (key: string, v: unknown) => { if (v == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(v)) }

/**
 * Importa a simulação: substitui tudo o que existe hoje. Devolve os avisos (itens que não puderam ser restaurados).
 * Depois de importar, recarregue a página para os apps lerem o novo estado (diagrama, SCADA, sessões do DigitalRelay).
 */
export async function importSimulation(f: SimFile): Promise<string[]> {
  const warns: string[] = []
  await clearCurrent()

  // 1) projeto IEC61850 (antes dos relés: a associação IED ↔ relé é refeita pelo import de cada relé)
  const iec = iecState(f)
  if (iec) {
    try {
      await api.iecRestore(iec)
      if (f.iec61850?.network) await api.iecNetwork(f.iec61850.network)
    } catch (e) { warns.push('IEC61850: ' + (e instanceof Error ? e.message : String(e))) }
  }

  // 2) relés do DigitalRelay: o id de sessão muda, então guardamos old → new
  const idMap = new Map<string, string>()
  const ids: string[] = []
  for (const r of f.digitalrelay?.relays ?? []) {
    const name = r.device || r.relay_id || String(r.sid ?? '?')
    try {
      const info = await api.importSession(r)
      if (r.sid) idMap.set(r.sid, info.id)
      ids.push(info.id)
      if (r.front_panel?.texts && typeof r.front_panel.texts === 'object') localStorage.setItem(`sel751.texts.${info.relay_id}`, JSON.stringify(r.front_panel.texts))
      if (Array.isArray(r.front_panel?.pb_titles) && r.front_panel.pb_titles.length === 8) localStorage.setItem(`sel751.pbtitles.${info.relay_id}`, JSON.stringify(r.front_panel.pb_titles))
      for (const w of info.warnings ?? []) warns.push(`${name}: ${w}`)
    } catch (e) { warns.push(`Relé ${name} não importado: ${e instanceof Error ? e.message : String(e)}`) }
  }
  setLocal('sel751.sim', ids.length ? { sid: ids[0], sids: ids } : null)

  // 3) links Mirrored Bits (entre os relés importados)
  for (const l of f.mirrored_bits?.links ?? []) {
    const a = idMap.get(l.a.sid)
    const b = idMap.get(l.b.sid)
    if (!a || !b) { warns.push(`Link Mirrored Bits ${l.a.sid}:${l.a.port} ↔ ${l.b.sid}:${l.b.port} ignorado (relé não importado).`); continue }
    try {
      const { id } = await api.mbAddLink({ sid: a, port: l.a.port }, { sid: b, port: l.b.port })
      if (l.cut || l.loss_pct) await api.mbPatchLink(id, { cut: !!l.cut, loss_pct: l.loss_pct ?? 0 })
    } catch (e) { warns.push('Mirrored Bits: ' + (e instanceof Error ? e.message : String(e))) }
  }

  // 4) SystemLab: diagrama e configurações, com os IEDs apontando para os novos ids
  const dg = f.systemlab?.diagram
  if (dg && Array.isArray(dg.els)) {
    const els = dg.els.map((e) => {
      if (!e.sid) return e
      const n = idMap.get(e.sid)
      if (!n) { warns.push(`SystemLab: o IED "${String(e.name)}" ficou sem relé associado (relé não importado).`); return { ...e, sid: undefined, rname: undefined } }
      return { ...e, sid: n }
    })
    setLocal('systemlab.diagram', { ...dg, els })
    setLocal('systemlab.settings', f.systemlab?.settings ?? null)
  } else { setLocal('systemlab.diagram', null); setLocal('systemlab.settings', null) }

  // 5) SCADA: relés monitorados com os novos ids; as planilhas de mapa ficam como estavam
  const sc = f.scada?.state
  setLocal('scada.state', sc ? { ...sc, sids: (sc.sids ?? []).map((s) => idMap.get(s)).filter((x): x is string => !!x) } : null)
  return warns
}
