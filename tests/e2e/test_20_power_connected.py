"""v0.99f: POWER OFF faster and to exactly 0, bigger DISCONNECTED, POWER ON with a
configurable level and a green CONNECTED banner for 6 s."""
from .helpers import E2EBase, power, disconnect

BANNER = "__viz.charts[0].chart.getOption().graphic[0].elements[1].style"
KPI = "__viz.charts[0].chart.getOption().graphic[0].elements[0].style.text"


def tid(name):
    return "[data-testid=%s]" % name


class TestPowerConnected(E2EBase):
    def test_power_off_fast_to_exact_zero_and_big_banner(self):
        p = self.open_stage([power(False)])
        self.right(p)
        t0 = p.evaluate("performance.now()")
        self.wait(p, "__viz.engine.power === 0", 5000)
        took = p.evaluate("performance.now()") - t0
        self.assertLess(took, 3500)
        p.wait_for_timeout(3500)                      # KPI resample (~3 s)
        self.assertEqual(p.evaluate(KPI), "0%")
        last = p.evaluate("(() => { const d = __viz.charts[0].dataA, e = __viz.charts[0].dataB;"
                          " return [d[d.length - 1], e[e.length - 1]]; })()")
        self.assertEqual(last, [0, 0])
        st = p.evaluate(BANNER)
        self.assertEqual(st["text"], "DISCONNECTED")
        self.assertGreaterEqual(st["fontSize"], 40)
        self.assertEqual(st["fill"].lower(), "#ff3333")

    def test_power_on_level_and_connected_6s(self):
        p = self.open_stage([power(False), power(True, level=70)])
        self.right(p)
        self.wait(p, "__viz.engine.power === 0", 5000)
        size_off = p.evaluate(BANNER)["fontSize"]
        self.right(p)
        self.assertEqual(self.state(p)["level"], 70)
        self.wait(p, "Math.abs(__viz.engine.targetLevel - 0.7) < 1e-9", 2000)
        p.wait_for_timeout(300)
        st = p.evaluate(BANNER)
        self.assertEqual(st["text"], "CONNECTED")
        self.assertEqual(st["fontSize"], size_off)
        self.assertNotEqual(st["fill"].lower(), "#ff3333")
        p.wait_for_timeout(4500)
        self.assertEqual(p.evaluate(BANNER)["text"], "CONNECTED")     # still there at ~5 s
        p.wait_for_timeout(1700)
        self.assertEqual(p.evaluate(BANNER)["text"], "")              # gone after 6 s
        self.assertEqual(self.pageerrors, [])

    def test_power_on_without_level_after_disconnect_is_30(self):
        p = self.open_stage([disconnect(), power(True)])
        self.right(p, 2)
        self.assertEqual(self.state(p)["level"], 30)
        p.wait_for_timeout(300)
        self.assertEqual(p.evaluate(BANNER)["text"], "CONNECTED")

    def test_editor_power_level_field(self):
        self.write_show([power(True, level=45, id="pw1")])
        ed = self.open_editor()
        self.assertEqual(ed.locator(tid("f-power-level")).input_value(), "45")
        ed.locator(tid("f-power-level")).fill("80")
        ed.locator(tid("f-power-level")).dispatch_event("change")
        self.wait(ed, "__editor.show.events[0].level === 80", 3000)
        ed.locator("[data-testid=f-on][data-value=off]").check()
        self.wait(ed, "__editor.show.events[0].level === undefined", 3000)
        self.assertEqual(ed.locator(tid("f-power-level")).count(), 0)
        ed.locator("[data-testid=f-on][data-value=on]").check()
        self.wait(ed, "__editor.show.events[0].level === 30", 3000)
        self.assertEqual(ed.locator(tid("f-power-level")).count(), 1)
