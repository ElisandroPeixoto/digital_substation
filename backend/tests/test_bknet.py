"""Disjuntores do SystemLab compartilhados entre relés (app.bknet): TRIP/CLOSE por saídas digitais e posição sincronizada.

Usa os ajustes sintéticos do SEL-311C (OUT102 = SV1T com SV1 = OC + LB7, OUT101 = TRIP, OUT103 = CLOSE, 52A = IN101) e do SEL-787.
"""
from __future__ import annotations

from dataclasses import dataclass

import test_sel311c
import test_sel787
from app.bknet import BreakerNet

DT = 0.004


@dataclass
class Sess:
    engine: object
    running: bool = True
    speed: float = 1.0


def setup(**bk):
    a, t = Sess(test_sel311c.make()), Sess(test_sel787.make())
    t.engine.set_sim({"analog_on": False})            # sem corrente: abrir só o W2 não dispara o 87 (que abriria o W1)
    sessions = {"lin": a, "tr": t}
    net = BreakerNet()
    cfg = {"key": "7", "closed": True, "monitors": [{"sid": "lin", "winding": 1}, {"sid": "tr", "winding": 2}]}
    cfg.update(bk)
    net.configure([cfg])
    return net, sessions, a.engine, t.engine


def run(net, sessions, s: float) -> None:
    for _ in range(int(round(s / DT))):
        for x in sessions.values():
            x.engine.step(DT)
        net.tick(DT, sessions)


def test_saida_de_um_rele_abre_o_disjuntor_de_todos_os_monitores():
    net, ss, lin, tr = setup(trip=[{"sid": "lin", "var": "out102"}], close=[{"sid": "tr", "var": "OUT103"}])
    run(net, ss, 0.1)
    assert net.breakers["7"].closed and lin.field.breaker.closed and tr.wfield(2).breaker.closed
    lin.set_bit("LB7", "pulse")                       # SV1T → OUT102 (não é bobina do próprio 311C): abre pelo SystemLab
    run(net, ss, 0.3)
    st = net.status()[0]
    assert not st["closed"] and st["operations"] == 1
    assert not lin.field.breaker.closed and lin.vals["IN101"] == 0     # o 52A do 311C acompanha
    assert not tr.wfield(2).breaker.closed and tr.wfield(1).breaker.closed  # no 787 só o W2 está associado
    for _ in range(100):                              # com o TRIP ainda ativo o disjuntor reabriria: espera a saída cair
        if not lin.vals["OUT102"]:
            break
        run(net, ss, 0.1)
    assert not net.status()[0]["trip"]
    net.set_position("7", True)                       # manobra pelo diagrama
    run(net, ss, 0.05)
    assert lin.field.breaker.closed and tr.wfield(2).breaker.closed


def test_manobra_no_proprio_rele_e_repassada_aos_outros():
    net, ss, lin, tr = setup()
    run(net, ss, 0.1)
    tr.set_winding_breaker(2, False)                  # Abrir (campo) do W2 no DigitalRelay do 787
    run(net, ss, 0.05)
    assert not net.breakers["7"].closed and not lin.field.breaker.closed


def test_rele_sem_simular_disjuntor_e_ignorado():
    net, ss, lin, tr = setup(trip=[{"sid": "lin", "var": "OUT102"}])
    lin.set_sim({"breaker_auto": False})
    run(net, ss, 0.1)
    lin.set_bit("LB7", "pulse")
    run(net, ss, 0.3)
    assert net.breakers["7"].closed and tr.wfield(2).breaker.closed  # a saída do 311C não vale como TRIP
    net.set_position("7", False)
    run(net, ss, 0.05)
    assert not tr.wfield(2).breaker.closed and lin.field.breaker.closed  # nem como monitor


def test_reconfigurar_mantem_a_posicao():
    net, ss, lin, tr = setup()
    net.set_position("7", False)
    run(net, ss, 0.05)
    net.configure([{"key": "7", "closed": True, "monitors": [{"sid": "lin"}], "trip": [{"sid": "x", "var": "bad name"}]}])
    assert not net.breakers["7"].closed and net.breakers["7"].trip == []
    net.configure([])
    assert net.breakers == {}


def test_disjuntor_do_systemlab_ignora_as_bobinas_do_proprio_rele():
    net, ss, lin, tr = setup(trip=[{"sid": "lin", "var": "OUT102"}], name="52-1")
    run(net, ss, 0.1)
    assert lin.sl_windings == {1} and tr.sl_windings == {2}
    lin.set_bit("LB7", "pulse")                       # OUT102 vale (escolhida no SystemLab)
    run(net, ss, 0.3)
    assert not net.breakers["7"].closed
    for _ in range(100):
        if not lin.vals["OUT102"]:
            break
        run(net, ss, 0.1)
    net.set_position("7", True)
    run(net, ss, 0.05)
    lin.vals["OUT101"] = 1.0                          # bobina TRIP do próprio 311C: não move o disjuntor do SystemLab
    lin._breaker_stage(DT)
    assert lin.field.breaker.closed and not lin.field.breaker.moving
    ln = net.links("lin", ss)
    assert ln[0]["name"] == "52-1" and ln[0]["winding"] == 1 and ln[0]["trip"][0]["var"] == "OUT102" and ln[0]["trip"][0]["own"]
    assert net.links("tr", ss)[0]["winding"] == 2 and not net.links("tr", ss)[0]["trip"][0]["own"]
    net.configure([])
    run(net, ss, 0.01)
    assert lin.sl_windings == set()                   # desassociado: as bobinas voltam a valer


def test_estado_do_disjuntor_vai_para_a_entrada_escolhida():
    net, ss, lin, tr = setup(status=[{"sid": "lin", "var": "IN102"}, {"sid": "tr", "var": "IN205"}])
    run(net, ss, 0.1)
    assert lin.bk_input == "IN102" and tr.bk_inputs[2] == "IN205"   # vira a entrada de estado do relé monitor
    assert lin.vals["IN102"] == 1 and tr.vals["IN205"] == 1
    net.set_position("7", False)
    run(net, ss, 0.1)
    assert lin.vals["IN102"] == 0 and tr.vals["IN205"] == 0
    st = net.links("lin", ss)[0]["status"]
    assert st[0]["var"] == "IN102" and st[0]["own"]
    # relé que não monitora o disjuntor: a entrada só acompanha a posição
    net.configure([{"key": "7", "monitors": [{"sid": "lin"}], "status": [{"sid": "tr", "var": "IN206"}]}])
    run(net, ss, 0.1)
    assert lin.bk_input == "IN101" and tr.sl_inputs == {"IN206": False}
    if "IN206" in tr.inputs:
        assert tr.vals["IN206"] == 0
    net.set_position("7", True)
    run(net, ss, 0.1)
    assert tr.sl_inputs == {"IN206": True}
