import { useEffect, useRef, useState, type ReactNode } from 'react'
import { APPS } from './apps'
import { useTheme } from './theme'
import { exportSimulation } from './exportAll'
import { MAX_IMPORT_BYTES, describeSimulation, importSimulation, parseSimulation } from './importAll'
import { api } from '../api'
import { APP_VERSION, BUILD_DATE, GIT_COMMIT, VERSION_HISTORY } from './version'

export type Route = 'home' | 'about' | 'versions' | 'digitalrelay' | 'phaseengine' | 'systemlab' | 'overcurrent' | 'iec61850' | 'mbitconfig' | 'scada'

/** Nome exibido no header para a rota atual. */
function routeTitle(route: Route): string {
  return APPS.find((a) => a.id === route)?.name ?? ''
}

/** Menu suspenso com os apps do Eclipse (troca de módulo sem voltar à Home). */
function AppSwitcher({ route }: { route: Route }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])
  return (
    <div className="ecl-switch" ref={box}>
      <button onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} title="Ir para outro aplicativo">Apps ▾</button>
      {open && (
        <div className="ecl-menu" role="menu">
          {APPS.map((a) => (
            <a key={a.id} role="menuitem" href={a.route} className={route === a.id ? 'active' : ''} onClick={() => setOpen(false)}>
              <img className="ecl-menu-img" src={a.icon} alt="" width={22} height={22} /> {a.name}
            </a>
          ))}
          <hr />
          <a role="menuitem" href="#/" onClick={() => setOpen(false)}>Início</a>
        </div>
      )}
    </div>
  )
}

/** Exporta/importa a simulação inteira (relés, SystemLab, IEC61850, Mirrored Bits, SCADA e interconexões) num único JSON. */
function ExportAll() {
  const [busy, setBusy] = useState<'export' | 'import' | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!msg) return
    const t = window.setTimeout(() => setMsg(null), msg.ok ? 6000 : 12000)
    return () => window.clearTimeout(t)
  }, [msg])
  const doExport = async () => {
    setBusy('export')
    try { setMsg({ ok: true, text: `Exportado: ${await exportSimulation()}.` }) } catch (e) { setMsg({ ok: false, text: 'Falha ao exportar: ' + (e instanceof Error ? e.message : String(e)) }) }
    setBusy(null)
  }
  const doImport = async (file: File) => {
    try {
      if (file.size > MAX_IMPORT_BYTES) throw new Error('Arquivo maior que 300 MB.')
      const sim = parseSimulation(await file.text())
      const now = await api.sessions().then((s) => s.length).catch(() => 0)
      const ask = [`Importar "${file.name}"?`, '', `O arquivo traz: ${describeSimulation(sim)}.`, '',
        `Isto SUBSTITUI a simulação atual (${now} relé(s) em execução, links Mirrored Bits, projeto IEC61850, diagrama do SystemLab e estado do SCADA).`].join('\n')
      if (!window.confirm(ask)) return
      setBusy('import')
      const warns = await importSimulation(sim)
      if (warns.length) window.alert([`Simulação importada com ${warns.length} aviso(s):`, ...warns.map((w) => '- ' + w)].join('\n'))
      window.location.reload()                                  // os apps releem o diagrama, o SCADA e as sessões
    } catch (e) {
      setMsg({ ok: false, text: 'Falha ao importar: ' + (e instanceof Error ? e.message : String(e)) })
      setBusy(null)
    }
  }
  return (
    <div className="ecl-export">
      <button onClick={() => fileRef.current?.click()} disabled={busy !== null} title="Importa um JSON gerado por Exportar simulação: recria relés, SystemLab, IEC61850, Mirrored Bits, SCADA e as interconexões (substitui a simulação atual)">
        {busy === 'import' ? 'Importando…' : '⬆ Importar simulação'}
      </button>
      <button onClick={doExport} disabled={busy !== null} title="Baixa um único JSON com toda a simulação: relés do DigitalRelay, diagrama do SystemLab, IEC61850, Mirrored Bits, SCADA e todas as interconexões entre eles">
        {busy === 'export' ? 'Exportando…' : '⬇ Exportar simulação'}
      </button>
      <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void doImport(f) }} />
      {msg && <div className={`ecl-export-msg ${msg.ok ? '' : 'err'}`} role="status">{msg.text}</div>}
    </div>
  )
}

export function EclipseHeader({ route }: { route: Route }) {
  const [theme, toggle] = useTheme()
  return (
    <header className="ecl-header">
      <a className="ecl-logo" href="#/" aria-label="Eclipse – início">
        <img src="/eclipse-logo.png" alt="Eclipse" />
      </a>
      {routeTitle(route) && <span className="ecl-current" aria-live="polite">{routeTitle(route)}</span>}
      <nav className="ecl-nav">
        <a href="#/" className={route === 'home' ? 'active' : ''}>Início</a>
        <a href="#/about" className={route === 'about' || route === 'versions' ? 'active' : ''}>Sobre</a>
      </nav>
      <AppSwitcher route={route} />
      <ExportAll />
      <button className="theme-toggle" onClick={toggle} title={theme === 'dark' ? 'Mudar para modo claro' : 'Mudar para modo escuro'} aria-label="Alternar modo claro/escuro">
        {theme === 'dark' ? '☀' : '☾'}
      </button>
    </header>
  )
}

export function EclipseShell({ route, children }: { route: Route; children: ReactNode }) {
  return (
    <div className="ecl-shell">
      <EclipseHeader route={route} />
      <div className="ecl-body">{children}</div>
    </div>
  )
}

export function HomeView() {
  return (
    <main className="ecl-home">
      <h1 className="ecl-title logo">
        <img src="/eclipse-logo.png" alt="Eclipse" />
      </h1>
      <div className="ecl-apps">
        {APPS.map((a) => (
          <a key={a.id} className="ecl-app" href={a.route}>
            <img className="ecl-app-img" src={a.icon} alt="" width={77} height={77} />
            <b>{a.name}</b>
          </a>
        ))}
      </div>
    </main>
  )
}

/** Versão do Eclipse e data da compilação, com link para o histórico de versões. */
function VersionInfo() {
  const built = new Date(BUILD_DATE)
  const builtTxt = Number.isNaN(built.getTime()) ? BUILD_DATE : built.toLocaleString('pt-BR')
  return (
    <>
      <h3>Versão</h3>
      <table className="ecl-version"><tbody>
        <tr><td>Eclipse</td><td><b>{APP_VERSION}</b></td></tr>
        <tr><td>Compilação</td><td>{builtTxt}{GIT_COMMIT && <> · <code>{GIT_COMMIT}</code></>}</td></tr>
      </tbody></table>
      <p><a href="#/about/versoes">Histórico de versões →</a></p>
    </>
  )
}

/** Página separada com o histórico de versões (rota #/about/versoes). */
export function VersionHistoryView() {
  return (
    <main className="ecl-about">
      <p><a href="#/about">← Sobre</a></p>
      <h1 className="ecl-title small">
        <img src="/eclipse-icon.png" alt="" />
        <span>Histórico de versões</span>
      </h1>
      <div className="ecl-history">
        {VERSION_HISTORY.map((v) => (
          <div key={v.version}>
            <h4>{v.version} <span className="ecl-version-date">– {new Date(v.date + 'T12:00:00').toLocaleDateString('pt-BR')}</span></h4>
            <ul>{v.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
          </div>
        ))}
      </div>
    </main>
  )
}

export function AboutView() {
  return (
    <main className="ecl-about">
      <h1 className="ecl-title small">
        <img src="/eclipse-icon.png" alt="" />
        <span>Sobre o Eclipse</span>
      </h1>
      <p>
        O <b>Eclipse</b> é um software de simulação de sistemas elétricos de potência. Ele reúne vários aplicativos que
        podem, ou não, interagir entre si.
      </p>
      <VersionInfo />
      <h3>Aplicativos</h3>
      <ul>
        {APPS.map((a) => (
          <li key={a.id}><a href={a.route}>{a.name}</a> – {a.description}</li>
        ))}
      </ul>
    </main>
  )
}
