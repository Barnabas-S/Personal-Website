/* Homepage figure: the confidence-interval chart for the capstone project.
   It guards on its own root element, so the file is safe to include on any
   page.

   Colours and fonts come from the custom properties in css/style.css
   (--fig-*, --text*, --math, --sans), read once at start-up, so the canvas
   always matches the legend keys and the rest of the page. */
(() => {
    'use strict';

    // The option the chart prices: a European call under Black-Scholes, the
    // same one used by the demo on projects/monte-carlo.html.
    const S0 = 100;
    const K = 90;
    const R = 0.03;
    const T = 1;
    const SIGMA = 0.2;
    const DISCOUNT = Math.exp(-R * T);

    const rootStyle = getComputedStyle(document.documentElement);
    const token = (name, fallback) => rootStyle.getPropertyValue(name).trim() || fallback;

    const INK = {
        dust: token('--text-secondary', '#c3ccc6'),
        ash: token('--text-muted', '#94a59d'),
        grid: token('--fig-grid', '#22332d'),
        axis: token('--fig-axis', '#46625a'),
        plain: token('--fig-plain', '#ede9e0'),
        anti: token('--fig-anti', '#9fd9bf')
    };
    const MATH = token('--math', '"STIX Two Text", Georgia, serif');
    const SANS = token('--sans', '"Fira Sans", system-ui, sans-serif');

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Labels are drawn in the page fonts; the chart draws again once they
    // have loaded.
    const fontsReady = (() => {
        const fonts = document.fonts;
        if (!fonts || !fonts.load) return Promise.resolve();
        const wanted = ['16px ' + MATH, '12px ' + SANS]
            .map((font) => fonts.load(font).catch(() => null));
        return Promise.all(wanted).then(() => fonts.ready).catch(() => null);
    })();

    // ---------- Maths ----------

    function mulberry32(a) {
        return () => {
            a |= 0; a = a + 0x6D2B79F5 | 0;
            let t = Math.imul(a ^ a >>> 15, 1 | a);
            t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
            return ((t ^ t >>> 14) >>> 0) / 4294967296;
        };
    }

    function makeGauss(rng) {
        let spare = null;
        return () => {
            if (spare !== null) {
                const v = spare;
                spare = null;
                return v;
            }
            const u1 = 1 - rng();
            const u2 = rng();
            const mag = Math.sqrt(-2 * Math.log(u1));
            spare = mag * Math.sin(2 * Math.PI * u2);
            return mag * Math.cos(2 * Math.PI * u2);
        };
    }

    function sizeCanvas(canvas, w, h, maxRatio = 2) {
        const dpr = Math.min(maxRatio, window.devicePixelRatio || 1);
        canvas.width = Math.max(1, Math.round(w * dpr));
        canvas.height = Math.max(1, Math.round(h * dpr));
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        return ctx;
    }

    const easeOut = (t) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

    // ---------- Capstone chart: confidence-interval half-width ----------
    // Plain Monte Carlo against antithetic variates on log-log axes. Both
    // half-widths fall like 1/sqrt(n), a slope of -1/2; antithetic pairs
    // lower the constant. The seed is fixed, so the figure, its caption and
    // its table agree on every visit. The lines draw themselves from left to
    // right the first time the chart comes into view.

    // The chart's 40,000 payoff evaluations wait until the page is idle.
    const hwFigure = document.getElementById('halfwidth');
    if (hwFigure) {
        const later = window.requestIdleCallback
            ? (fn) => window.requestIdleCallback(fn, { timeout: 1000 })
            : (fn) => setTimeout(fn, 300);
        later(() => initHalfWidth(hwFigure));
    }

    function initHalfWidth(fig) {
        const wrap = fig.querySelector('.hw-plot');
        const canvas = wrap.querySelector('canvas');
        const tableBody = fig.querySelector('[data-hw="rows"]');

        const SEED = 1200872804;
        const N = 20000;                       // payoff evaluations per estimator
        const TABLE_AT = [100, 1000, 10000, 20000];
        const DRAW_MS = 1100;
        const CHECKS = [];
        for (let i = 0; i < 70; i++) {
            let c = Math.round(100 * Math.pow(N / 100, i / 69));
            c += c % 2;                        // antithetic pairs need an even budget
            if (!CHECKS.includes(c)) CHECKS.push(c);
        }

        function payoff(z) {
            const end = S0 * Math.exp((R - SIGMA * SIGMA / 2) * T + SIGMA * Math.sqrt(T) * z);
            return DISCOUNT * Math.max(end - K, 0);
        }

        // Welford's running mean and variance, one per estimator.
        function accumulator() {
            let k = 0;
            let mean = 0;
            let m2 = 0;
            return {
                add(x) {
                    k++;
                    const d = x - mean;
                    mean += d / k;
                    m2 += d * (x - mean);
                },
                half() {
                    return k > 1 ? 1.96 * Math.sqrt(m2 / (k - 1) / k) : NaN;
                }
            };
        }

        // The same budget for both: a plain draw costs one payoff evaluation,
        // an antithetic pair costs two.
        const series = [];
        const table = [];
        {
            const gauss = makeGauss(mulberry32(SEED));
            const plain = accumulator();
            const anti = accumulator();
            let c = 0;
            for (let i = 1; i <= N; i++) {
                plain.add(payoff(gauss()));
                if (i % 2 === 0) {
                    const z = gauss();
                    anti.add((payoff(z) + payoff(-z)) / 2);
                }
                if (i === CHECKS[c]) {
                    series.push({ n: i, plain: plain.half(), anti: anti.half() });
                    c++;
                }
                if (TABLE_AT.includes(i)) table.push({ n: i, plain: plain.half(), anti: anti.half() });
            }
        }

        if (tableBody) {
            tableBody.replaceChildren(...table.map((row) => {
                const tr = document.createElement('tr');
                const th = document.createElement('th');
                th.scope = 'row';
                th.textContent = row.n.toLocaleString('en-US');
                tr.append(th);
                [row.plain.toFixed(3), row.anti.toFixed(3), (row.anti / row.plain).toFixed(2)].forEach((text) => {
                    const td = document.createElement('td');
                    td.textContent = text;
                    tr.append(td);
                });
                return tr;
            }));
        }

        let lo = Infinity;
        let hi = 0;
        series.forEach((e) => {
            lo = Math.min(lo, e.anti);
            hi = Math.max(hi, e.plain);
        });
        const Y_LO = Math.min(0.1, lo / 1.25);
        const Y_HI = Math.max(4, hi * 1.1);
        const Y_TICKS = [0.1, 0.2, 0.5, 1, 2, 5].filter((t) => t >= Y_LO && t <= Y_HI);

        let progress = reduceMotion ? 1 : 0;   // how much of each line is drawn

        function draw() {
            const w = wrap.clientWidth;
            const h = wrap.clientHeight;
            if (!w || !h) return;
            const ctx = sizeCanvas(canvas, w, h);
            // Room to name each line at its end. At the same width the legend
            // above the plot steps aside (a container query in style.css).
            const labelled = w >= 420;
            const M = { top: 26, right: labelled ? 80 : 12, bottom: 46, left: 36 };
            const nLo = Math.log10(CHECKS[0]);
            const nHi = Math.log10(N);
            const yLo = Math.log10(Y_LO);
            const yHi = Math.log10(Y_HI);
            const xs = (v) => M.left + ((Math.log10(v) - nLo) / (nHi - nLo)) * (w - M.left - M.right);
            const ys = (v) => M.top + (1 - (Math.log10(v) - yLo) / (yHi - yLo)) * (h - M.top - M.bottom);

            ctx.clearRect(0, 0, w, h);
            ctx.font = '12px ' + SANS;
            ctx.lineWidth = 1;

            // The y-axis names its quantity above its top end, as the x-axis
            // names its own below its right end.
            ctx.fillStyle = INK.ash;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            ctx.fillText('95% CI half-width', 0, 2);

            // Gridlines at round half-widths, on a log scale.
            Y_TICKS.forEach((t) => {
                const y = Math.round(ys(t)) + 0.5;
                ctx.strokeStyle = INK.grid;
                ctx.beginPath();
                ctx.moveTo(M.left, y);
                ctx.lineTo(w - M.right, y);
                ctx.stroke();
                ctx.fillStyle = INK.ash;
                ctx.textAlign = 'right';
                ctx.textBaseline = 'middle';
                ctx.fillText(String(t), M.left - 8, y);
            });

            ctx.strokeStyle = INK.axis;
            ctx.beginPath();
            ctx.moveTo(M.left, h - M.bottom + 0.5);
            ctx.lineTo(w - M.right, h - M.bottom + 0.5);
            ctx.stroke();

            // Each count is centred on its own decade, except the first, which
            // starts at the axis' left end.
            ctx.fillStyle = INK.ash;
            ctx.textBaseline = 'top';
            [[100, '100'], [1000, '1,000'], [10000, '10,000']].forEach(([v, text], i) => {
                ctx.textAlign = i === 0 ? 'left' : 'center';
                ctx.fillText(text, xs(v), h - M.bottom + 8);
            });
            ctx.textAlign = 'right';
            ctx.fillText('Payoff samples', w - M.right, h - M.bottom + 26);

            // Slope triangle: one decade across, half a decade down. It appears
            // once the lines have passed it.
            const shown = Math.min(1, Math.max(0, (progress - 0.55) / 0.3));
            if (shown > 0) {
                const ax = Math.round(xs(300)) + 0.5;
                const bx = Math.round(xs(3000)) + 0.5;
                const by = Math.round(ys(0.15)) + 0.5;
                const ay = Math.round(ys(0.15 * Math.sqrt(10))) + 0.5;
                ctx.globalAlpha = shown;
                ctx.strokeStyle = INK.ash;      // the caption points to it: 3:1 or better
                ctx.beginPath();
                ctx.moveTo(ax, ay);
                ctx.lineTo(ax, by);
                ctx.lineTo(bx, by);
                ctx.closePath();
                ctx.stroke();
                ctx.fillStyle = INK.ash;
                ctx.font = '14px ' + MATH;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'top';
                ctx.fillText('1', (ax + bx) / 2, by + 3);
                ctx.textAlign = 'right';
                ctx.textBaseline = 'middle';
                ctx.fillText('½', ax - 5, (ay + by) / 2);
                ctx.globalAlpha = 1;
            }

            // Both lines grow together along the samples axis.
            const reach = nLo + (nHi - nLo) * progress;
            ctx.lineWidth = 2.5;
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            [['plain', INK.plain], ['anti', INK.anti]].forEach(([key, color]) => {
                ctx.strokeStyle = color;
                ctx.beginPath();
                for (let i = 0; i < series.length; i++) {
                    const e = series[i];
                    if (Math.log10(e.n) > reach) {
                        // Finish exactly at the reach, partway to the next point.
                        const prev = series[i - 1];
                        if (prev) {
                            const f = (reach - Math.log10(prev.n)) / (Math.log10(e.n) - Math.log10(prev.n));
                            const x = xs(prev.n) + (xs(e.n) - xs(prev.n)) * f;
                            const y = ys(prev[key]) + (ys(e[key]) - ys(prev[key])) * f;
                            ctx.lineTo(x, y);
                        }
                        break;
                    }
                    if (i === 0) ctx.moveTo(xs(e.n), ys(e[key]));
                    else ctx.lineTo(xs(e.n), ys(e[key]));
                }
                ctx.stroke();
            });

            if (labelled && progress >= 1) {
                const last = series[series.length - 1];
                ctx.font = '12px ' + SANS;
                ctx.fillStyle = INK.dust;
                ctx.textAlign = 'left';
                ctx.textBaseline = 'middle';
                ctx.fillText('Plain', xs(last.n) + 8, ys(last.plain));
                ctx.fillText('Antithetic', xs(last.n) + 8, ys(last.anti));
            }
        }

        function play() {
            const begin = performance.now();
            const step = (now) => {
                progress = easeOut((now - begin) / DRAW_MS);
                draw();
                if (progress < 1) requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
        }

        draw();
        fontsReady.then(draw);
        if ('ResizeObserver' in window) new ResizeObserver(draw).observe(wrap);
        if (!reduceMotion && 'IntersectionObserver' in window) {
            const io = new IntersectionObserver(([entry]) => {
                if (!entry.isIntersecting) return;
                io.disconnect();
                play();
            }, { threshold: 0.45 });
            io.observe(wrap);
        } else {
            progress = 1;
            draw();
        }
    }
})();
