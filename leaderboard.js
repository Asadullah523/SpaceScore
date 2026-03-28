/* ══════════════════════════════════════════
   ZERO-G ZONE — Leaderboard (localStorage)
   ══════════════════════════════════════════ */

const LB_KEY = 'zerogzone_leaderboard';
const LB_MAX = 10;

function getLeaderboard() {
    try {
        const data = localStorage.getItem(LB_KEY);
        return data ? JSON.parse(data) : [];
    } catch {
        return [];
    }
}

function saveLeaderboard(board) {
    localStorage.setItem(LB_KEY, JSON.stringify(board));
}

function addScore(name, score) {
    const board = getLeaderboard();
    board.push({
        name: (name || 'PILOT').toUpperCase().slice(0, 12),
        score: score,
        date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    });
    board.sort((a, b) => b.score - a.score);
    if (board.length > LB_MAX) board.length = LB_MAX;
    saveLeaderboard(board);
    return board;
}

function renderLeaderboard() {
    const board = getLeaderboard();
    const tbody = document.getElementById('leaderboard-body');
    const emptyMsg = document.getElementById('leaderboard-empty');

    if (!tbody) return;

    tbody.innerHTML = '';

    if (board.length === 0) {
        emptyMsg.style.display = 'block';
        return;
    }

    emptyMsg.style.display = 'none';

    board.forEach((entry, i) => {
        const tr = document.createElement('tr');
        const medals = ['🥇', '🥈', '🥉'];
        tr.innerHTML = `
            <td>${medals[i] || (i + 1)}</td>
            <td>${entry.name}</td>
            <td>${entry.score.toLocaleString()}</td>
            <td>${entry.date}</td>
        `;
        tbody.appendChild(tr);
    });
}

function clearLeaderboard() {
    if (confirm('Clear all scores? This cannot be undone.')) {
        localStorage.removeItem(LB_KEY);
        renderLeaderboard();
    }
}

function submitAndShowLeaderboard() {
    const nameInput = document.getElementById('player-name');
    const scoreEl = document.getElementById('final-score');
    const name = nameInput ? nameInput.value.trim() : 'PILOT';
    const score = parseInt(scoreEl.textContent) || 0;

    if (score > 0) {
        addScore(name, score);
    }

    showScreen('leaderboard-screen');
}
