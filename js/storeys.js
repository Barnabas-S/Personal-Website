/* The HDB storey chart: median resale price against storey, one line per
   flat type, each named at its end. Every value comes from the
   table[data-storeys] in the same figure (the "Show the numbers" table), so
   the chart and its table cannot disagree. Drawn as SVG, redrawn when its
   box changes size, and still: nothing in it moves. Pointing at (or
   tapping) a point names it underneath the chart. */
(() => {
    'use strict';

    const figures = document.querySelectorAll('.storeys');
    if (!figures.length) return;

    const NS = 'http://www.w3.org/2000/svg';
    const rootStyle = getComputedStyle(document.documentElement);
    const token = (name, fallback) => rootStyle.getPropertyValue(name).trim() || fallback;
    const INK = {
        grid: token('--fig-grid', '#22332d'),
        axis: token('--fig-axis', '#46625a'),
        label: token('--text-muted', '#94a59d'),
        text: token('--text', '#ede9e0'),
        from: token('--quiet', '#8a9c94'),
        to: token('--accent', '#9fd9bf'),
        bg: token('--bg', '#13201c')
    };
    const SANS = token('--sans', '"Fira Sans", system-ui, sans-serif');

    // Any CSS colour as [r, g, b], through the canvas's own parser.
    const probe = document.createElement('canvas').getContext('2d');
    function rgb(color) {
        probe.fillStyle = '#000';
        probe.fillStyle = color;
        const v = probe.fillStyle;
        if (v[0] === '#') return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16));
        return v.match(/[\d.]+/g).slice(0, 3).map(Number);
    }
    function mix(a, b, t) {
        const p = rgb(a);
        const q = rgb(b);
        return 'rgb(' + p.map((v, i) => Math.round(v + (q[i] - v) * t)).join(', ') + ')';
    }

    const money = (v) => '$' + Math.round(v).toLocaleString('en-US');
    const short = (v) => v >= 1e6
        ? '$' + (v / 1e6).toFixed(v % 1e6 ? 1 : 0) + 'M'
        : '$' + Math.round(v / 1000) + 'k';

    function el(name, attrs, parent) {
        const node = document.createElementNS(NS, name);
        Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
        if (parent) parent.append(node);
        return node;
    }

    function read(table) {
        const types = Array.from(table.tHead.rows[0].cells).slice(1).map((c) => c.textContent.trim());
        const bands = Array.from(table.tBodies[0].rows).map((row) => {
            const name = row.cells[0].textContent.trim();
            const [lo, hi] = name.split(/[–-]/).map(Number);
            return {
                name,
                mid: (lo + hi) / 2,
                cells: Array.from(row.cells).slice(1).map((c) => {
                    const v = Number(c.textContent.replace(/[^\d.]/g, ''));
                    return v ? { value: v, n: Number(c.dataset.n) || 0 } : null;
                })
            };
        });
        return types.map((type, t) => ({
            type,
            color: mix(INK.from, INK.to, types.length > 1 ? t / (types.length - 1) : 1),
            points: bands
                .filter((b) => b.cells[t])
                .map((b) => ({ x: b.mid, band: b.name, value: b.cells[t].value, n: b.cells[t].n }))
        }));
    }

    function init(fig) {
        const table = fig.querySelector('table[data-storeys]');
        const plot = fig.querySelector('.storeys-plot');
        const readout = fig.querySelector('.storeys-readout');
        if (!table || !plot) return;
        const series = read(table);
        const all = series.flatMap((s) => s.points);
        const xMax = Math.ceil(Math.max(...all.map((p) => p.x)) / 10) * 10;
        const yMax = Math.ceil(Math.max(...all.map((p) => p.value)) / 2e5) * 2e5;
        const yMin = Math.floor(Math.min(...all.map((p) => p.value)) / 2e5) * 2e5;

        let svg = null;
        let current = null;

        function name(point, s) {
            if (!readout) return;
            readout.textContent = point
                ? `${s.type}, storeys ${point.band}: ${money(point.value)}, from ${point.n.toLocaleString('en-US')} sales`
                : '';
        }

        function draw() {
            const w = plot.clientWidth;
            const h = plot.clientHeight;
            if (!w || !h) return;
            const narrow = w < 480;
            const M = { top: 12, right: narrow ? 62 : 78, bottom: 44, left: narrow ? 44 : 52 };
            const xs = (x) => M.left + (x / xMax) * (w - M.left - M.right);
            const ys = (v) => M.top + (1 - (v - yMin) / (yMax - yMin)) * (h - M.top - M.bottom);

            if (svg) svg.remove();
            svg = el('svg', {
                width: w, height: h, viewBox: `0 0 ${w} ${h}`,
                'aria-hidden': 'true', 'font-family': SANS
            });

            // Gridlines at round prices; the axis is the lowest of them.
            for (let v = yMin; v <= yMax + 1; v += 2e5) {
                const y = Math.round(ys(v)) + 0.5;
                el('line', {
                    x1: M.left, x2: w - M.right, y1: y, y2: y,
                    stroke: v === yMin ? INK.axis : INK.grid
                }, svg);
                const t = el('text', {
                    x: M.left - 8, y, fill: INK.label, 'font-size': 12,
                    'text-anchor': 'end', 'dominant-baseline': 'middle'
                }, svg);
                t.textContent = short(v);
            }

            // Storeys every ten floors, and the axis named under its right end,
            // as on the capstone chart.
            const yAxis = h - M.bottom;
            for (let x = 10; x <= xMax; x += 10) {
                const t = el('text', {
                    x: xs(x), y: yAxis + 18, fill: INK.label, 'font-size': 12,
                    'text-anchor': 'middle'
                }, svg);
                t.textContent = String(x);
            }
            const title = el('text', {
                x: w - M.right, y: yAxis + 36, fill: INK.label, 'font-size': 12,
                'text-anchor': 'end'
            }, svg);
            title.textContent = 'Storey';

            // Lines first, then the points over every line, then the names.
            series.forEach((s) => {
                el('polyline', {
                    points: s.points.map((p) => `${xs(p.x).toFixed(1)},${ys(p.value).toFixed(1)}`).join(' '),
                    fill: 'none', stroke: s.color, 'stroke-width': 2,
                    'stroke-linejoin': 'round', 'stroke-linecap': 'round'
                }, svg);
            });

            series.forEach((s) => {
                s.points.forEach((p) => {
                    const g = el('g', { class: 'pt' }, svg);
                    el('circle', { cx: xs(p.x), cy: ys(p.value), r: 3, fill: s.color }, g);
                    // A larger, invisible target for a finger or a pointer.
                    const hit = el('circle', {
                        cx: xs(p.x), cy: ys(p.value), r: narrow ? 9 : 7,
                        fill: 'transparent'
                    }, g);
                    hit.addEventListener('pointerenter', () => {
                        if (current) current.classList.remove('is-on');
                        current = g;
                        g.classList.add('is-on');
                        name(p, s);
                    });
                });
            });

            // Each line's name at its last point; a name that would collide
            // with one already placed moves down until it clears.
            const placed = [];
            series
                .map((s) => ({ s, end: s.points[s.points.length - 1] }))
                .sort((a, b) => b.end.value - a.end.value)
                .forEach(({ s, end }) => {
                    let y = ys(end.value);
                    const x = xs(end.x) + 8;
                    placed.forEach((q) => {
                        if (Math.abs(q.x - x) < 80 && Math.abs(q.y - y) < 15) y = q.y + 15;
                    });
                    placed.push({ x, y });
                    const t = el('text', {
                        x, y, fill: s.color, 'font-size': 12, 'font-weight': 500,
                        'dominant-baseline': 'middle', stroke: INK.bg, 'stroke-width': 4,
                        'paint-order': 'stroke'
                    }, svg);
                    t.textContent = s.type;
                });

            plot.append(svg);
        }

        plot.addEventListener('pointerleave', (e) => {
            if (e.pointerType !== 'mouse') return;
            if (current) current.classList.remove('is-on');
            current = null;
            name(null);
        });

        draw();
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw);
        if ('ResizeObserver' in window) {
            let lastW = 0;
            new ResizeObserver(() => {
                if (plot.clientWidth === lastW) return;
                lastW = plot.clientWidth;
                draw();
            }).observe(plot);
        }
    }

    figures.forEach(init);
})();
