/*
 * Game analyzer
 *
 * For every guess the player made (except the final, correct one) this ranks
 * the guess against every other item the player could have picked at that
 * point, using "expected remaining candidates" (lower is better).
 *
 * Relies on globals from script.js: allData, guesses, mysteryKey,
 * fieldConfig and feedbackSignature().
 */

const EPSILON = 1e-9;

let analysisCache = null;     // finished result (array of rows), computed once
let analysisPromise = null;   // set while a calculation is running

/* ------------------------------------------------------------------ */
/* Core calculation                                                   */
/* ------------------------------------------------------------------ */

function tick() {
    return new Promise(resolve => setTimeout(resolve, 0));
}

async function analyzeGame(onProgress) {

    const keys = Object.keys(allData);
    const D = keys.length;
    const indexOf = new Map(keys.map((k, i) => [k, i]));

    const mysteryIdx = indexOf.get(mysteryKey);

    // Everything before the final (correct) guess.
    const finalPos = guesses.indexOf(mysteryKey);
    const playerGuesses = (finalPos === -1 ? guesses : guesses.slice(0, finalPos))
        .map(k => indexOf.get(k));

    /*
     * Phase 1: matrix[g][m] = id of the feedback pattern shown if `g` is
     * guessed while `m` is the mystery. Patterns are interned to small ints
     * so later steps only compare numbers. Computed once, reused by all steps.
     */
    const signatureIds = new Map();
    const matrix = new Array(D);
    let lastYield = performance.now();

    for (let g = 0; g < D; g++) {
        const row = new Int32Array(D);
        const guessObj = allData[keys[g]];

        for (let m = 0; m < D; m++) {
            const sig = feedbackSignature(guessObj, allData[keys[m]]);
            let id = signatureIds.get(sig);

            if (id === undefined) {
                id = signatureIds.size;
                signatureIds.set(sig, id);
            }
            row[m] = id;
        }

        matrix[g] = row;

        if (performance.now() - lastYield > 16) {
            onProgress(0.8 * (g / D));
            await tick();
            lastYield = performance.now();
        }
    }

    /*
     * Phase 2: replay the game. For each step, `possible` is the set of
     * items still consistent with all earlier feedback (same result as
     * getPossibleKeys). For every candidate guess c, the feedback it would
     * give for each hypothetical mystery m in `possible` splits the set into
     * groups; a group of size n leaves n items. Expected remaining over all
     * m is therefore sum(n^2) / N.
     */
    let possible = Array.from({ length: D }, (_, i) => i);
    const used = new Set();
    const rows = [];

    for (let step = 0; step < playerGuesses.length; step++) {

        const guessIdx = playerGuesses[step];
        const possibleSet = new Set(possible);
        const N = possible.length;
        const scores = [];

        for (let c = 0; c < D; c++) {

            // The player couldn't pick an item they had already guessed.
            if (used.has(c)) continue;

            const row = matrix[c];
            const counts = new Map();

            for (let i = 0; i < N; i++) {
                const s = row[possible[i]];
                counts.set(s, (counts.get(s) || 0) + 1);
            }

            let sumSquares = 0;
            for (const n of counts.values()) sumSquares += n * n;

            scores.push({
                idx: c,
                expected: sumSquares / N,
                isPossible: possibleSet.has(c)
            });

            if (performance.now() - lastYield > 16) {
                onProgress(0.8 + 0.2 * ((step + c / D) / playerGuesses.length));
                await tick();
                lastYield = performance.now();
            }
        }

        const mine = scores.find(s => s.idx === guessIdx);

        // Strictly better guesses; ties share the same rank.
        const better = scores.filter(s => s.expected < mine.expected - EPSILON).length;

        // Best guess; on a tie prefer one that could still be the answer.
        let best = scores[0];
        for (const s of scores) {
            const diff = s.expected - best.expected;
            if (diff < -EPSILON || (Math.abs(diff) <= EPSILON && s.isPossible && !best.isPossible)) {
                best = s;
            }
        }

        // What the guess actually left, given the real mystery.
        const target = matrix[guessIdx][mysteryIdx];
        const after = possible.filter(m => matrix[guessIdx][m] === target);

        // A guess that matched the answer in every field but isn't the answer
        // was unavoidable luck: it gets the reduced cost and no rank penalty.
        const ambiguous = keys[guessIdx] !== mysteryKey
            && isAmbiguousMatch(allData[keys[guessIdx]], mysteryObject);

        const guessCost = ambiguous ? AMBIGUOUS_GUESS_DEDUCTION : SCORE_DEDUCTION_PER_GUESS;

        // 0 for a best guess, then 1 point per band of (total / RANK_BANDS)
        // strictly better guesses: 1-50 -> 1, 51-100 -> 2, ... for 500 items.
        const rankPenalty = ambiguous ? 0 : Math.ceil((better * RANK_BANDS) / D);

        rows.push({
            step: step + 1,
            guessKey: keys[guessIdx],
            before: N,
            after: after.length,
            expected: mine.expected,
            rank: better + 1,
            better,
            total: scores.length,
            bestKey: keys[best.idx],
            bestExpected: best.expected,
            ambiguous,
            guessCost,
            rankPenalty
        });

        used.add(guessIdx);
        possible = after;
    }

    onProgress(1);
    return rows;
}

/* ------------------------------------------------------------------ */
/* Popup UI                                                           */
/* ------------------------------------------------------------------ */

function escapeHtml(value) {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function formatNumber(n) {
    return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

function buildAnalysisModal() {

    const overlay = document.createElement('div');
    overlay.id = 'analysisOverlay';
    overlay.className = 'analysis-overlay';

    overlay.innerHTML = `
        <div class="analysis-modal" role="dialog" aria-modal="true" aria-labelledby="analysisTitle">
            <div class="analysis-header">
                <h3 id="analysisTitle">Game analysis</h3>
                <button class="analysis-close" type="button" aria-label="Close">&times;</button>
            </div>
            <div class="analysis-body" id="analysisBody"></div>
        </div>
    `;

    // Critical layout is set inline so the popup is always a true overlay
    // above the whole page, independent of other stylesheets.
    Object.assign(overlay.style, {
        display: 'none',
        position: 'fixed',
        top: '0',
        left: '0',
        width: '100%',
        height: '100%',
        zIndex: '100000',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
        boxSizing: 'border-box',
        background: 'rgba(2, 6, 23, 0.75)'
    });

    Object.assign(overlay.querySelector('.analysis-modal').style, {
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        maxWidth: '960px',
        maxHeight: '85vh',
        overflow: 'hidden'
    });

    // This is the part that scrolls.
    Object.assign(overlay.querySelector('.analysis-body').style, {
        flex: '1 1 auto',
        minHeight: '0',
        overflowY: 'auto'
    });

    // Click on the dark backdrop (not inside the popup) closes it.
    overlay.addEventListener('click', e => {
        if (e.target === overlay) closeAnalysis();
    });

    overlay.querySelector('.analysis-close').addEventListener('click', closeAnalysis);

    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') closeAnalysis();
    });

    document.body.appendChild(overlay);
}

function showAnalyzeButton() {

    const old = document.getElementById('analyzeBtn');
    if (old) old.remove();

    const btn = document.createElement('button');
    btn.id = 'analyzeBtn';
    btn.className = 'analyze-btn';
    btn.type = 'button';
    btn.textContent = 'Analyze my game';
    btn.addEventListener('click', openAnalysis);

    // Sits in the score row: right of the "You found it" message.
    scoreContainer.appendChild(btn);

    if (!document.getElementById('analysisOverlay')) buildAnalysisModal();
}

function openAnalysis() {

    document.getElementById('analysisOverlay').style.display = 'flex';
    document.body.style.overflow = 'hidden';  // page behind doesn't scroll

    // Cached: show instantly, no recalculation.
    if (analysisCache) {
        renderAnalysis(analysisCache);
        return;
    }

    // Still running (it starts automatically when the game ends).
    renderAnalysisLoading();

    startAnalysis()
        .then(renderAnalysis)
        .catch(() => {
            document.getElementById('analysisBody').innerHTML =
                '<p class="analysis-message">Something went wrong while analyzing. Close this window and try again.</p>';
        });
}

/*
 * Starts the calculation once and shares it between the score and the popup.
 * Resolves with the result rows (instantly when already cached).
 */
function startAnalysis() {

    if (analysisCache) return Promise.resolve(analysisCache);

    if (!analysisPromise) {
        analysisPromise = analyzeGame(updateAnalysisProgress)
            .then(rows => {
                analysisCache = rows;
                return rows;
            })
            .catch(err => {
                console.error(err);
                analysisPromise = null;   // allow a retry
                throw err;
            });
    }

    return analysisPromise;
}

function closeAnalysis() {
    const overlay = document.getElementById('analysisOverlay');
    if (overlay) overlay.style.display = 'none';
    document.body.style.overflow = '';
}

function renderAnalysisLoading() {
    document.getElementById('analysisBody').innerHTML = `
        <div class="analysis-loading">
            <p class="analysis-message">Analyzing your game&hellip; <span id="analysisPercent">0%</span></p>
            <div class="analysis-bar"><div id="analysisBarFill"></div></div>
        </div>
    `;
}

function updateAnalysisProgress(progress) {
    const fill = document.getElementById('analysisBarFill');
    const percent = document.getElementById('analysisPercent');

    if (fill) fill.style.width = `${Math.round(progress * 100)}%`;
    if (percent) percent.textContent = `${Math.round(progress * 100)}%`;
}

function rankClass(row) {
    if (row.rank === 1) return 'rank-best';
    if (row.rank <= Math.max(3, Math.ceil(row.total * 0.1))) return 'rank-good';
    return 'rank-poor';
}

function renderAnalysis(rows) {

    const body = document.getElementById('analysisBody');

    if (rows.length === 0) {
        body.innerHTML = `
            <p class="analysis-message">
                Nothing to analyze: you found it with your first guess.
            </p>
        `;
        return;
    }

    const bestCount = rows.filter(r => r.rank === 1).length;

    const rowsHtml = rows.map(row => {

        const guess = allData[row.guessKey];
        const best = allData[row.bestKey];

        const rankHtml = row.rank === 1
            ? `<div class="rank-label">Best guess</div>`
            : `<div class="rank-label">#${row.rank} of ${row.total}</div>
               <div class="rank-sub">${row.better} better</div>`;

        const bestHtml = row.rank === 1
            ? `<span class="muted">&ndash;</span>`
            : `<div class="analysis-item">
                   <img src="${escapeHtml(best.image_url)}" alt="">
                   <span>${escapeHtml(best.name)}</span>
               </div>
               <div class="rank-sub">avg. ${formatNumber(row.bestExpected)} left</div>`;

        const total = row.guessCost + row.rankPenalty;
        const pointsHtml = `<div class="rank-label">-${total}</div>`
            + (row.ambiguous
                ? `<div class="rank-sub">ambiguous guess</div>`
                : row.rankPenalty
                    ? `<div class="rank-sub">incl. -${row.rankPenalty} for rank</div>`
                    : '');

        return `
            <tr>
                <td>${row.step}</td>
                <td>
                    <div class="analysis-item">
                        <img src="${escapeHtml(guess.image_url)}" alt="">
                        <span>${escapeHtml(guess.name)}</span>
                    </div>
                </td>
                <td>${row.before} &rarr; ${row.after}</td>
                <td class="${rankClass(row)}">${rankHtml}</td>
                <td>${formatNumber(row.expected)}</td>
                <td>${bestHtml}</td>
                <td>${pointsHtml}</td>
            </tr>
        `;
    }).join('');

    body.innerHTML = `
        <p class="analysis-summary">
            ${bestCount} of ${rows.length} guesses were the best available. Your final, correct guess isn't included.
        </p>
        <div class="analysis-table-wrapper">
            <table class="analysis-table">
                <thead>
                    <tr>
                        <th>#</th>
                        <th>Your guess</th>
                        <th>Possible left</th>
                        <th>Rank</th>
                        <th>Avg. left</th>
                        <th>Best guess</th>
                        <th>Points</th>
                    </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
            </table>
        </div>
    `;
}