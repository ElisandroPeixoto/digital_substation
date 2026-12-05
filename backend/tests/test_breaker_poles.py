"""Abertura monofásica do disjuntor: posição por polo no FieldSim, no relé e no disjuntor compartilhado do SystemLab (bknet)."""
from __future__ import annotations

import math

from app.bknet import BreakerNet
from app.fieldsim import FieldSim

from test_sel311c import make, run


class _Sess:
    """Sessão mínima para o BreakerNet (só `engine`, `running` e `speed` são usados)."""

    def __init__(self, engine) -> None:
        self.engine, self.running, self.speed = engine, True, 1.0


def _field(mag: float = 100.0) -> FieldSim:
    f = FieldSim()
    f.cfg.analog_on = True
    f.cfg.ia_mag = f.cfg.ib_mag = f.cfg.ic_mag = mag
    return f


def test_polo_aberto_zera_a_corrente_so_da_fase():
    f = _field()
    f.force_phases([True, False, True], True)
    I, _ = f.phasors()
    assert math.isclose(abs(I["A"]), 100) and abs(I["B"]) == 0 and math.isclose(abs(I["C"]), 100)
    b = f.breaker
    assert b.state() == "partial" and not b.closed and b.pole and f.conducting()
    f.force_phases([False, False, False])
    assert f.breaker.state() == "open" and not f.conducting()
    f.force_position(True)
    assert f.breaker.phases == [True, True, True] and f.breaker.state() == "closed"


def test_bobinas_trifasicas_abrem_e_fecham_os_tres_polos():
    f = FieldSim()
    f.force_phases([True, False, True], True)
    f.step_breaker(0.1, trip_coil=True, close_coil=False)           # TRIP abre os polos que restam
    assert f.breaker.phases == [False, False, False] and f.breaker.open_count == 1
    f.force_phases([True, False, False], True)
    f.step_breaker(0.2, trip_coil=False, close_coil=True)           # CLOSE fecha os três
    assert f.breaker.phases == [True, True, True]


def test_falta_so_conduz_nas_fases_com_polo_fechado():
    f = _field()
    f.cfg.fault_type, f.cfg.fault_current = "AG", 2000.0
    f.force_phases([False, True, True], True)                       # polo A aberto: a corrente de falta da fase A não passa
    I, _ = f.phasors()
    assert abs(I["A"]) == 0 and math.isclose(abs(I["B"]), 100)


def test_rele_ve_corrente_zero_na_fase_aberta_e_52a_so_com_tres_polos():
    eng = make()
    eng.set_sim({"ia_mag": 120.0, "ib_mag": 120.0, "ic_mag": 120.0, "analog_on": True})
    run(eng, 0.1)
    assert eng.vals["IN101"] == 1 and eng.meas["IB"] > 0.5
    eng.local_breaker_phases([True, False, True], True)
    run(eng, 0.2)
    assert eng.meas["IB"] == 0 and eng.meas["IA"] > 0.5 and eng.meas["IC"] > 0.5
    assert eng.vals["IN101"] == 0 and eng.vals["52A"] == 0           # 52A = os três polos fechados
    eng.local_breaker_phases([True, True, True])
    run(eng, 0.2)
    assert eng.vals["52A"] == 1 and eng.meas["IB"] > 0.5


def test_disjuntor_compartilhado_repassa_polos_ao_rele_e_adota_a_mudanca_dele():
    eng = make()
    sess = {"r": _Sess(eng)}
    net = BreakerNet()
    net.configure([{"key": "7", "closed": True, "pole": False, "phases": [True, True, True], "monitors": [{"sid": "r", "winding": 1}],
                    "trip": [], "close": [], "status": []}])
    net.tick(0.01, sess)
    # manobra pelo diagrama: polo B aberto → o relé acompanha (posição por polo e modo monofásico)
    assert net.set_position("7", False, [True, False, True], True)
    net.tick(0.01, sess)
    assert eng.field.breaker.phases == [True, False, True] and eng.field.breaker.pole
    assert net.status()[0]["phases"] == [True, False, True] and net.status()[0]["pole"] is True
    # manobra no próprio relé (Abrir fase C no DigitalRelay): o disjuntor compartilhado adota
    eng.local_breaker_phases([True, False, False], True)
    net.tick(0.01, sess)
    assert net.breakers["7"].sim.breaker.phases == [True, False, False]
    # fechar tudo pelo diagrama
    assert net.set_position("7", True, [True, True, True], True)
    net.tick(0.01, sess)
    assert eng.field.breaker.closed
