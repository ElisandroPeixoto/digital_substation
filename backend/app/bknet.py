"""Disjuntores do SystemLab compartilhados entre relés do DigitalRelay.

Cada disjuntor do diagrama vira um :class:`SharedBreaker`, que é a posição "de verdade" do equipamento:

* **monitores** – relés (e, no SEL-787, o enrolamento W1–W4) cujo disjuntor simulado acompanha o do diagrama;
* **fontes de TRIP / CLOSE** – bits do Relay Word (saídas digitais) de qualquer relé do diagrama que abrem / fecham o disjuntor.

A rede roda no laço de tempo real (``SessionManager.run``), depois das varreduras de cada acordar (≈ 4 ms reais), então pulsos de TRIP
e CLOSE são vistos com a resolução da simulação e o tempo de abertura/fechamento é o do cartão *Disjuntor (campo)* do primeiro
monitor. Só valem relés com **Simular disjuntor** ligado (``breaker_auto``): os demais são ignorados como monitores e como fontes.
Uma mudança feita no próprio relé (bobinas dele ou Abrir/Fechar (campo) no DigitalRelay) é adotada pelo disjuntor compartilhado e
repassada aos outros monitores; assim um 751 e um 787 no mesmo disjuntor veem sempre a mesma posição.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

from .fieldsim import FieldSim

MAX_BREAKERS = 200
MAX_REFS = 32
_RE_VAR = re.compile(r"[A-Z0-9_]{1,24}")


@dataclass
class SharedBreaker:
    key: str
    trip: list[tuple[str, str]] = field(default_factory=list)      # (sid, bit) que abrem
    close: list[tuple[str, str]] = field(default_factory=list)     # (sid, bit) que fecham
    monitors: list[tuple[str, int]] = field(default_factory=list)  # (sid, enrolamento) que acompanham a posição
    sim: FieldSim = field(default_factory=FieldSim)
    last_mon: dict[tuple[str, int], bool] = field(default_factory=dict)
    trip_on: bool = False
    close_on: bool = False

    @property
    def closed(self) -> bool:
        return self.sim.breaker.closed


def simulates_breaker(sess) -> bool:
    """O relé tem disjuntor simulado (Simular disjuntor ligado; o SEL-2440 não tem disjuntor)."""
    eng = sess.engine
    return eng.model != "2440" and bool(eng.field.cfg.breaker_auto)


def monitor_field(sess, winding: int):
    """FieldSim do disjuntor do relé: no SEL-787, o do enrolamento ``winding``; nos demais só existe o 1."""
    eng = sess.engine
    if eng.model == "787":
        return eng.wfield(winding)
    return eng.field if winding == 1 else None


def _refs(items, kind: str) -> list:
    out = []
    for it in list(items or [])[:MAX_REFS]:
        sid = str(it.get("sid") or "")[:32]
        if kind == "var":
            var = str(it.get("var") or "").strip().upper()
            if sid and _RE_VAR.fullmatch(var):
                out.append((sid, var))
        else:
            w = int(it.get("winding") or 1)
            if sid and 1 <= w <= 4:
                out.append((sid, w))
    return list(dict.fromkeys(out))


class BreakerNet:
    def __init__(self) -> None:
        self.breakers: dict[str, SharedBreaker] = {}

    # ---------------------------------------------------------------- configuração
    def configure(self, items: list[dict]) -> None:
        """Substitui a configuração (vinda do diagrama). Disjuntores que já existem mantêm a posição e o movimento em curso."""
        new: dict[str, SharedBreaker] = {}
        for it in list(items)[:MAX_BREAKERS]:
            key = str(it.get("key") or "")[:32]
            if not key:
                continue
            bk = self.breakers.get(key) or SharedBreaker(key=key)
            if key not in self.breakers:
                bk.sim.breaker.closed = bool(it.get("closed", True))
                bk.sim.cfg.fault_persistent = True
            bk.trip = _refs(it.get("trip"), "var")
            bk.close = _refs(it.get("close"), "var")
            bk.monitors = _refs(it.get("monitors"), "mon")
            bk.last_mon = {m: v for m, v in bk.last_mon.items() if m in bk.monitors}
            new[key] = bk
        self.breakers = new

    def set_position(self, key: str, closed: bool) -> bool:
        """Manobra pelo diagrama: posição imediata, repassada aos monitores no próximo tick."""
        bk = self.breakers.get(key)
        if bk is None:
            return False
        bk.sim.force_position(bool(closed))
        return True

    def drop_session(self, sid: str) -> None:
        for bk in self.breakers.values():
            bk.last_mon = {m: v for m, v in bk.last_mon.items() if m[0] != sid}

    # ---------------------------------------------------------------- tempo real
    def tick(self, real_dt: float, sessions: dict) -> None:
        for bk in self.breakers.values():
            self._tick_one(bk, real_dt, sessions)

    def _tick_one(self, bk: SharedBreaker, real_dt: float, sessions: dict) -> None:
        mons = []
        for m in bk.monitors:
            s = sessions.get(m[0])
            f = monitor_field(s, m[1]) if s is not None and simulates_breaker(s) else None
            if f is None:
                bk.last_mon.pop(m, None)
                continue
            mons.append((m, s, f))
        # 1) o relé mexeu no próprio disjuntor (bobinas dele, Abrir/Fechar (campo)): o disjuntor compartilhado adota a posição
        for m, _s, f in mons:
            prev = bk.last_mon.get(m)
            pos = f.breaker.closed
            if prev is not None and pos != prev and not f.breaker.moving and pos != bk.closed:
                bk.sim.force_position(pos)
                break
        # 2) fontes de TRIP / CLOSE (só relés com disjuntor simulado)
        def active(refs) -> bool:
            on = False
            for sid, var in refs:
                s = sessions.get(sid)
                if s is not None and simulates_breaker(s) and s.engine.vals.get(var, 0.0):
                    on = True
            return on
        bk.trip_on, bk.close_on = active(bk.trip), active(bk.close)
        # tempo simulado: o do primeiro relé envolvido que está rodando (pausados = tempo parado)
        speed = None
        for sid in [m[0] for m in bk.monitors] + [r[0] for r in bk.trip + bk.close]:
            s = sessions.get(sid)
            if s is not None and s.running:
                speed = s.speed
                break
        if mons:
            cfg = mons[0][2].cfg
            bk.sim.cfg.open_ms, bk.sim.cfg.close_ms = cfg.open_ms, cfg.close_ms
        if speed is not None:
            bk.sim.step_breaker(real_dt * speed, bk.trip_on, bk.close_on)
        # 3) os monitores acompanham (sem interromper um movimento das bobinas do próprio relé)
        for m, _s, f in mons:
            if not f.breaker.moving and f.breaker.closed != bk.closed and not bk.sim.breaker.moving:
                f.force_position(bk.closed)
            bk.last_mon[m] = f.breaker.closed

    def status(self) -> list[dict]:
        return [{"key": bk.key, "closed": bk.closed, "state": bk.sim.breaker.state(), "operations": bk.sim.breaker.open_count,
                 "trip": bk.trip_on, "close": bk.close_on} for bk in self.breakers.values()]
