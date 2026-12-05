"""Importação dos ajustes 50/51 do DigitalRelay no Overcurrent (`ocexport.overcurrent_relays`): 751, 787 (um relé por enrolamento) e 311C."""
from __future__ import annotations

from app.ocexport import overcurrent_relays

from test_overcurrent import make as make751
from test_sel311c import make as make311
from test_sel787 import make as make787


def test_751_fase_neutro_curva_e_niveis_extras():
    eng = make751(**{"50P1P": "10", "50P1D": "0.1", "50P2P": "20", "50P2D": "0", "50N1P": "0.5", "50N1D": "0.5",
                     "51P1P": "2", "51P1C": "C2", "51P1TD": "0.5", "51N1P": "0.3"})            # CTR = CTRN = 100
    d = overcurrent_relays(eng, "s1")
    assert len(d["relays"]) == 1
    r = d["relays"][0]
    assert r["src"] == "s1:1" and r["ctr"] == 100 and r["ctrn"] == 100
    assert r["p51"] == {"on": True, "pickup": 2.0, "curve": "C2", "td": 0.5, "ct": 0.0, "mr": 0.0}
    assert r["n51"]["on"] and r["n51"]["pickup"] == 0.3
    assert r["p50"] == {"on": True, "pickup": 10.0, "delay": 0.1}                            # 50P1; o 50P2 vira aviso
    assert r["n50"] == {"on": True, "pickup": 0.5, "delay": 0.5}
    assert any("50P2" in n and "não importado" in n for n in d["notes"])


def test_751_sem_elementos_habilitados_marca_tudo_desligado():
    d = overcurrent_relays(make751(), "s")
    r = d["relays"][0]
    assert not any(r[k]["on"] for k in ("p51", "n51", "p50", "n50"))
    assert any("nenhum elemento" in n for n in d["notes"])


def test_787_um_rele_por_enrolamento_com_o_tc_de_cada_um():
    eng = make787({"50P11P": "6", "50P11D": "0.1", "50P21P": "8", "50P21D": "0", "51P1P": "2", "51P1C": "C1"})   # CTR1 = 100, CTR2 = 400
    rs = {r["name"]: r for r in overcurrent_relays(eng, "s2")["relays"]}
    assert set(rs) == {"787 teste W1", "787 teste W2"}
    assert rs["787 teste W1"]["ctr"] == 100 and rs["787 teste W1"]["p50"]["pickup"] == 6.0 and rs["787 teste W1"]["p51"]["on"]
    assert rs["787 teste W2"]["ctr"] == 400 and rs["787 teste W2"]["p50"]["pickup"] == 8.0 and not rs["787 teste W2"]["p51"]["on"]


def test_311c_fase_e_residual_como_neutro():
    eng = make311({"50P1P": "5.00", "67P1D": "6.00", "51GP": "1.00", "51GC": "U3", "51GTD": "1.00", "E21P": "N", "E21XG": "N"})   # CTR = 120
    r = overcurrent_relays(eng, "s3")["relays"][0]
    assert r["ctr"] == 120 and r["p50"]["on"] and r["p50"]["pickup"] == 5.0
    assert abs(r["p50"]["delay"] - 0.1) < 1e-9                                               # 67P1D = 6 ciclos de 60 Hz
    assert r["n51"] == {"on": True, "pickup": 1.0, "curve": "U3", "td": 1.0, "ct": 0.0, "mr": 0.0}
    assert r["ctrn"] == 120                                                                  # residual (IG) usa o TC de fase
