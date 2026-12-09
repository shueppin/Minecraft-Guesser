const config = window.GAME_CONFIG;
const fieldConfig = window.GAME_FIELDS_CONFIG;

const searchInput = document.getElementById('searchInput');
const searchResults = document.getElementById('searchResults');
const guessTable = document.getElementById('guessTable');
const scoreContainer = document.getElementById('scoreContainer');
const searchHeader = document.getElementById('searchHeader');
const possibleCountNumber = document.getElementById('possibleCountNumber');

let allData = {};
let mysteryKey = null;
let mysteryObject = null;
let guesses = [];
let guessedKeys = [];
let ambiguousKeys = [];
let gameFinished = false;

const MAX_SCORE = 100;
const MIN_SCORE = 1;
const SCORE_DEDUCTION_PER_GUESS = 10;
const AMBIGUOUS_GUESS_DEDUCTION = 5;
const RANK_BANDS = 10;  // each band = 1/10 of all elements. This is used for score based on analysis of the game

init();

async function init() {
    const response = await fetch(config.dataFile);
    allData = await response.json();

    setupDailyObject();
    renderSearchHeader();
    renderGuessTableHead();
    loadGuesses();

    updatePossibleCount();

    searchInput.addEventListener('input', updateSearchResults);
}

function getDateSeed() {
    const d = new Date();
    return `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}-${d.getUTCDate()}-${config.type}`;  // + 1 for month, because it displays only month from 0-11
}

function seededRandom(seed) {
    let h = 2166136261;

    for (let i = 0; i < seed.length; i++) {
        h ^= seed.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }

    return Math.abs(h);
}

function setupDailyObject() {
    const keys = Object.keys(allData);

    const seed = seededRandom(getDateSeed());

    const index = seed % keys.length;

    mysteryKey = keys[index];
    mysteryObject = allData[mysteryKey];
}

function renderGuessTableHead() {
    const guessTableHead = document.getElementById('guessTableHead');

    guessTableHead.innerHTML = `
        <th>${config.displayName}</th>
        ${fieldConfig.map(f => `<th>${f.label}</th>`).join('')}
    `;
}

function storageKey() {
    return `${getDateSeed()}`;  // This includes the type
}

function loadGuesses() {
    const saved = JSON.parse(localStorage.getItem(storageKey()) || '[]');

    guesses = saved;

    guesses.forEach(key => {
        guessedKeys.push(key);
        renderGuess(key);
    });

    if (guessedKeys.includes(mysteryKey)) {
        gameFinished = true;
        finishGame();
    }
}

function saveGuesses() {
    localStorage.setItem(storageKey(), JSON.stringify(guesses));
}

function renderSearchHeader() {
    document.querySelector('.search-wrapper')
        .style.setProperty('--field-count', fieldConfig.length);

    searchHeader.innerHTML = `
        <div>${config.displayName}</div>
        ${fieldConfig.map(f => `<div>${f.label}</div>`).join('')}
    `;
}

function updateSearchResults() {
    const query = searchInput.value.toLowerCase().trim();

    searchResults.innerHTML = '';

    if (!query) {
        searchHeader.style.display = 'none';
        return;
    }

    searchHeader.style.display = 'grid';

    const entries = Object.entries(allData)
        .filter(([key, obj]) => {
            return obj.name.toLowerCase().includes(query)
                && !guessedKeys.includes(key);
        })
        .sort((a, b) => {
            const aTitle = a[1].name.toLowerCase();
            const bTitle = b[1].name.toLowerCase();

            const aStarts = aTitle.startsWith(query);
            const bStarts = bTitle.startsWith(query);

            if (aStarts && !bStarts) return -1;
            if (!aStarts && bStarts) return 1;

            return aTitle.localeCompare(bTitle);
        })
        .slice(0, 10);

    if (entries.length === 0) {
        searchHeader.style.display = 'none';
        return;
    }

    entries.forEach(([key, obj]) => {

        const div = document.createElement('div');
        div.className = 'result-item';

        const isAmbiguousDisabled = ambiguousKeys.includes(key);

        if (isAmbiguousDisabled) {
            div.classList.add('ambiguous-disabled');
        }

        let previewFields = '';

        fieldConfig.forEach(({ key, label }) => {

            let value = obj[key];

            if (Array.isArray(value)) {
                value = value.join(', ');
            }

            if (typeof value === 'boolean') {
                value = value ? 'Yes' : 'No';
            }

            previewFields += `
                <div class="preview-cell">
                    ${value}
                </div>
            `;
        });

        div.innerHTML = `
            <div class="result-main">
                <img src="${obj.image_url}">
                <span>${obj.name}</span>
            </div>
            ${previewFields}
        `;

        div.addEventListener('click', () => {
            if (gameFinished) return;
            if (ambiguousKeys.includes(key)) return;
            makeGuess(key);
        });

        searchResults.appendChild(div);
    });
}

function makeGuess(key) {

    if (gameFinished) return;

    if (guessedKeys.includes(key)) return;

    guessedKeys.push(key);
    guesses.push(key);

    saveGuesses();

    renderGuess(key);
    updatePossibleCount();

    searchInput.value = '';
    searchResults.innerHTML = '';

    searchHeader.style.display = 'none';

    // Detect ambiguous matches
    if (isAmbiguousMatch(allData[key], mysteryObject)) {

        Object.entries(allData).forEach(([otherKey, otherObj]) => {

            if (
                otherKey !== mysteryKey &&
                otherKey !== key &&
                isAmbiguousMatch(otherObj, mysteryObject)
            ) {
                ambiguousKeys.push(otherKey);
            }
        });
    }

    if (key === mysteryKey) {
        finishGame();
    }
}

function renderGuess(key) {

    const obj = allData[key];

    const row = document.createElement('tr');

    const imageCell = document.createElement('td');
    imageCell.className = 'guess-cell';

    imageCell.innerHTML = `
        <img class="guess-image" src="${obj.image_url}">
        <div>${obj.name}</div>
    `;

    row.appendChild(imageCell);

    fieldConfig.forEach(({ key, label }) => { // Iterate over all fields
        const td = document.createElement('td');

        const comparison = compareField(key, obj[key], mysteryObject[key]);

        td.classList.add(comparison.status);

        if (comparison.arrow) {
            td.classList.add(comparison.arrow);
        }

        td.innerHTML = comparison.display;

        row.appendChild(td);
    });

    guessTable.prepend(row);
}

function compareField(field, value, target) {

    if (Array.isArray(value)) {

        const overlap = value.filter(v => target.includes(v));

        if (overlap.length === target.length && value.length === target.length) {
            return {
                status: 'correct',
                display: value.join(', ')
            };
        }

        if (overlap.length > 0) {
            return {
                status: 'partial',
                display: value.join(', ')
            };
        }

        return {
            status: 'wrong',
            display: value.join(', ')
        };
    }

    if (typeof value === 'number') {

        if (value === target) {
            return {
                status: 'correct',
                display: value
            };
        }

        return {
            status: 'wrong',
            display: value,
            arrow: value < target ? 'arrow-up' : 'arrow-down'
        };
    }

    if (typeof value === 'boolean') {

        return {
            status: value === target ? 'correct' : 'wrong',
            display: value ? 'Yes' : 'No'
        };
    }

    if (field === 'initial_release') {

        const valueNumber = parseMinecraftVersion(value);
        const targetNumber = parseMinecraftVersion(target);

        if (valueNumber.join('.') === targetNumber.join('.')) {
            return {
                status: 'correct',
                display: value
            };
        }

        let arrow = null;

        for (let i = 0; i < 3; i++) {
            if (valueNumber[i] < targetNumber[i]) {
                arrow = 'arrow-up';
                break;
            }
            if (valueNumber[i] > targetNumber[i]) {
                arrow = 'arrow-down';
                break;
            }
        }

        return {
            status: 'wrong',
            display: value,
            arrow
        };
    }

    if (value === target) {
        return {
            status: 'correct',
            display: value
        };
    }

    if (field === 'rarity') {  // Compare the rarities, if they are not the same
        const rarities = ["Common", "Uncommon", "Rare", "Epic"];
        const value_index = rarities.indexOf(value);
        const target_index = rarities.indexOf(target);

        return {
            status: 'wrong',
            display: value,
            arrow: value_index < target_index ? 'arrow-up' : 'arrow-down'
        };
    }

    const valParts = String(value).split(',').map(v => v.trim());
    const targetParts = String(target).split(',').map(v => v.trim());

    const overlap = valParts.filter(v => targetParts.includes(v));

    if (overlap.length > 0) {
        return {
            status: 'partial',
            display: value
        };
    }

    return {
        status: 'wrong',
        display: value
    };
}

function isAmbiguousMatch(objA, objB) {

    return fieldConfig.every(({ key }) => {

        const comparison = compareField(key, objA[key], objB[key]);

        return comparison.status === 'correct';
    });
}

function parseMinecraftVersion(version) {
    // Pre-alpha is [0, 0, 0], Alpha is [0.1, ..., ...], Beta is [0.2, ..., ...]
    if (!version) return [0, 0, 0];

    version = version.toLowerCase();
 
    if (version === "pre-alpha") {
        return [0, 0, 0]
    }

    // Beta / Alpha handling
    if (version.includes("alpha")) {
        const nums = version.match(/\d+/g) || [0, 0, 0];
        return [0.1, parseInt(nums[1] || 0), parseInt(nums[2] || 0)];  // Replace the 1. with a 0.1
    }

    if (version.includes("beta")) {
        const nums = version.match(/\d+/g) || [0, 0, 0];
        return [0.2, parseInt(nums[1] || 0), parseInt(nums[2] || 0)];  // Replace the 1. with a 0.1
    }

    // Normal versions like 1.20, 1.20.1
    const parts = version.match(/\d+/g) || [0, 0, 0];

    return [
        parseInt(parts[0] || 0),
        parseInt(parts[1] || 0),
        parseInt(parts[2] || 0)
    ];
}

// One string describing the feedback a guess would show against a target
function feedbackSignature(guessObj, targetObj) {
    return fieldConfig.map(({ key }) => {
        const c = compareField(key, guessObj[key], targetObj[key]);
        return c.status + (c.arrow || '');
    }).join('|');
}

// Items still possible, given a list of guesses and a (hypothetical) mystery
function getPossibleKeys(guessKeys, mysteryObj) {
    const keys = Object.keys(allData);
    if (guessKeys.length === 0) return keys;

    const targetSigs = guessKeys.map(g => feedbackSignature(allData[g], mysteryObj));

    return keys.filter(k =>
        guessKeys.every((g, i) =>
            feedbackSignature(allData[g], allData[k]) === targetSigs[i]
        )
    );
}

function updatePossibleCount() {
    if (!possibleCountNumber) return;
    possibleCountNumber.textContent = getPossibleKeys(guesses, mysteryObject).length;
}


function finishGame() {
    gameFinished = true;

    scoreContainer.innerHTML = `
        <div class="finished" id="scoreText">
            You found today's ${config.type.slice(0, -1)}!<br>
            Guesses: ${guesses.length} <br>
            Score: calculating&hellip;
        </div>
    `;

    // Button goes into the score row (must come after the innerHTML above)
    showAnalyzeButton();

    // Analysis starts automatically in the background; the score needs it
    startAnalysis()
        .then(rows => renderScore(rows))
        .catch(() => renderScore(null));   // fallback: guess count only
}

function renderScore(rows) {
    const guessesNeeded = guesses.length;
    const totalAnswers = Object.keys(allData).length;
    const band = Math.round((totalAnswers / RANK_BANDS) * 10) / 10;   // size of one rank band

    let guessPenalty, rankPenalty, normalCount, ambiguousCount;

    if (rows) {
        guessPenalty = rows.reduce((sum, r) => sum + r.guessCost, 0);
        rankPenalty = rows.reduce((sum, r) => sum + r.rankPenalty, 0);
        ambiguousCount = rows.filter(r => r.ambiguous).length;
        normalCount = rows.length - ambiguousCount;
    } else {
        normalCount = guessesNeeded - 1;
        ambiguousCount = 0;
        guessPenalty = normalCount * SCORE_DEDUCTION_PER_GUESS;
        rankPenalty = 0;
    }

    const score = Math.max(MIN_SCORE, MAX_SCORE - guessPenalty - rankPenalty);

    const guessDetail = ambiguousCount > 0
        ? `${normalCount} × ${SCORE_DEDUCTION_PER_GUESS} + ${ambiguousCount} × ${AMBIGUOUS_GUESS_DEDUCTION}`
        : `${normalCount} × ${SCORE_DEDUCTION_PER_GUESS}`;

    const rankExplanation = rows
        ? `After the game, each of your guesses is compared with every possible answer you could have guessed at that moment.
           The best guess is the one that leaves the fewest possible answers on average. 
           For each guess we count how many possible answers would have been <b>strictly better</b>. 
           You lose <b>1 point per ${band} better answer</b> (${Math.round(100 / RANK_BANDS)}% of all ${totalAnswers} answers), rounded up:
           0 better = 0 points, 1–${band} = 1 point, ${band + 1}–${band * 2} = 2 points, and so on.
           Ties with the best guess cost nothing.`
        : `The analysis was not available, so no rank penalty was applied.`;

    document.getElementById('scoreText').innerHTML = `
        You found today's ${config.type.slice(0, -1)}!<br>
        Guesses: ${guessesNeeded} <br>
        <span class="score-hover" tabindex="0">
            Score: ${score}/100
            <span class="score-tooltip" role="tooltip">
                <span class="score-tooltip-inner">
                    <strong>Score breakdown</strong>
                    <span class="tt-row"><span>Guesses used</span><b>${guessesNeeded}</b></span>
                    <span class="tt-row"><span>Guess penalty (${guessDetail})</span><b>-${guessPenalty}</b></span>
                    <span class="tt-row"><span>Rank penalty</span><b>-${rankPenalty}</b></span>
                    <span class="tt-row tt-total"><span>${MAX_SCORE} - ${guessPenalty} - ${rankPenalty}</span><b>${score}</b></span>

                    <span class="tt-text"><b>Guess penalty:</b>
                        every guess except your final, correct one costs ${SCORE_DEDUCTION_PER_GUESS} points.
                        A guess that matched the answer in every field but was a different item (an
                        <i>ambiguous</i> guess) was unavoidable luck, so it only costs ${AMBIGUOUS_GUESS_DEDUCTION}.</span>

                    <span class="tt-text"><b>Rank penalty:</b> ${rankExplanation}
                        Ambiguous guesses have no rank penalty.</span>

                    <span class="tt-text">The score never goes below ${MIN_SCORE}. Click "Analyze my game" for the penalty of each guess.</span>
                </span>
            </span>
        </span>
    `;
}
