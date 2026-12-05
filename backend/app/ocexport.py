"""Ajustes de sobrecorrente do relé no formato do app Overcurrent (coordenograma): importação do DigitalRelay.

Lê os elementos de proteção já montados pelo motor (``engine.elements``), então vale para o SEL-751, o SEL-787 (um relé por enrolamento) e o
SEL-311C, com os ajustes do **grupo ativo** e as edições feitas no simulador. O Overcurrent tem, por relé, um 51 e um 50 de fase e um 51 e um 50
de neutro: de cada família entra o **primeiro nível habilitado** (ex.: 50P1); os outros níveis vão para ``notes``.

* fase = grandeza ``IMAX`` (máxima corrente de fase) com o TC de fase (``CTR``; no 787 o do enrolamento);
* neutro = canal ``IN`` com ``CTRN``; sem elemento no canal IN, o residual ``IG`` com ``CTR``.
"""
from __future__ import annotations

import re
from typing import Any

_RE_W = re.compile(r"^W(\d)_(.+)$")


def _norm(qty: str) -> tuple[int, str]:
    """Grandeza de um elemento → (enrolamento, grandeza): ``W2_IMAX`` → (2, IMAX), ``IN1`` → (1, IN), ``IMAX`` → (1, IMAX)."""
    m = _RE_W.match(qty or "")
    if m:
        return int(m.group(1)), m.group(2)
    return 1, ("IN" if qty == "IN1" else qty)


def _level_key(name: str) -> tuple:
    return tuple(int(x) for x in re.findall(r"\d+", name)) + (name,)


def _el51(el: Any) -> dict:
    return {"on": True, "pickup": float(el.pickup), "curve": str(el.curve), "td": float(el.td),
            "ct": float(getattr(el, "const_time", 0.0) or 0.0), "mr": float(getattr(el, "min_resp", 0.0) or 0.0)}


def _el50(el: Any) -> dict:
    return {"on": True, "pickup": float(el.pickup), "delay": float(getattr(el, "delay", 0.0) or 0.0)}


def overcurrent_relays(eng: Any, sid: str = "") -> dict:
    """``{"relays": [...], "notes": [...]}`` com um relé do Overcurrent por relé (por enrolamento no SEL-787)."""
    # classificação dos elementos: (enrolamento, grandeza) → lista de elementos 50 / 51 em ordem de nível
    groups: dict[tuple[int, str], dict[str, list]] = {}
    for el in eng.elements:
        kind = getattr(el, "kind", "")
        if kind not in ("50", "51") or not hasattr(el, "pickup") or not hasattr(el, "qty"):
            continue
        if kind == "50" and getattr(el, "delay_off", False):
            continue                                              # 50xnD = OFF: elemento desabilitado
        if not (float(el.pickup) > 0):
            continue
        w, q = _norm(str(el.qty))
        if q not in ("IMAX", "IN", "IG"):
            continue                                              # fases individuais (51A/B/C) e seq. negativa não existem no Overcurrent
        groups.setdefault((w, q), {"50": [], "51": []})[kind].append(el)
    name_of = lambda e: str(getattr(e, "base", None) or e.info().get("name", ""))   # noqa: E731
    for g in groups.values():
        for k in ("50", "51"):
            g[k].sort(key=lambda e: _level_key(name_of(e)))

    windings = sorted({w for w, _ in groups}) or [1]
    multi = getattr(eng, "model", "") == "787"
    notes: list[str] = []
    relays: list[dict] = []
    for w in windings:
        ctr = float(eng.ctr_of(w)) if hasattr(eng, "ctr_of") else float(eng.ctr)
        ph = groups.get((w, "IMAX"), {"50": [], "51": []})
        ne, ng = groups.get((w, "IN"), {"50": [], "51": []}), groups.get((w, "IG"), {"50": [], "51": []})
        use_ig = not (ne["50"] or ne["51"]) and bool(ng["50"] or ng["51"])
        ng_used = ng if use_ig else {"50": [], "51": []}
        neu = ng_used if use_ig else ne
        ctrn = ctr if use_ig else float(eng.ctrn)
        rname = f"{eng.device_name} W{w}" if multi else str(eng.device_name)
        r: dict = {"src": f"{sid}:{w}", "name": rname, "ctr": ctr, "ctrn": ctrn,
                   "p51": {"on": False, "pickup": 5.0, "curve": "C1", "td": 0.3, "ct": 0.0, "mr": 0.0},
                   "n51": {"on": False, "pickup": 1.0, "curve": "C1", "td": 0.2, "ct": 0.0, "mr": 0.0},
                   "p50": {"on": False, "pickup": 40.0, "delay": 0.0},
                   "n50": {"on": False, "pickup": 6.0, "delay": 0.0}}
        for key, kind, src in (("p51", "51", ph), ("n51", "51", neu), ("p50", "50", ph), ("n50", "50", neu)):
            lst = src[kind]
            if not lst:
                continue
            r[key] = _el51(lst[0]) if kind == "51" else _el50(lst[0])
            for extra in lst[1:]:
                notes.append(f"{rname}: {name_of(extra)} ({float(extra.pickup):g} A sec.) não importado — o Overcurrent usa um nível {kind} "
                             f"{'de fase' if key[0] == 'p' else 'de neutro'} por relé (importado: {name_of(lst[0])}).")
        if use_ig:
            notes.append(f"{rname}: neutro importado do residual (IG, CTR) porque não há elemento no canal IN.")
        if not any(r[k]["on"] for k in ("p51", "n51", "p50", "n50")):
            notes.append(f"{rname}: nenhum elemento 50/51 de fase ou neutro habilitado no grupo ativo.")
        relays.append(r)
    if multi:                                                     # enrolamentos sem nenhum elemento 50/51 não viram relé
        relays = [r for r in relays if any(r[k]["on"] for k in ("p51", "n51", "p50", "n50"))] or relays[:1]
    return {"relays": relays, "notes": notes}
