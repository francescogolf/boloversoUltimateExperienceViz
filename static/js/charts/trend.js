// Scrolling dual trend lines — full-width, top panel.
// Red (throughputA) + Blue (throughputB), axes visible, perturbation scales with level.

// KPI: giant, semi-transparent number BEHIND the lines. Size is relative to the
// panel height (recomputed on resize), never larger than what fits the width.
const KPI_FRAC  = 0.5;                       // font size / panel height
const KPI_FILL  = "rgba(235,240,255,0.16)";
const KPI_ALPHA = 0.16;                      // base alpha (peak raises it a bit)
const KPI_PEAK_ALPHA = 0.30;

// KPI value (§12.6, v0.99g): while the mean of the two lines is moving (cue,
// W/S, power ramp) the number follows round(mean) directly; once it is still,
// every ~3 s it shows round(mean) + a tiny jitter (at most +-1), reached with a
// short count. So at a fixed level the number never strays more than 1 point.
const KPI_SAMPLE_MS = 3000;
const KPI_COUNT_MS  = 400;
const KPI_JITTER    = 1;
const KPI_FOLLOW    = 0.6;     // mean moved this much from the shown base -> follow

// DISCONNECTED / CONNECTED banner (v0.99f): big, relative to the panel,
// never wider than the panel. CONNECTED: same font/size, green.
const BANNER_FRAC  = 0.2;                    // font size / panel height
const BANNER_RED   = "#ff3333";
const BANNER_GREEN = "#2ee66b";

// Amazzonia line colours (v0.99d): two shades of green
const AMAZON_A = "#5dff7a";   // light green (was red)
const AMAZON_B = "#0fa968";   // deep green  (was blue)

export class TrendChart {
    constructor(container) {
        this.maxPoints = 240;
        this.dataA = [];
        this.dataB = [];
        this.chart = echarts.init(container);
        this.chart.setOption(this._base());
        this._kpiFont = 0;
        this._calcFont();
        this.kpiShown = 0;          // number currently displayed (test hook)
        this.kpiChanges = 0;        // times the KPI target value changed (test hook)
        this._kpiTarget = null;
        this._kpiBase = 0;          // round(mean) at the last refresh
        this._kpiFrom = 0;
        this._kpiT0 = 0;
        this._kpiSampled = 0;
        this.bannerOverride = null; // string replacing the banner (null = automatic)
    }

    // Returns the KPI number to show now (updates kpiShown / kpiChanges).
    _kpi(mean, power) {
        var now = Date.now();
        var base = Math.max(0, Math.min(100, Math.round(mean)));
        if (this._kpiTarget === null || Math.abs(mean - this._kpiBase) > KPI_FOLLOW) {
            // mean moving: follow it directly, no jitter, no count
            this._kpiSet(base, now);
            this._kpiFrom = base;
            this._kpiBase = base;
        } else if (now - this._kpiSampled >= KPI_SAMPLE_MS) {
            var j = Math.round((Math.random() * 2 - 1) * KPI_JITTER * power);
            this._kpiFrom = this.kpiShown;
            this._kpiSet(Math.max(0, Math.min(100, this._kpiBase + j)), now);
        }
        var x = Math.min(1, (now - this._kpiT0) / KPI_COUNT_MS);
        x = x * x * (3 - 2 * x);
        this.kpiShown = Math.round(this._kpiFrom + (this._kpiTarget - this._kpiFrom) * x);
        return this.kpiShown;
    }

    _kpiSet(t, now) {
        if (this._kpiTarget !== null && t !== this._kpiTarget) this.kpiChanges++;
        this._kpiTarget = t;
        this._kpiT0 = now;
        this._kpiSampled = now;
    }

    _calcFont() {
        const h = this.chart.getHeight() || 300, w = this.chart.getWidth() || 600;
        this._kpiFont = Math.max(24, Math.round(Math.min(h * KPI_FRAC, w / 2.7)));
        // "DISCONNECTED" = 12 monospace bold chars (~0.62 em each) + margin
        this._bannerFont = Math.max(36, Math.round(Math.min(h * BANNER_FRAC, w / 8.4)));
    }

    _base() {
        const axisLine = { lineStyle: { color: "#333" } };
        return {
            animation: false,
            backgroundColor: "transparent",
            grid: { top: 20, right: 20, bottom: 30, left: 55 },
            xAxis: {
                type: "category",
                boundaryGap: false,
                data: [],
                axisLine: axisLine,
                axisTick: { show: false },
                axisLabel: { show: false },
                splitLine: { show: false },
            },
            yAxis: {
                type: "value",
                min: 0,
                max: 100,
                axisLine: axisLine,
                axisTick: { lineStyle: { color: "#333" } },
                axisLabel: { color: "#555", fontSize: 10, formatter: "{value}%" },
                splitLine: { lineStyle: { color: "#1a1a1a" } },
            },
            // KPI: centered, giant, semi-transparent, z below the series (z 2)
            graphic: [{
                type: "text",
                left: "center",
                top: "middle",
                z: 1,
                silent: true,
                style: {
                    text: "",
                    fill: KPI_FILL,
                    fontSize: 200,
                    fontWeight: "bold",
                    fontFamily: "monospace",
                    textAlign: "center",
                    textVerticalAlign: "middle",
                },
            }, {
                type: "text",
                left: "center",
                top: "10%",
                z: 100,
                silent: true,
                style: {
                    text: "",
                    fill: "#ff3333",
                    fontSize: 28,
                    fontWeight: "bold",
                    fontFamily: "monospace",
                    textAlign: "center",
                },
            }],
            series: [
                {
                    name: "A",
                    type: "line",
                    data: [],
                    smooth: 0.5,
                    symbol: "none",
                    lineStyle: {
                        color: "#ff4757",
                        width: 4,
                        shadowColor: "rgba(255,71,87,0.4)",
                        shadowBlur: 12,
                    },
                    areaStyle: {
                        color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                            { offset: 0, color: "rgba(255,71,87,0.10)" },
                            { offset: 1, color: "rgba(255,71,87,0)" },
                        ]),
                    },
                },
                {
                    name: "B",
                    type: "line",
                    data: [],
                    smooth: 0.5,
                    symbol: "none",
                    lineStyle: {
                        color: "#3742fa",
                        width: 4,
                        shadowColor: "rgba(55,66,250,0.4)",
                        shadowBlur: 12,
                    },
                    areaStyle: {
                        color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                            { offset: 0, color: "rgba(55,66,250,0.10)" },
                            { offset: 1, color: "rgba(55,66,250,0)" },
                        ]),
                    },
                },
            ],
        };
    }

    update(kpis) {
        this.dataA.push(kpis.throughputA);
        this.dataB.push(kpis.throughputB);
        if (this.dataA.length > this.maxPoints) {
            this.dataA.shift();
            this.dataB.shift();
        }
        var chaosOn = (kpis.chaos || 0) > 0.5;
        var am = Math.max(0, Math.min(1, kpis.amazon || 0));
        this.amazon = am;                                   // test hook
        var sA = { data: this.dataA };
        var sB = { data: this.dataB };
        if (chaosOn) {
            var hA = (Date.now() / 20) % 360;
            var hB = (hA + 120) % 360;
            var cA = "hsl(" + hA + ",80%,60%)";
            var cB = "hsl(" + hB + ",80%,60%)";
            sA.lineStyle = { color: cA, shadowColor: cA };
            sA.areaStyle = { color: "transparent" };
            sB.lineStyle = { color: cB, shadowColor: cB };
            sB.areaStyle = { color: "transparent" };
        } else if (am > 0.001) {
            // Amazzonia: red -> light green, blue -> deep green (smooth blend)
            var gA = TrendChart._mix("#ff4757", AMAZON_A, am);
            var gB = TrendChart._mix("#3742fa", AMAZON_B, am);
            sA.lineStyle = { color: gA, shadowColor: TrendChart._rgba(gA, 0.4) };
            sB.lineStyle = { color: gB, shadowColor: TrendChart._rgba(gB, 0.4) };
            sA.areaStyle = { color: "transparent" };
            sB.areaStyle = { color: "transparent" };
            this.lineColors = [gA, gB];
        } else {
            sA.lineStyle = { color: "#ff4757", shadowColor: "rgba(255,71,87,0.4)" };
            sB.lineStyle = { color: "#3742fa", shadowColor: "rgba(55,66,250,0.4)" };
            this.lineColors = ["#ff4757", "#3742fa"];
        }
        var avg = this._kpi((kpis.throughputA + kpis.throughputB) / 2, kpis.power ?? 1);
        var off = (kpis.power ?? 1) < 0.5;
        // CONNECTED (green, 6 s after power on) replaces DISCONNECTED
        var banner = kpis.connected ? "CONNECTED" : (off ? "DISCONNECTED" : "");
        // BLACKOUT effect (outage.js) draws its own banner: hide ours meanwhile
        if (this.bannerOverride != null) banner = this.bannerOverride;
        this.banner = banner;                               // test hook

        // "Reached 100": the ghost KPI pulses red <-> blue (still semi-transparent)
        var peak = kpis.peak || 0;
        if (peak > 0.5) avg = 100;
        var F = this._kpiFont;
        var kpiStyle = { text: avg + "%", fontSize: F, shadowBlur: 0 };
        if (peak > 0.02) {
            var beat = 0.5 + 0.5 * Math.sin(Date.now() / 260);   // ~1.6 Hz pulse
            var glow = TrendChart._mix("#ff4757", "#3742fa", beat);
            var a = KPI_ALPHA + (KPI_PEAK_ALPHA - KPI_ALPHA) * peak;
            kpiStyle.fill = TrendChart._rgba(TrendChart._mix("#ebf0ff", glow, peak), a);
            kpiStyle.fontSize = Math.round(F * (1 + peak * 0.06 * beat));
        } else {
            kpiStyle.fill = KPI_FILL;
        }
        // v0.99h: in chaos the giant KPI fades out (gone once chaos is on)
        var C = Math.max(0, Math.min(1, kpis.chaos || 0));
        this.kpiHidden = C > 0.5;                           // test hook
        if (C > 0.5) kpiStyle.text = "";
        else if (C > 0.01) kpiStyle.fill = TrendChart._rgba("#ebf0ff", (peak > 0.02 ? KPI_PEAK_ALPHA : KPI_ALPHA) * (1 - 2 * C));

        this.chart.setOption({
            graphic: [
                { style: kpiStyle },
                { style: { text: banner, fontSize: this._bannerFont,
                           fill: kpis.connected ? BANNER_GREEN : BANNER_RED } }
            ],
            xAxis: { data: this.dataA.map((_, i) => i) },
            series: [sA, sB],
        });
    }

    static _rgba(hex, a) {
        var p = parseInt(hex.slice(1), 16);
        return "rgba(" + ((p >> 16) & 255) + "," + ((p >> 8) & 255) + "," + (p & 255) + "," + a + ")";
    }

    static _mix(a, b, t) {
        var pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
        var r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
        var g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
        var bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
        return "#" + ((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1);
    }

    resize() {
        this.chart.resize();
        this._calcFont();
    }
}
