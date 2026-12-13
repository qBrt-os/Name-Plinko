// A symmetric branching board. Each peg sends a ball left or right with
// equal probability. Ball timing and other entries never affect its path.
const Pyramid = (() => {
    const scores = [50, 15, 7, 4, 2, 1, 0.5, 1, 2, 4, 7, 15, 50];
    const colors = ['#ff2657', '#ff4b38', '#ff7628', '#ff9c19', '#ffb913', '#ffcf25', '#ffe047'];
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

    function stage(entries) {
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

    function step(entries, settings, hit) {
        let done = true;
        for (const entry of entries) {
            const ball = entry.body;
            if (!ball || ball.hasFinished) continue;
            ball.progress += Math.sqrt(settings.gravityMultiplier / 0.6) / 16;
            if (ball.progress >= rows + 1) {
                ball.score = scores[ball.rights];
                ball.hasFinished = true;
                ball.position = {x: slotX(ball.rights), y: 619};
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
            const fall = row === rows - 1 ? 37 : 46;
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

    function draw(ctx, entries, winner) {
        const counts = scores.map(() => 0);
        for (const p of entries) {
            if (p.body?.hasFinished) counts[p.body.rights]++;
        }
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '800 17px system-ui, sans-serif';
        scores.forEach((score, i) => {
            const x = slotX(i);
            const selected = winner?.rights === i;
            ctx.fillStyle = colors[Math.min(i, rows - i)];
            ctx.globalAlpha = winner && !selected ? 0.5 : 1;
            ctx.shadowColor = selected ? '#fff' : '#0008';
            ctx.shadowBlur = selected ? 14 : 0;
            ctx.shadowOffsetY = selected ? 0 : 5;
            ctx.beginPath();
            ctx.roundRect(x - 25, 638, 50, 39, 7);
            ctx.fill();
            ctx.shadowColor = 'transparent';
            if (selected) {
                ctx.strokeStyle = 'white';
                ctx.lineWidth = 3;
                ctx.stroke();
            }
            ctx.fillStyle = '#201521';
            ctx.fillText(score + '×', x, 658);
            if (counts[i] && !selected) {
                ctx.fillStyle = '#fff';
                ctx.fillText(counts[i], x, 619);
            }
        });
        ctx.restore();
    }

    return {pegs: pegs.flat(), stage, step, draw};
})();
