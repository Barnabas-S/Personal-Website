(() => {
    'use strict';

    const demo = document.getElementById('mc-demo');
    if (!demo) return;

    // Model parameters (European call under Black-Scholes)
    const S0 = 100;
    const K = 90;
    const r = 0.03;
    const T = 1;

    const N_DRAWS = 20000;
    const N_PATHS = 60;
    const N_STEPS = 120;

    // Colours and fonts come from the custom properties in css/style.css, the
    // same tokens the .mc-key--* swatches in css/monte-carlo-demo.css use, so
    // the legend always matches what is drawn. One colour map for every
    // mathematical figure on the site:
    //   itm   paths that end in the money (they pay out)   --fig-itm
    //   otm   paths that expire worthless                  --fig-otm
    //   plain plain Monte Carlo                            --fig-plain
    //   anti  antithetic variates                          --fig-anti
    //   exact Black-Scholes exact price and the strike,
    //         always drawn dashed                          --fig-exact
    const rootStyle = getComputedStyle(document.documentElement);
    const token = (name, fallback) => rootStyle.getPropertyValue(name).trim() || fallback;
    const COLOR = {
        itm: token('--fig-itm', '#9fd9bf'),
        otm: token('--fig-otm', '#e3a79b'),
        plain: token('--fig-plain', '#ede9e0'),
        anti: token('--fig-anti', '#9fd9bf'),
        exact: token('--fig-exact', '#c3ccc6'),
        grid: token('--fig-grid', '#22332d'),
        axis: token('--fig-axis', '#46625a'),
        label: token('--text-muted', '#94a59d'),
        bg: token('--surface', '#1a2a25')
    };
    const SANS = token('--sans', '"Fira Sans", system-ui, sans-serif');
    const MATH = token('--math', '"STIX Two Text", Georgia, serif');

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

    function normCdf(x) {
        const t = 1 / (1 + 0.2316419 * Math.abs(x));
        const d = 0.3989422804014327 * Math.exp(-x * x / 2);
        const p = d * t * (0.319381530 + t * (-0.356563782 +
            t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
        return x > 0 ? 1 - p : p;
    }

    function bsCall(sigma) {
        const d1 = (Math.log(S0 / K) + (r + sigma * sigma / 2) * T) / (sigma * Math.sqrt(T));
        const d2 = d1 - sigma * Math.sqrt(T);
        return S0 * normCdf(d1) - K * Math.exp(-r * T) * normCdf(d2);
    }

    function discountedPayoff(z, sigma) {
        const st = S0 * Math.exp((r - sigma * sigma / 2) * T + sigma * Math.sqrt(T) * z);
        return Math.exp(-r * T) * Math.max(st - K, 0);
    }

    // Log-spaced checkpoints (even, so plain and antithetic budgets match)
    const CHECKPOINTS = (() => {
        const out = [];
        const k = 80;
        for (let i = 0; i < k; i++) {
            let n = Math.round(100 * Math.pow(N_DRAWS / 100, i / (k - 1)));
            n += n % 2;
            if (!out.includes(n)) out.push(n);
        }
        return out;
    })();

    function simulate(sigma, seed) {
        const rng = mulberry32(seed);
        const gauss = makeGauss(rng);

        // Sample paths for the first chart
        const dt = T / N_STEPS;
        const drift = (r - sigma * sigma / 2) * dt;
        const vol = sigma * Math.sqrt(dt);
        const paths = [];
        for (let p = 0; p < N_PATHS; p++) {
            const path = new Float64Array(N_STEPS + 1);
            path[0] = S0;
            for (let s = 1; s <= N_STEPS; s++) {
                path[s] = path[s - 1] * Math.exp(drift + vol * gauss());
            }
            paths.push(path);
        }

        // Convergence experiment: plain MC vs antithetic variates,
        // both measured in total payoff evaluations.
        let sumP = 0, sumP2 = 0;
        let sumA = 0, sumA2 = 0, pairs = 0;
        const est = [];
        let ci = 0;
        for (let i = 1; i <= N_DRAWS; i++) {
            const y = discountedPayoff(gauss(), sigma);
            sumP += y;
            sumP2 += y * y;
            if (i % 2 === 0) {
                const z = gauss();
                const v = (discountedPayoff(z, sigma) + discountedPayoff(-z, sigma)) / 2;
                pairs++;
                sumA += v;
                sumA2 += v * v;
            }
            if (ci < CHECKPOINTS.length && i === CHECKPOINTS[ci]) {
                est.push({ n: i, plain: sumP / i, anti: sumA / pairs });
                ci++;
            }
        }

        const meanP = sumP / N_DRAWS;
        const varP = (sumP2 - N_DRAWS * meanP * meanP) / (N_DRAWS - 1);
        const meanA = sumA / pairs;
        const varA = (sumA2 - pairs * meanA * meanA) / (pairs - 1);
        const seP = Math.sqrt(varP / N_DRAWS);
        const seA = Math.sqrt(varA / pairs);

        return {
            sigma,
            paths,
            est,
            bs: bsCall(sigma),
            plain: { mean: meanP, se: seP },
            anti: { mean: meanA, se: seA },
            vrf: (varP / N_DRAWS) / (varA / pairs)
        };
    }

    // ---- Chart plumbing ----

    const M = { top: 10, right: 14, bottom: 26, left: 46 };

    // Sized from the layout box, which no transform can distort.
    function setupCanvas(canvas) {
        const w = canvas.parentElement.clientWidth;
        const h = canvas.parentElement.clientHeight;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        canvas.width = Math.max(1, Math.round(w * dpr));
        canvas.height = Math.max(1, Math.round(h * dpr));
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        return { ctx, w, h };
    }

    function niceTicks(lo, hi, count) {
        const span = hi - lo;
        const step = Math.pow(10, Math.floor(Math.log10(span / count)));
        const err = span / count / step;
        const mult = err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1;
        const s = step * mult;
        const ticks = [];
        for (let v = Math.ceil(lo / s) * s; v <= hi + s * 1e-9; v += s) {
            ticks.push(Math.round(v * 1e6) / 1e6);
        }
        return ticks;
    }

    function drawFrame(ctx, w, h, yTicks, yScale, fmt) {
        ctx.clearRect(0, 0, w, h);
        ctx.font = '11px ' + SANS;
        ctx.fillStyle = COLOR.label;
        ctx.strokeStyle = COLOR.grid;
        ctx.lineWidth = 1;
        yTicks.forEach((t) => {
            const y = Math.round(yScale(t)) + 0.5;
            ctx.beginPath();
            ctx.moveTo(M.left, y);
            ctx.lineTo(w - M.right, y);
            ctx.stroke();
            ctx.textAlign = 'right';
            ctx.textBaseline = 'middle';
            ctx.fillText(fmt(t), M.left - 8, y);
        });
        ctx.strokeStyle = COLOR.axis;
        ctx.beginPath();
        ctx.moveTo(M.left + 0.5, M.top);
        ctx.lineTo(M.left + 0.5, h - M.bottom + 0.5);
        ctx.lineTo(w - M.right, h - M.bottom + 0.5);
        ctx.stroke();
    }

    function drawXTick(ctx, x, h, label) {
        ctx.font = '11px ' + SANS;
        ctx.fillStyle = COLOR.label;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(label, x, h - M.bottom + 7);
    }

    function dashedLine(ctx, x0, x1, y, color) {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(x0, y + 0.5);
        ctx.lineTo(x1, y + 0.5);
        ctx.stroke();
        ctx.restore();
    }

    // "Strike K = 90", with K set as a mathematical variable, right-aligned
    // at x and haloed in the panel colour so it stays legible over paths.
    function strikeLabel(ctx, x, y) {
        const parts = [
            ['Strike ', '11px ' + SANS],
            ['K', 'italic 13px ' + MATH],
            ['\u2009=\u2009' + K, '13px ' + MATH]
        ];
        let width = 0;
        parts.forEach(([text, font]) => {
            ctx.font = font;
            width += ctx.measureText(text).width;
        });
        let cx = x - width;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.lineJoin = 'round';
        parts.forEach(([text, font]) => {
            ctx.font = font;
            ctx.strokeStyle = COLOR.bg;
            ctx.lineWidth = 3;
            ctx.strokeText(text, cx, y);
            ctx.fillStyle = COLOR.label;
            ctx.fillText(text, cx, y);
            cx += ctx.measureText(text).width;
        });
    }

    // ---- Paths chart ----

    const pathsWrap = document.getElementById('mc-paths-wrap');
    const pathsLive = document.getElementById('mc-paths-live');
    const pathsCanvas = document.getElementById('mc-paths');
    const pathsTip = pathsWrap.querySelector('.mc-tip');
    const pathsHair = pathsWrap.querySelector('.mc-crosshair');
    let pathsGeom = null;

    function drawPaths(sim) {
        const { ctx, w, h } = setupCanvas(pathsCanvas);
        let lo = Infinity, hi = -Infinity;
        sim.paths.forEach((p) => {
            for (let i = 0; i <= N_STEPS; i++) {
                if (p[i] < lo) lo = p[i];
                if (p[i] > hi) hi = p[i];
            }
        });
        lo = Math.min(lo, K) - 5;
        hi = Math.max(hi, K) + 5;
        const xs = (i) => M.left + (i / N_STEPS) * (w - M.left - M.right);
        const ys = (v) => M.top + (1 - (v - lo) / (hi - lo)) * (h - M.top - M.bottom);
        const yTicks = niceTicks(lo, hi, 5);
        drawFrame(ctx, w, h, yTicks, ys, (t) => String(Math.round(t)));

        for (let m = 0; m <= 12; m += 3) {
            drawXTick(ctx, xs((m / 12) * N_STEPS), h, m === 0 ? '0' : m + ' mo');
        }

        ctx.lineWidth = 1.25;
        ctx.lineJoin = 'round';
        // Worthless paths first, so the paths that pay out sit on top
        [false, true].forEach((itm) => {
            ctx.strokeStyle = itm ? COLOR.itm : COLOR.otm;
            ctx.globalAlpha = itm ? 0.45 : 0.4;
            sim.paths.forEach((p) => {
                if ((p[N_STEPS] > K) !== itm) return;
                ctx.beginPath();
                ctx.moveTo(xs(0), ys(p[0]));
                for (let i = 1; i <= N_STEPS; i++) ctx.lineTo(xs(i), ys(p[i]));
                ctx.stroke();
            });
        });
        ctx.globalAlpha = 1;

        dashedLine(ctx, M.left, w - M.right, Math.round(ys(K)), COLOR.exact);
        strikeLabel(ctx, w - M.right, ys(K) - 5);

        pathsGeom = { w, h, xs, ys };
    }

    function pathsStats(step) {
        const vals = current.paths.map((p) => p[step]).sort((a, b) => a - b);
        const q = (f) => vals[Math.min(vals.length - 1, Math.round(f * (vals.length - 1)))];
        const above = vals.filter((v) => v > K).length;
        return { med: q(0.5), p10: q(0.1), p90: q(0.9), pct: Math.round(100 * above / vals.length) };
    }

    // Shows the reading at one time step, and returns it as a sentence for
    // the live region (read out on keyboard moves only).
    function showPathsTip(step) {
        const g = pathsGeom;
        const s = pathsStats(step);
        const month = ((step / N_STEPS) * 12).toFixed(1);
        const x = g.xs(step);
        // Celadon marks paths that end above the strike, so the key belongs
        // only to the count at expiry; earlier counts are of where paths are.
        const atExpiry = step === N_STEPS;
        const share = atExpiry ? 'of paths pay out' : 'of paths above the strike';
        pathsHair.style.display = 'block';
        pathsHair.style.left = x + 'px';
        pathsHair.style.height = (g.h - M.bottom) + 'px';
        pathsTip.replaceChildren(
            tipHead('Month ' + month),
            tipRow(null, s.med.toFixed(1), 'median price'),
            tipRow(null, s.p10.toFixed(0) + ' to ' + s.p90.toFixed(0), '10th to 90th percentile'),
            tipRow(atExpiry ? 'mc-key--itm' : null, s.pct + '%', share)
        );
        placeTip(pathsTip, pathsWrap, x);
        return 'Month ' + month + ': median price ' + s.med.toFixed(1) +
            ', 10th to 90th percentile ' + s.p10.toFixed(0) + ' to ' + s.p90.toFixed(0) +
            ', ' + s.pct + '% ' + share + '.';
    }

    // ---- Convergence chart ----

    const convWrap = document.getElementById('mc-conv-wrap');
    const convLive = document.getElementById('mc-conv-live');
    const convCanvas = document.getElementById('mc-conv');
    const convTip = convWrap.querySelector('.mc-tip');
    const convHair = convWrap.querySelector('.mc-crosshair');
    let convGeom = null;

    function drawConv(sim) {
        const { ctx, w, h } = setupCanvas(convCanvas);
        let lo = sim.bs, hi = sim.bs;
        sim.est.forEach((e) => {
            lo = Math.min(lo, e.plain, e.anti);
            hi = Math.max(hi, e.plain, e.anti);
        });
        const pad = (hi - lo) * 0.12 + 0.05;
        lo -= pad;
        hi += pad;

        const lgLo = Math.log10(CHECKPOINTS[0]);
        const lgHi = Math.log10(N_DRAWS);
        const xs = (n) => M.left + ((Math.log10(n) - lgLo) / (lgHi - lgLo)) * (w - M.left - M.right);
        const ys = (v) => M.top + (1 - (v - lo) / (hi - lo)) * (h - M.top - M.bottom);
        drawFrame(ctx, w, h, niceTicks(lo, hi, 5), ys, (t) => t.toFixed(1));

        [100, 1000, 10000].forEach((n) => {
            drawXTick(ctx, xs(n), h, n.toLocaleString('en-US'));
        });

        dashedLine(ctx, M.left, w - M.right, Math.round(ys(sim.bs)), COLOR.exact);

        ctx.lineWidth = 2;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        [['plain', COLOR.plain], ['anti', COLOR.anti]].forEach(([key, color]) => {
            ctx.strokeStyle = color;
            ctx.beginPath();
            sim.est.forEach((e, i) => {
                const x = xs(e.n);
                const y = ys(e[key]);
                if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            });
            ctx.stroke();
        });

        convGeom = { w, h, xs, ys };
    }

    function showConvTip(idx) {
        const e = current.est[idx];
        const x = convGeom.xs(e.n);
        const samples = e.n.toLocaleString('en-US') + ' payoff samples';
        convHair.style.display = 'block';
        convHair.style.left = x + 'px';
        convHair.style.height = (convGeom.h - M.bottom) + 'px';
        convTip.replaceChildren(
            tipHead(samples),
            tipRow('mc-key--plain', e.plain.toFixed(3), 'plain Monte Carlo'),
            tipRow('mc-key--anti', e.anti.toFixed(3), 'antithetic variates'),
            tipRow('mc-key--exact', current.bs.toFixed(3), 'Black–Scholes exact')
        );
        placeTip(convTip, convWrap, x);
        return samples + ': plain Monte Carlo ' + e.plain.toFixed(3) +
            ', antithetic variates ' + e.anti.toFixed(3) +
            ', Black–Scholes exact ' + current.bs.toFixed(3) + '.';
    }

    // ---- Tooltip helpers ----

    function tipHead(text) {
        const div = document.createElement('div');
        div.className = 'mc-tip-head';
        div.textContent = text;
        return div;
    }

    // keyClass names the series the value belongs to; null leaves the key
    // slot empty so the values still line up.
    function tipRow(keyClass, value, label) {
        const row = document.createElement('div');
        row.className = 'mc-tip-row';
        const key = document.createElement('span');
        key.className = 'mc-key ' + (keyClass || 'mc-key--none');
        const strong = document.createElement('strong');
        strong.textContent = value;
        row.append(key, strong, document.createTextNode(' ' + label));
        return row;
    }

    // Beside the crosshair, flipped to its left near the right edge, and
    // always kept inside the chart, so it never runs off a phone's screen.
    function placeTip(tip, wrap, x) {
        tip.style.display = 'block';
        tip.style.top = '8px';
        const width = tip.offsetWidth;
        const flip = x + 14 + width > wrap.clientWidth;
        const left = flip ? x - width - 14 : x + 14;
        tip.style.left = Math.max(0, Math.min(wrap.clientWidth - width, left)) + 'px';
    }

    function hideTip(wrap) {
        wrap.querySelector('.mc-tip').style.display = 'none';
        wrap.querySelector('.mc-crosshair').style.display = 'none';
    }

    // The charts are images to assistive technology, so a keyboard reading
    // is also written as a sentence into a polite live region beside each.
    function bindHover(wrap, live, indexCount, nearestIdx, show) {
        let focusIdx = -1;
        const quiet = () => {
            focusIdx = -1;
            hideTip(wrap);
            live.textContent = '';
        };
        wrap.addEventListener('pointermove', (ev) => {
            const rect = wrap.getBoundingClientRect();
            show(nearestIdx(ev.clientX - rect.left));
        });
        wrap.addEventListener('pointerleave', () => {
            focusIdx = -1;
            hideTip(wrap);
        });
        wrap.addEventListener('keydown', (ev) => {
            if (ev.key === 'Escape') {
                quiet();
                return;
            }
            if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
            ev.preventDefault();
            const step = ev.key === 'ArrowRight' ? 1 : -1;
            focusIdx = Math.max(0, Math.min(indexCount() - 1,
                (focusIdx < 0 ? Math.floor(indexCount() / 2) : focusIdx) + step));
            live.textContent = show(focusIdx);
        });
        wrap.addEventListener('blur', quiet);
    }

    // ---- Stats row ----

    // The half-width of the 95% confidence interval, written as the homepage
    // writes it: "95% CI ± 0.234".
    function fmtCi(stat) {
        return '95% CI ± ' + (1.96 * stat.se).toFixed(3);
    }

    function renderStats(sim) {
        document.getElementById('mc-stat-bs').textContent = sim.bs.toFixed(3);
        document.getElementById('mc-stat-plain').textContent = sim.plain.mean.toFixed(3);
        document.getElementById('mc-stat-plain-ci').textContent = fmtCi(sim.plain);
        document.getElementById('mc-stat-anti').textContent = sim.anti.mean.toFixed(3);
        document.getElementById('mc-stat-anti-ci').textContent = fmtCi(sim.anti);
        // The multiplication sign is set in the maths font (see .mc-times).
        const times = document.createElement('span');
        times.className = 'mc-times';
        times.textContent = '×';
        document.getElementById('mc-stat-vrf').replaceChildren(sim.vrf.toFixed(1), times);
    }

    // ---- Wiring ----

    let seed = 20260702;
    let current = null;

    function redraw() {
        if (!current) return;
        drawPaths(current);
        drawConv(current);
        hideTip(pathsWrap);
        hideTip(convWrap);
        pathsLive.textContent = '';
        convLive.textContent = '';
    }

    function run() {
        const sigma = Number(sigmaInput.value) / 100;
        sigmaOut.value = sigmaInput.value + '%';
        sigmaInput.setAttribute('aria-valuetext', sigmaInput.value + '%');
        current = simulate(sigma, seed);
        renderStats(current);
        redraw();
    }

    const sigmaInput = document.getElementById('mc-sigma');
    const sigmaOut = document.getElementById('mc-sigma-out');

    // The slider's filled share, for its celadon track (monte-carlo-demo.css).
    function fill() {
        const share = (sigmaInput.value - sigmaInput.min) / (sigmaInput.max - sigmaInput.min);
        sigmaInput.style.setProperty('--p', (share * 100).toFixed(1) + '%');
    }
    fill();

    let raf = null;
    sigmaInput.addEventListener('input', () => {
        fill();
        if (raf) return;
        raf = requestAnimationFrame(() => {
            raf = null;
            run();
        });
    });

    document.getElementById('mc-rerun').addEventListener('click', () => {
        seed = (Math.random() * 0x7fffffff) | 0;
        run();
    });

    bindHover(pathsWrap, pathsLive,
        () => N_STEPS + 1,
        (px) => {
            const g = pathsGeom;
            const f = (px - M.left) / (g.w - M.left - M.right);
            return Math.max(0, Math.min(N_STEPS, Math.round(f * N_STEPS)));
        },
        showPathsTip);

    bindHover(convWrap, convLive,
        () => current.est.length,
        (px) => {
            let best = 0, bestD = Infinity;
            current.est.forEach((e, i) => {
                const d = Math.abs(convGeom.xs(e.n) - px);
                if (d < bestD) { bestD = d; best = i; }
            });
            return best;
        },
        showConvTip);

    if ('ResizeObserver' in window) {
        let first = true;
        new ResizeObserver(() => {
            if (first) { first = false; return; }
            redraw();
        }).observe(demo);
    }

    run();

    // The canvases draw text in the page fonts; draw again once they load.
    if (document.fonts && document.fonts.load) {
        Promise.all(['11px ' + SANS, 'italic 13px ' + MATH, '13px ' + MATH]
            .map((font) => document.fonts.load(font).catch(() => null)))
            .then(() => document.fonts.ready)
            .then(redraw, redraw);
    }
})();
