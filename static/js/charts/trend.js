// Scrolling dual trend lines — full-width, top panel.
// Red (throughputA) + Blue (throughputB), axes visible, perturbation scales with level.

const KPI_FONT = 48;   // px — KPI number size (was 32, +50%)

export class TrendChart {
    constructor(container) {
        this.maxPoints = 240;
        this.dataA = [];
        this.dataB = [];
        this.chart = echarts.init(container);
        this.chart.setOption(this._base());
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
            // KPI: bottom-center of the trend panel, above the x axis
            graphic: [{
                type: "text",
                left: "center",
                bottom: 40,
                z: 100,
                style: {
                    text: "",
                    fill: "#fff",
                    fontSize: KPI_FONT,
                    fontWeight: "bold",
                    fontFamily: "monospace",
                },
            }, {
                type: "text",
                left: "center",
                bottom: 40 + KPI_FONT + 8,
                z: 100,
                style: {
                    text: "",
                    fill: "#ff3333",
                    fontSize: 14,
                    fontWeight: "bold",
                    fontFamily: "monospace",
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
        } else {
            sA.lineStyle = { color: "#ff4757", shadowColor: "rgba(255,71,87,0.4)" };
            sB.lineStyle = { color: "#3742fa", shadowColor: "rgba(55,66,250,0.4)" };
        }
        var avg = Math.round((kpis.throughputA + kpis.throughputB) / 2);
        if (avg < 0) avg = 0;
        if (avg > 100) avg = 100;
        var off = (kpis.power ?? 1) < 0.5;

        // "Reached 100": the KPI grows, glows and pulses red ↔ blue
        var peak = kpis.peak || 0;
        if (peak > 0.5) avg = 100;
        var kpiStyle = { text: avg + "%" };
        if (peak > 0.02) {
            var beat = 0.5 + 0.5 * Math.sin(Date.now() / 260);   // ~1.6 Hz pulse
            var glow = TrendChart._mix("#ff4757", "#3742fa", beat);
            kpiStyle.fill = TrendChart._mix("#ffffff", glow, peak);
            kpiStyle.fontSize = Math.round(KPI_FONT * (1 + peak * (0.5 + beat * 0.19)));
            kpiStyle.shadowColor = glow;
            kpiStyle.shadowBlur = peak * (18 + beat * 22);
        } else {
            kpiStyle.fill = "#fff";
            kpiStyle.fontSize = KPI_FONT;
            kpiStyle.shadowBlur = 0;
        }

        this.chart.setOption({
            graphic: [
                { style: kpiStyle },
                { style: { text: off ? "DISCONNECTED" : "" } }
            ],
            xAxis: { data: this.dataA.map((_, i) => i) },
            series: [sA, sB],
        });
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
    }
}
