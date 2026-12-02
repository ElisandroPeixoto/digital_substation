"""Eclipse – inicializador local (launcher).

Janela com o logo, a lista dos aplicativos e os botões **Executar** e **Sobre**:

- *Executar* sobe o servidor (API + interface) em 127.0.0.1 e abre o Eclipse como aplicativo (PWA) numa janela própria do Edge/Chrome
  (``--app=<url>``; se o PWA estiver instalado, é a janela dele). Sem Edge/Chrome, abre no navegador padrão.
- *Sobre* mostra, no próprio launcher, os dados da versão atual (versão, data e build = commit).
- *Encerrar* (aparece com o servidor em execução) para o servidor.

É o ponto de entrada do executável (PyInstaller, ``--noconsole``), mas também roda direto: ``python launcher.py``.

- A porta preferida é a 8000 (o navegador guarda diagramas e configurações por origem, e o PWA fica preso à origem; manter a porta evita
  "perder" os dados). Se estiver ocupada por outro programa, usa a próxima livre até 8010. Se já houver um Eclipse rodando (outra janela ou o
  servidor do run.ps1), o *Executar* abre o aplicativo nele e o *Encerrar* pede a esse servidor que feche (``POST /api/shutdown``).
- Sem console não existe stdout/stderr: o registro vai para ``%LOCALAPPDATA%\\Eclipse\\eclipse.log``.
"""
from __future__ import annotations

import json
import os
import platform
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import traceback
import urllib.request
import webbrowser
from pathlib import Path

FROZEN = bool(getattr(sys, "frozen", False))
BASE = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
if not FROZEN:
    sys.path.insert(0, str(BASE / "backend"))

LOG_DIR = Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "Eclipse"
PORTS = range(8000, 8011)
HOST = "127.0.0.1"

# Aplicativos mostrados na tela inicial (mesmos ids, nomes e ícones de frontend/src/eclipse/apps.ts; test_launcher.py confere).
APPS: list[tuple[str, str, str, str]] = [
    ("digitalrelay", "DigitalRelay", "Simulador de relés SEL a partir de arquivos .rdb", "digitalrelay.png"),
    ("phaseengine", "PhaseEngine", "Diagrama fasorial, potências e sequências", "phaseengine.png"),
    ("systemlab", "SystemLab", "Diagrama unifilar e solução do sistema", "systemlab.png"),
    ("overcurrent", "Overcurrent", "Coordenograma de sobrecorrente 50/51", "overcurrent.png"),
    ("iec61850", "IEC61850", "GOOSE entre relés a partir de .scd/.cid", "iec61850.png"),
    ("mbitconfig", "MBitConfig", "Links SEL Mirrored Bits entre relés", "mbitconfig.png"),
    ("scada", "SCADA", "Supervisório dos relés pelo mapa DNP3", "scada.png"),
]


# ------------------------------------------------------------------------------------------------ utilidades
def _log_file():
    try:
        LOG_DIR.mkdir(parents=True, exist_ok=True)
        return open(LOG_DIR / "eclipse.log", "a", encoding="utf-8", buffering=1)
    except OSError:
        return None


def _fix_streams() -> None:
    """Sem console (--noconsole) stdout/stderr são None: redireciona para o arquivo de registro."""
    if sys.stdout is None or sys.stderr is None:
        f = _log_file() or open(os.devnull, "w")
        sys.stdout = sys.stdout or f
        sys.stderr = sys.stderr or f


def _is_eclipse(port: int, timeout: float = 1.5) -> bool:
    try:
        with urllib.request.urlopen(f"http://{HOST}:{port}/api/sessions", timeout=timeout) as r:
            return r.status == 200 and r.read(1) == b"["
    except Exception:
        return False


def _request_shutdown(port: int) -> bool:
    """Pede ao Eclipse da porta que encerre (servidor de outra janela ou do run.ps1)."""
    req = urllib.request.Request(f"http://{HOST}:{port}/api/shutdown", data=b"", method="POST", headers={"X-Eclipse-Launcher": "1"})
    try:
        with urllib.request.urlopen(req, timeout=3) as r:
            return r.status == 200
    except Exception:
        return False


def _port_free(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind((HOST, port))
            return True
        except OSError:
            return False


def _message(title: str, text: str, error: bool = False) -> None:
    try:
        import tkinter
        from tkinter import messagebox

        root = tkinter.Tk()
        root.withdraw()
        (messagebox.showerror if error else messagebox.showinfo)(title, text)
        root.destroy()
    except Exception:
        print(f"{title}: {text}")


def find_app_browser() -> str | None:
    """Edge ou Chrome (abrem a janela de aplicativo com ``--app=``); None se nenhum estiver instalado."""
    names = ("msedge.exe", "chrome.exe")
    for n in names:
        p = shutil.which(n)
        if p:
            return p
    roots = [os.environ.get(k) for k in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA")]
    rel = (r"Microsoft\Edge\Application\msedge.exe", r"Google\Chrome\Application\chrome.exe")
    for r in filter(None, roots):
        for x in rel:
            c = Path(r) / x
            if c.is_file():
                return str(c)
    return None


def open_app(url: str) -> str:
    """Abre o Eclipse como aplicativo (PWA) numa janela própria; devolve como abriu ("app" ou "navegador")."""
    exe = find_app_browser()
    if exe:
        try:
            subprocess.Popen([exe, f"--app={url}"], close_fds=True)
            return "app"
        except OSError:
            traceback.print_exc()
    webbrowser.open(url)
    return "navegador"


# ------------------------------------------------------------------------------------------------ dados da versão
def parse_changelog(text: str, version: str | None = None) -> dict:
    """Seção do CHANGELOG da `version` (ou a primeira): {version, date, notes[]}. Vazio se não achar."""
    sections = re.split(r"(?m)^## ", text)[1:]
    for sec in sections:
        head, _, body = sec.partition("\n")
        m = re.match(r"\s*(\d+\.\d+\.\d+)\s*[–-]\s*(\S+)", head)
        if not m or (version and m.group(1) != version):
            continue
        notes = [re.sub(r"\s+", " ", x[2:]).strip() for x in re.findall(r"(?m)^- .*(?:\n(?!- |## ).+)*", body)]
        return {"version": m.group(1), "date": m.group(2), "notes": notes}
    return {"version": version or "", "date": "", "notes": []}


def version_info() -> dict:
    """Dados da versão atual para a tela Sobre: versão, data, novidades, commit/data do build, Python e registro."""
    try:
        from app.version import __version__ as version
    except Exception:
        version = ""
    log = BASE / "CHANGELOG.md"
    try:
        ch = parse_changelog(log.read_text(encoding="utf-8"), version or None)
    except OSError:
        ch = {"version": version, "date": "", "notes": []}
    build: dict = {}
    try:
        build = json.loads((BASE / "build_info.json").read_text(encoding="utf-8-sig"))      # o PowerShell grava com BOM
    except (OSError, ValueError):
        pass
    commit = build.get("commit") or ""
    if not commit and not FROZEN:
        try:
            commit = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=BASE, capture_output=True, text=True, timeout=3).stdout.strip()
        except Exception:
            pass
    return {
        "version": version or ch["version"] or "?",
        "date": ch["date"],
        "notes": ch["notes"],
        "commit": commit,
        "build_date": build.get("date", ""),
        "python": platform.python_version(),
        "system": f"{platform.system()} {platform.release()}",
        "log": str(LOG_DIR / "eclipse.log"),
        "executable": "executável" if FROZEN else "código-fonte",
    }


# ------------------------------------------------------------------------------------------------ servidor
class Backend:
    """Servidor do Eclipse: próprio (thread do uvicorn neste processo) ou já em execução em outra janela / run.ps1."""

    def __init__(self) -> None:
        self.url: str | None = None
        self.port: int | None = None
        self.owned = False
        self.starting = False
        self.error: str | None = None
        self._server = None
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        """Bloqueia até o servidor responder (chamar numa thread). Preenche `url` ou `error`."""
        self.starting, self.error = True, None
        try:
            for p in PORTS:
                if _is_eclipse(p):                                  # já está rodando: só usa
                    self.port, self.url, self.owned = p, f"http://{HOST}:{p}", False
                    return
                if _port_free(p):
                    self.port = p
                    break
            if self.port is None:
                self.error = f"Nenhuma porta livre entre {PORTS.start} e {PORTS.stop - 1}. Feche o programa que as usa e tente de novo."
                return
            import uvicorn

            from app import main as api

            cfg = uvicorn.Config(api.app, host=HOST, port=self.port, log_config=None, access_log=False, http="h11", ws="none", loop="asyncio")
            self._server = uvicorn.Server(cfg)
            self._thread = threading.Thread(target=self._server.run, daemon=True)
            self._thread.start()
            t0 = time.time()
            while not self._server.started and self._thread.is_alive() and time.time() - t0 < 30:
                time.sleep(0.1)
            if not self._server.started:
                self.error = "O servidor não iniciou. Veja o registro em " + str(LOG_DIR / "eclipse.log")
                return
            api.shutdown_hook = lambda: setattr(self._server, "should_exit", True)      # "Encerrar" de outra janela (POST /api/shutdown)
            self.owned, self.url = True, f"http://{HOST}:{self.port}"
        except Exception:
            traceback.print_exc()
            self.error = "Erro ao iniciar o servidor. Detalhes em " + str(LOG_DIR / "eclipse.log")
        finally:
            self.starting = False

    def alive(self) -> bool:
        if not self.url:
            return False
        if self.owned:
            return bool(self._thread and self._thread.is_alive())
        return _is_eclipse(self.port or 0, timeout=0.8)

    def stop(self) -> None:
        if self.owned and self._server is not None:
            self._server.should_exit = True
            if self._thread:
                self._thread.join(timeout=5)
        elif self.url and self.port:
            _request_shutdown(self.port)
        self.url = None
        self.port = None
        self.owned = False
        self._server = self._thread = None


# ------------------------------------------------------------------------------------------------ janela
BG, PANEL, FG, MUTED, ACCENT, OK = "#1A202C", "#2D3748", "#E2E8F0", "#A0AEC0", "#63B3ED", "#68D391"


def _window(backend: Backend) -> None:
    import tkinter as tk
    from tkinter import messagebox

    try:                                                   # nítida em telas com escala > 100 %
        import ctypes
        ctypes.windll.shcore.SetProcessDpiAwareness(1)
    except Exception:
        pass
    root = tk.Tk()
    root.title("Eclipse")
    root.configure(bg=BG)
    root.resizable(False, False)
    w, h = 900, min(780, max(640, root.winfo_screenheight() - 110))
    root.geometry(f"{w}x{h}+{max(0, (root.winfo_screenwidth() - w) // 2)}+{max(0, (root.winfo_screenheight() - h) // 3)}")
    ico = BASE / "assets" / "eclipse.ico"
    if ico.is_file():
        try:
            root.iconbitmap(default=str(ico))
        except Exception:
            pass
    keep: list = []                                        # referências das imagens (senão o Tk as descarta)

    def image(path: Path, sub: int = 1):
        try:
            img = tk.PhotoImage(file=str(path))
            if sub > 1:
                img = img.subsample(sub)
            keep.append(img)
            return img
        except Exception:
            return None

    # --- cabeçalho
    head = tk.Frame(root, bg=BG)
    head.pack(fill="x", pady=(14, 2))
    logo = image(BASE / "assets" / "eclipse-logo.png", 2)
    if logo:
        tk.Label(head, image=logo, bg=BG).pack()
    else:
        tk.Label(head, text="Eclipse", bg=BG, fg=FG, font=("Segoe UI", 28, "bold")).pack()
    info = version_info()
    tk.Label(head, text="Simulação de sistemas elétricos de potência", bg=BG, fg=MUTED, font=("Segoe UI", 11)).pack(pady=(4, 0))
    tk.Label(head, text=f"Versão {info['version']}", bg=BG, fg=ACCENT, font=("Segoe UI", 10, "bold")).pack()

    # --- botões e estado
    bar = tk.Frame(root, bg=BG)
    bar.pack(pady=(14, 4))
    status = tk.StringVar(value="Servidor parado")
    link = tk.Label(root, textvariable=status, bg=BG, fg=MUTED, font=("Segoe UI", 10))
    link.pack()
    state = {"open_when_ready": False, "shown": "home"}

    def style(b: tk.Button, primary: bool) -> None:
        b.configure(font=("Segoe UI", 12, "bold" if primary else "normal"), relief="flat", cursor="hand2", bd=0, padx=22, pady=9,
                    bg=ACCENT if primary else PANEL, fg=BG if primary else FG, activebackground="#90CDF4" if primary else "#3B475C",
                    activeforeground=BG if primary else FG, disabledforeground=MUTED)

    def run() -> None:
        if backend.starting:
            return
        if backend.url and backend.alive():
            open_app(backend.url)
            return
        backend.url = None
        state["open_when_ready"] = True
        threading.Thread(target=backend.start, daemon=True).start()
        refresh()

    def quit_server() -> None:
        if messagebox.askokcancel("Encerrar o Eclipse", "Encerrar o simulador? As sessões abertas (relés carregados) serão perdidas.", parent=root):
            backend.stop()
            refresh()

    def close_window() -> None:
        if backend.url and backend.alive():
            if not messagebox.askokcancel("Encerrar o Eclipse", "O servidor está em execução. Fechar o launcher encerra o simulador e as sessões abertas serão perdidas.", parent=root):
                return
            backend.stop()
        root.destroy()

    b_run = tk.Button(bar, text="Executar", command=run)
    b_about = tk.Button(bar, text="Sobre", command=lambda: show("about"))
    b_stop = tk.Button(bar, text="Encerrar", command=quit_server)
    style(b_run, True), style(b_about, False), style(b_stop, False)
    b_run.pack(side="left", padx=8)
    b_about.pack(side="left", padx=8)

    # --- tela inicial: aplicativos
    home = tk.Frame(root, bg=BG)
    tk.Label(home, text="Aplicativos", bg=BG, fg=FG, font=("Segoe UI", 13, "bold")).pack(anchor="w", padx=40, pady=(14, 6))
    grid = tk.Frame(home, bg=BG)
    grid.pack(padx=30)
    cols = 4
    for i, (_id, name, desc, icon) in enumerate(APPS):
        card = tk.Frame(grid, bg=PANEL, width=200, height=152)
        card.grid(row=i // cols, column=i % cols, padx=8, pady=8)
        card.pack_propagate(False)
        img = image(BASE / "assets" / "app-icons" / icon, 4)
        tk.Label(card, image=img, bg=PANEL, text="" if img else "⚡", fg=ACCENT, font=("Segoe UI", 26)).pack(pady=(8, 2))
        tk.Label(card, text=name, bg=PANEL, fg=FG, font=("Segoe UI", 11, "bold")).pack()
        tk.Label(card, text=desc, bg=PANEL, fg=MUTED, font=("Segoe UI", 9), wraplength=176, justify="center").pack(padx=10, pady=(2, 0))

    # --- tela Sobre
    about = tk.Frame(root, bg=BG)
    tk.Label(about, text="Sobre o Eclipse", bg=BG, fg=FG, font=("Segoe UI", 13, "bold")).pack(anchor="w", padx=40, pady=(14, 6))
    rows = [("Versão", info["version"]), ("Data", info["date"] or "–"), ("Build", info["commit"] or "–")]      # Build = commit, como no Sobre do sistema
    tbl = tk.Frame(about, bg=PANEL)
    tbl.pack(fill="x", padx=40)
    for r, (k, v) in enumerate(rows):
        tk.Label(tbl, text=k, bg=PANEL, fg=MUTED, font=("Segoe UI", 11), anchor="w", width=10).grid(row=r, column=0, sticky="w", padx=(14, 4), pady=6)
        tk.Label(tbl, text=v, bg=PANEL, fg=FG, font=("Segoe UI", 11, "bold"), anchor="w").grid(row=r, column=1, sticky="w", pady=6)
    b_back = tk.Button(about, text="Voltar", command=lambda: show("home"))
    style(b_back, False)
    b_back.pack(pady=18)

    def show(which: str) -> None:
        state["shown"] = which
        home.pack_forget(), about.pack_forget()
        (home if which == "home" else about).pack(fill="both", expand=True)
        b_about.configure(state="normal" if which == "home" else "disabled")

    def refresh() -> None:
        """Estado do servidor → rótulo e botões; abre o aplicativo assim que um *Executar* pendente termina de subir."""
        running = bool(backend.url) and not backend.starting
        if backend.starting:
            status.set("Iniciando o servidor…")
        elif backend.error:
            msg, backend.error, state["open_when_ready"] = backend.error, None, False
            status.set("Servidor parado")
            messagebox.showerror("Eclipse", msg, parent=root)
        elif running and not backend.alive():                    # encerrado por fora (outra janela, POST /api/shutdown)
            backend.url = None
            running = False
            status.set("Servidor parado")
        elif running:
            status.set(f"Em execução em {backend.url}" + ("" if backend.owned else "  (servidor já aberto em outra janela ou run.ps1)"))
        else:
            status.set("Servidor parado")
        link.configure(fg=OK if running else MUTED)
        b_run.configure(state="disabled" if backend.starting else "normal", text="Abrir" if running else "Executar")
        if running and not b_stop.winfo_ismapped():
            b_stop.pack(side="left", padx=8)
        elif not running and b_stop.winfo_ismapped():
            b_stop.pack_forget()
        if running and state["open_when_ready"]:
            state["open_when_ready"] = False
            open_app(backend.url)

    def tick() -> None:
        refresh()
        root.after(800, tick)

    root.protocol("WM_DELETE_WINDOW", close_window)
    show("home")
    root.after(300, tick)
    root.mainloop()


def main() -> int:
    _fix_streams()
    backend = Backend()
    try:
        _window(backend)
    except Exception:
        traceback.print_exc()
        _message("Eclipse", "Erro ao abrir a janela. Detalhes em " + str(LOG_DIR / "eclipse.log"), error=True)
        backend.stop()
        return 1
    backend.stop()
    return 0


if __name__ == "__main__":
    try:
        code = main()
    except Exception:
        _fix_streams()
        traceback.print_exc()
        _message("Eclipse", "Erro ao iniciar. Detalhes em " + str(LOG_DIR / "eclipse.log"), error=True)
        code = 1
    os._exit(code)                                          # encerra threads do servidor sem esperar
