// A symmetric branching board. Each peg sends a ball left or right with
// equal probability. Ball timing and other entries never affect its path.
const Pyramid = (() => {
    const scores = [50, 15, 7, 4, 2, 1, 0.5, 1, 2, 4, 7, 15, 50];
    const colors = ['#ff2657', '#ff4b38', '#ff7628', '#ff9c19', '#ffb913', '#ffcf25', '#ffe047'];
    const bases = ['#aa0c36', '#b72117', '#b43809', '#bd5100', '#be7000', '#c58c00', '#cc9c0d'];
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const slots = scores.map(() => ({count: 0, landedAt: -Infinity}));
    const rows = scores.length - 1;
    const spacing = 54;
    const center = 400;
    const slotX = index => center + (index - rows / 2) * spacing;
    const pegs = Array.from({length: rows}, (_, row) =>
        Array.from({length: row + 3}, (_, col) => ({
            position: {x: center + (col - 1 - row / 2) * spacing, y: 92 + row * 46},
            pegData: {}
        }))
    );

    function resetSlots() {
        for (const slot of slots) {
            slot.count = 0;
            slot.landedAt = -Infinity;
        }
    }

    function stage(entries) {
        resetSlots();
        entries.forEach((entry, i) => {
            entry.body = {
                position: {x: center, y: 28},
                progress: -Math.min(i * 0.62, i * 18 / entries.length),
                row: -1,
                rights: 0,
                hidden: i > 0
            };
        });
    }

    function step(entries, settings, hit, land) {
        let done = true;
        for (const entry of entries) {
            const ball = entry.body;
            if (!ball || ball.hasFinished) continue;
            ball.progress += Math.sqrt(settings.gravityMultiplier / 0.6) / 16;
            if (ball.progress >= rows + 1) {
                ball.score = scores[ball.rights];
                ball.hasFinished = true;
                ball.position = {x: slotX(ball.rights), y: 619};
                const slot = slots[ball.rights];
                slot.count++;
                slot.landedAt = performance.now();
                land(ball.score);
                continue;
            }
            done = false;
            if (ball.progress < 0) continue;
            ball.hidden = false;
            if (ball.progress < 1) {
                ball.position.y = 28 + 48 * ball.progress ** 2;
                continue;
            }
            const row = Math.floor(ball.progress) - 1;
            if (row !== ball.row) {
                ball.row = row;
                const peg = pegs[row][ball.rights + 1];
                hit(peg, entry.owner.color);
                ball.origin = peg.position;
                ball.direction = Math.random() < 0.5 ? -1 : 1;
                if (ball.direction > 0) ball.rights++;
            }
            const t = ball.progress - row - 1;
            const fall = row === rows - 1 ? 45 : 46;
            ball.position.x = ball.origin.x + ball.direction * spacing / 2 * t;
            ball.position.y = ball.origin.y - 16 + fall * t -
                (54 + 80 * settings.bounciness) * t * (1 - t);
        }
        if (!done) return null;
        // One draw entry per player. Keep their best ball for the board highlight.
        const totals = new Map();
        for (const {owner, body} of entries) {
            totals.set(owner, (totals.get(owner) || 0) + body.score);
            if (!owner.body || body.score > owner.body.score) owner.body = body;
        }
        const eligible = Array.from(totals.keys());
        if (settings.scoring === 'cumulative') {
            for (const player of eligible) player.body.score = totals.get(player);
        }
        const best = eligible.reduce((max, p) => Math.max(max, p.body.score), 0);
        const leaders = eligible.filter(p => p.body.score === best);
        const winner = leaders[Math.floor(Math.random() * leaders.length)];
        winner.body.tied = leaders.length > 1;
        return winner;
    }

    function pressOffset(ms) {
        if (ms >= 300 || reducedMotion.matches) return 0;
        if (ms < 65) return 11 * (1 - (1 - ms / 65) ** 2);
        // Spring past the resting position once, then settle.
        const t = (ms - 65) / 235;
        return 11 * Math.cos(t * Math.PI * 1.5) * (1 - t) ** 2;
    }

    function draw(ctx, winner) {
        const now = performance.now();
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '800 17px system-ui, sans-serif';
        scores.forEach((score, i) => {
            const x = slotX(i);
            const selected = winner?.rights === i;
            const {count, landedAt} = slots[i];
            const elapsed = now - landedAt;
            const flash = Math.max(0, 1 - elapsed / 270);
            const offset = pressOffset(elapsed);
            const shade = Math.min(i, rows - i);
            ctx.save();
            ctx.globalAlpha = winner && !selected ? 0.55 + flash * 0.45 : 1;
            ctx.fillStyle = bases[shade];
            ctx.shadowColor = selected ? '#fff' : colors[shade];
            ctx.shadowBlur = selected ? 14 : flash * 18;
            ctx.beginPath();
            ctx.roundRect(x - 25, 644 + offset * 0.6, 50, 39, 7);
            ctx.fill();
            ctx.shadowColor = 'transparent';
            ctx.translate(0, offset);
            ctx.fillStyle = colors[shade];
            ctx.beginPath();
            ctx.roundRect(x - 25, 638, 50, 39, 7);
            ctx.fill();
            if (flash > 0) {
                ctx.fillStyle = 'rgba(255,255,255,' + flash * 0.55 + ')';
                ctx.fill();
            }
            if (selected) {
                ctx.strokeStyle = 'white';
                ctx.lineWidth = 3;
                ctx.stroke();
            }
            ctx.fillStyle = '#201521';
            ctx.fillText(score + '×', x, 658);
            ctx.restore();
            if (count && !selected) {
                ctx.fillStyle = '#fff';
                ctx.fillText(count, x, 619);
            }
        });
        ctx.restore();
    }

    return {pegs: pegs.flat(), stage, step, draw, resetSlots};
})();
