"""Launcher (launcher.py na raiz): lista de apps = apps.ts, dados da versão a partir do CHANGELOG e versão do sistema."""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
import launcher  # noqa: E402
from app.version import __version__  # noqa: E402


def test_apps_do_launcher_iguais_ao_registro_do_frontend():
    ts = (ROOT / "frontend/src/eclipse/apps.ts").read_text(encoding="utf-8")
    reg = re.findall(r"id: '([^']+)',\s*name: '([^']+)'.*?icon: '/app-icons/([^']+)'", ts, re.S)
    assert reg and [(a, b, d) for a, b, _c, d in launcher.APPS] == reg
    for *_x, icon in launcher.APPS:
        assert (ROOT / "assets/app-icons" / icon).is_file()


def test_dados_da_versao_vem_do_changelog():
    info = launcher.version_info()
    assert info["version"] == __version__
    assert re.fullmatch(r"\d{4}-\d{2}-\d{2}", info["date"]) and info["notes"]
    assert launcher.parse_changelog("## 2.0.0 – 2030-01-01\n\n- a\n  continua\n- b\n\n## 1.0.0 – 2029-01-01\n\n- c\n", "2.0.0") == {
        "version": "2.0.0", "date": "2030-01-01", "notes": ["a continua", "b"]}
    assert launcher.parse_changelog("sem seções")["notes"] == []


def test_arquivos_do_pwa_existem_e_manifest_valido():
    import json

    m = json.loads((ROOT / "assets/manifest.webmanifest").read_text(encoding="utf-8"))
    assert m["display"] == "standalone" and m["start_url"] == "/"
    sizes = {i["sizes"] for i in m["icons"]}
    assert {"192x192", "512x512"} <= sizes
    for i in m["icons"]:
        assert (ROOT / "assets" / i["src"].lstrip("/")).is_file()
    for f in ("sw.js", "offline.html"):
        assert (ROOT / "assets" / f).is_file()
    assert "/api" in (ROOT / "assets/sw.js").read_text(encoding="utf-8")        # o service worker não intercepta a API


def test_build_info_com_bom_do_powershell(tmp_path, monkeypatch):
    """O build-exe.ps1 grava o build_info.json em UTF-8 com BOM: o launcher precisa mostrar o commit mesmo assim."""
    (tmp_path / "build_info.json").write_text('{"commit": "abc1234", "date": "2026-12-01 21:53"}', encoding="utf-8-sig")   # com BOM
    monkeypatch.setattr(launcher, "BASE", tmp_path)
    monkeypatch.setattr(launcher, "FROZEN", True)
    assert launcher.version_info()["commit"] == "abc1234"
