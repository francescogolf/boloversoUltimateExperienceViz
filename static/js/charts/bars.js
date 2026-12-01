// Animated bar chart — bottom-right panel.
// 7 bars, gradient #F3B746 → #BE2D1A. Unit: 10⁻³ mg/lt. Chaos-aware.
// At peak ("reached 100") colors blend to a blue→red palette that shimmers.

export class BarsChart {
    constructor(container) {
        // echarts.init empties the container: keep the box title and put it back on top
        const title = container.querySelector(".box-title");
        this.chart = echarts.init(container);
        this.chart.setOption(this._base());
        if (title && !title.isConnected) container.appendChild(title);
    }

    _defaultColors() {
        return ["#f3b746", "#eaa03e", "#e18937", "#d87230", "#cf5b28", "#c64421", "#be2d1a"];
    }

    // "Reached 100" palette: blue → violet → red (same hues as trend lines & hearts)
    _peakColors() {
        return ["#3742fa", "#5a3cf0", "#7d37e0", "#a033c8", "#c331a8", "#e33a85", "#ff4757"];
    }

    // Blend default → peak palette by p (0..1). At full peak the palette
    // slowly rotates across the bars (one step per tick) for a shimmer.
    _blendColors(p) {
        var def = this._defaultColors();
        var pk = this._peakColors();
        var shift = p > 0.5 ? Math.floor(Date.now() / 500) % 7 : 0;
        return def.map(function(c, i) {
            return BarsChart._mix(c, pk[(i + shift) % 7], p);
        });
    }

    // Amazzonia palette (v0.99d): yellow -> green
    _amazonColors() {
        return ["#f7e94a", "#dbe842", "#b8df3c", "#93d43c", "#6dc841", "#47b946", "#22a84b"];
    }

    static _mix(a, b, t) {
        var pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
        var r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
        var g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
        var bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
        return "#" + ((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1);
    }

    _chaosColors() {
        var base = (Date.now() / 30) % 360;
        return [0,1,2,3,4,5,6].map(function(i) {
            return "hsl(" + ((base + i * 51) % 360) + ",80%,60%)";
        });
    }

    _barData(values, colors, solid) {
        return values.map(function(v, i) {
            var c = colors[i];
            return {
                value: Math.max(0, Math.min(100, v)),
                itemStyle: solid
                    ? { color: c }
                    : { color: new echarts.graphic.LinearGradient(0, 1, 0, 0, [
                            { offset: 0, color: c + "88" },
                            { offset: 1, color: c },
                        ]) },
            };
        });
    }

    _base() {
        return {
            animation: true,
            animationDuration: 450,
            animationEasing: "cubicInOut",
            backgroundColor: "transparent",
            grid: { top: 42, right: 15, bottom: 15, left: 40 },
            xAxis: {
                type: "category",
                show: false,
                data: ["A", "B", "C", "D", "E", "F", "G"],
            },
            yAxis: {
                type: "value",
                show: true,
                max: 100,
                axisLine: { lineStyle: { color: "#333" } },
                axisTick: { lineStyle: { color: "#333" } },
                axisLabel: { color: "#555", fontSize: 9 },
                splitLine: { lineStyle: { color: "#1a1a1a" } },
                name: "10⁻³ mg/lt",
                nameTextStyle: { color: "#666", fontSize: 9 },
                nameLocation: "end",
                nameGap: 8,
            },
            series: [
                {
                    type: "bar",
                    data: this._barData([50,50,50,50,50,50,50], this._defaultColors(), false),
                    barWidth: "75%",
                    itemStyle: { borderRadius: [4, 4, 0, 0] },
                    label: {
                        show: true,
                        position: "top",
                        color: "#888",
                        fontSize: 10,
                        formatter: function(p) { return Math.round(p.value); },
                    },
                },
            ],
        };
    }

    update(kpis) {
        var chaosOn = (kpis.chaos || 0) > 0.5;
        var peak = kpis.peak || 0;
        var am = Math.max(0, Math.min(1, kpis.amazon || 0));
        var colors = chaosOn ? this._chaosColors()
                   : peak > 0.02 ? this._blendColors(peak)
                   : this._defaultColors();
        if (!chaosOn && am > 0.001) {
            var amz = this._amazonColors();
            colors = colors.map(function(c, i) { return BarsChart._mix(c, amz[i], am); });
        }
        this.colors = colors;                                // test hook
        var vals = kpis.bars;                                // 7 values from the engine
        this.chart.setOption({
            // ECharts tweens UPDATES with animationDurationUpdate (default 300 ms), not
            // animationDuration. In chaos setOption runs every frame: an eased tween
            // restarted every 16 ms never gets anywhere (labels change, heights stay put).
            //   audio-driven (chaos + audio): no tween, the bars follow the sound
            //   chaos without audio: short ease-OUT tween (moves at once when restarted)
            animationDuration: kpis.audioBars ? 0 : chaosOn ? 100 : 450,
            animationDurationUpdate: kpis.audioBars ? 0 : chaosOn ? 120 : 450,
            animationEasingUpdate: chaosOn ? "cubicOut" : "cubicInOut",
            series: [{
                data: this._barData(vals, colors, chaosOn),
                label: {
                    color: chaosOn || peak > 0.5 ? "#fff" : "#888",
                    fontWeight: peak > 0.5 ? "bold" : "normal",
                },
            }],
        });
    }

    resize() {
        this.chart.resize();
    }
}
