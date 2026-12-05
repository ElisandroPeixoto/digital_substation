// Ligações de equipamentos do SystemLab com as E/S digitais dos relés do DigitalRelay:
// sinalizações internas (disjuntor, transformadores) → entradas digitais; saídas digitais → TRIP/CLOSE do disjuntor.
import type { SessionBrief, SlBreakerStatus } from '../types'
import type { El, EquipSignal, RelayOut } from './model'

type Upd = (f: (x: El) => El) => void

/** IED do diagrama com relé do DigitalRelay associado (e a sessão, se ainda existir). */
export interface IedOpt { id: number; name: string; sid: string; s?: SessionBrief }

export function relayIeds(els: El[], sessions: SessionBrief[]): IedOpt[] {
  return els.filter((e) => e.kind === 'ied' && e.sid).map((e) => ({ id: e.id, name: e.name, sid: e.sid!, s: sessions.find((x) => x.id === e.sid) }))
}

const nextId = (a: { id: number }[]) => Math.max(0, ...a.map((x) => x.id)) + 1
const relayLabel = (o: IedOpt) => `${o.name}${o.s ? ` · ${(o.s.device || o.s.relay_id).slice(0, 24)}` : ' (relé encerrado)'}`

/** Sinalização fixa do disjuntor: a posição (1 = fechado) vai para as entradas digitais escolhidas, uma por relé. */
function BreakerStatusSignal({ el, ieds, closed, partial, onChange }: { el: El; ieds: IedOpt[]; closed: boolean; partial?: boolean; onChange: Upd }) {
  const list = el.bkst ?? []
  const set = (id: number, f: (r: RelayOut) => RelayOut) => onChange((x) => ({ ...x, bkst: (x.bkst ?? []).map((r) => (r.id === id ? f(r) : r)) }))
  const add = () => onChange((x) => ({ ...x, bkst: [...(x.bkst ?? []), { id: nextId(x.bkst ?? []), ied: ieds.length === 1 ? ieds[0].id : undefined }] }))
  const remove = (id: number) => onChange((x) => ({ ...x, bkst: (x.bkst ?? []).filter((r) => r.id !== id) }))
  return (
    <div className="sl-io-item sl-io-fixed">
      <div className="row">
        <b>Estado do Disjuntor</b>
        <span className="sl-io-fix-tag" title="Sinalização fixa do disjuntor: não pode ser removida">fixa</span>
        <span className="spacer" />
        <span className={`bk bk-${partial ? 'partial' : closed ? 'closed' : 'open'}`} title={partial ? 'Disjuntor monofásico com polo aberto: a entrada de estado vale 1 só com as três fases fechadas' : undefined}>
          {partial ? 'FASE ABERTA' : closed ? 'FECHADO' : 'ABERTO'}</span>
      </div>
      {list.map((r) => {
        const o = ieds.find((x) => x.id === r.ied)
        return (
          <div key={r.id}>
            <div className="row">
              <select className="numinput" value={r.ied ?? ''} onChange={(e) => set(r.id, (y) => ({ ...y, ied: e.target.value === '' ? undefined : Number(e.target.value), out: undefined }))}>
                <option value="">— relé —</option>
                {ieds.map((x) => <option key={x.id} value={x.id} disabled={x.id !== r.ied && list.some((y) => y.ied === x.id)}>{relayLabel(x)}</option>)}
              </select>
              <select className="numinput" value={r.out ?? ''} disabled={!o?.s} onChange={(e) => set(r.id, (y) => ({ ...y, out: e.target.value || undefined }))}>
                <option value="">— entrada digital —</option>
                {r.out && !o?.s?.inputs?.includes(r.out) && <option value={r.out}>{r.out}</option>}
                {(o?.s?.inputs ?? []).map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
              <button className="danger" onClick={() => remove(r.id)} aria-label="Remover relé">✕</button>
            </div>
            {r.ied != null && !o?.s && <p className="hint warn">⚠ O relé deste IED foi encerrado: o estado não chega a nenhuma entrada.</p>}
          </div>
        )
      })}
      <button onClick={add} disabled={!ieds.length || list.length >= ieds.length}><span className="ic">＋</span><span>Relé</span></button>
    </div>
  )
}

/** Sinalizações internas do equipamento: cada uma liga uma entrada digital de um relé e pode ser atuada daqui. */
export function SignalsEditor({ el, ieds, onChange, onFire, hints, closed, partial }: {
  el: El; ieds: IedOpt[]; onChange: Upd; onFire: (sg: EquipSignal, on: boolean) => void; hints: boolean
  /** Disjuntor: posição atual (mostra a sinalização fixa Estado do Disjuntor). */
  closed?: boolean
  /** Disjuntor monofásico com polo aberto. */
  partial?: boolean
}) {
  const list = el.sigs ?? []
  const set = (id: number, f: (s: EquipSignal) => EquipSignal) => onChange((x) => ({ ...x, sigs: (x.sigs ?? []).map((s) => (s.id === id ? f(s) : s)) }))
  const add = () => onChange((x) => ({ ...x, sigs: [...(x.sigs ?? []), { id: nextId(x.sigs ?? []), name: `Sinalização ${nextId(x.sigs ?? [])}`, ied: ieds.length === 1 ? ieds[0].id : undefined }] }))
  const remove = (id: number) => onChange((x) => ({ ...x, sigs: (x.sigs ?? []).filter((s) => s.id !== id) }))
  return (
    <div className="sl-sc-editor sl-io">
      <h4>Sinalizações do equipamento</h4>
      {hints && (
        <p className="hint">
          Sinalizações internas (ex.: disparo do relé de gás, alarme de temperatura, mola descarregada) ligadas a uma entrada digital do relé
          associado. "Atuar" energiza a entrada no DigitalRelay; "Normalizar" a desenergiza.
          {el.kind === 'breaker' && <> A sinalização fixa <b>Estado do Disjuntor</b> leva a posição (1 = fechado) à entrada escolhida em cada
            relé; num relé que monitora este disjuntor ela passa a ser a entrada de estado dele (no lugar da 52A do DigitalRelay).</>}
        </p>
      )}
      {el.kind === 'breaker' && <BreakerStatusSignal el={el} ieds={ieds} closed={closed ?? true} partial={partial} onChange={onChange} />}
      {list.map((sg) => {
        const o = ieds.find((x) => x.id === sg.ied)
        const missing = sg.ied != null && !o?.s
        return (
          <div key={sg.id} className={`sl-io-item ${sg.on ? 'on' : ''}`}>
            <div className="row">
              <input type="text" className="numinput" value={sg.name} placeholder="Nome da sinalização" onChange={(e) => set(sg.id, (s) => ({ ...s, name: e.target.value }))} />
              <button className={sg.on ? 'danger' : 'primary'} onClick={() => onFire(sg, !sg.on)} title={sg.on ? 'Desenergiza a entrada digital associada' : 'Energiza a entrada digital associada'}>
                {sg.on ? 'Normalizar' : 'Atuar'}
              </button>
              <button className="danger" onClick={() => remove(sg.id)} aria-label="Remover sinalização">✕</button>
            </div>
            <div className="row">
              <select className="numinput" value={sg.ied ?? ''} onChange={(e) => set(sg.id, (s) => ({ ...s, ied: e.target.value === '' ? undefined : Number(e.target.value), inp: undefined }))}>
                <option value="">— relé —</option>
                {ieds.map((x) => <option key={x.id} value={x.id}>{relayLabel(x)}</option>)}
              </select>
              <select className="numinput" value={sg.inp ?? ''} disabled={!o?.s} onChange={(e) => set(sg.id, (s) => ({ ...s, inp: e.target.value || undefined }))}>
                <option value="">— entrada digital —</option>
                {sg.inp && !o?.s?.inputs?.includes(sg.inp) && <option value={sg.inp}>{sg.inp}</option>}
                {(o?.s?.inputs ?? []).map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
            {missing && <p className="hint warn">⚠ O relé deste IED foi encerrado: a sinalização não chega a nenhuma entrada.</p>}
          </div>
        )
      })}
      {ieds.length === 0 && <p className="hint">Associe um relé do DigitalRelay a um IED do diagrama para ligar as sinalizações às entradas digitais dele.</p>}
      <button onClick={add}><span className="ic">＋</span><span>Sinalização</span></button>
    </div>
  )
}

/** Comandos do disjuntor: saídas digitais de relés que o abrem (TRIP) e fecham (CLOSE). */
export function TripCloseEditor({ el, ieds, status, onChange, hints }: {
  el: El; ieds: IedOpt[]; status?: SlBreakerStatus; onChange: Upd; hints: boolean
}) {
  const ok = (o?: IedOpt) => o?.s != null && o.s.breaker_closed != null          // relé com "Simular disjuntor" ligado
  const block = (key: 'trip' | 'close', title: string, active?: boolean) => {
    const list = el[key] ?? []
    const set = (id: number, f: (r: RelayOut) => RelayOut) => onChange((x) => ({ ...x, [key]: (x[key] ?? []).map((r) => (r.id === id ? f(r) : r)) }))
    const add = () => onChange((x) => ({ ...x, [key]: [...(x[key] ?? []), { id: nextId(x[key] ?? []), ied: ieds.filter(ok).length === 1 ? ieds.find(ok)!.id : undefined }] }))
    const remove = (id: number) => onChange((x) => ({ ...x, [key]: (x[key] ?? []).filter((r) => r.id !== id) }))
    return (
      <div className="sl-io-block">
        <div className="row">
          <b>{title}</b>
          {active && <span className={`sl-io-live ${key}`}>{key === 'trip' ? 'TRIP ativo' : 'CLOSE ativo'}</span>}
        </div>
        {list.map((r) => {
          const o = ieds.find((x) => x.id === r.ied)
          return (
            <div key={r.id}>
              <div className="row">
                <select className="numinput" value={r.ied ?? ''} onChange={(e) => set(r.id, (y) => ({ ...y, ied: e.target.value === '' ? undefined : Number(e.target.value), out: undefined }))}>
                  <option value="">— relé —</option>
                  {ieds.map((x) => <option key={x.id} value={x.id} disabled={!ok(x) && x.id !== r.ied}>{relayLabel(x)}{x.s && !ok(x) ? ' (Simular disjuntor desligado)' : ''}</option>)}
                </select>
                <select className="numinput" value={r.out ?? ''} disabled={!ok(o)} onChange={(e) => set(r.id, (y) => ({ ...y, out: e.target.value || undefined }))}>
                  <option value="">— saída digital —</option>
                  {r.out && !o?.s?.outputs?.includes(r.out) && <option value={r.out}>{r.out}</option>}
                  {(o?.s?.outputs ?? []).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
                <button className="danger" onClick={() => remove(r.id)} aria-label="Remover">✕</button>
              </div>
              {o?.s && !ok(o) && <p className="hint warn">⚠ "Simular disjuntor" está desligado neste relé (DigitalRelay → Disjuntor (campo)): a saída é ignorada.</p>}
            </div>
          )
        })}
        <button onClick={add} disabled={!ieds.some(ok)} title={ieds.some(ok) ? '' : 'Nenhum relé do diagrama com "Simular disjuntor" ligado'}>
          <span className="ic">＋</span><span>Saída de {key === 'trip' ? 'TRIP' : 'CLOSE'}</span>
        </button>
      </div>
    )
  }
  return (
    <div className="sl-sc-editor sl-io">
      <h4>Comandos do disjuntor (TRIP / CLOSE)</h4>
      {hints && (
        <p className="hint">
          Saídas digitais de relés do diagrama que abrem (TRIP) ou fecham (CLOSE) este disjuntor, com o tempo de abertura/fechamento do relé
          que o monitora. Só relés com "Simular disjuntor" ligado no DigitalRelay. Vários relés podem comandar o mesmo disjuntor (ex.: um
          SEL-751 e um SEL-787), e todos os que o monitoram veem a mesma posição.
        </p>
      )}
      {block('trip', 'TRIP (abertura)', status?.trip)}
      {block('close', 'CLOSE (fechamento)', status?.close)}
      {!ieds.some(ok) && <p className="hint">Nenhum relé do diagrama com "Simular disjuntor" ligado.</p>}
    </div>
  )
}
