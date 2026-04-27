const express = require("express");
const crypto = require("crypto");

const router = express.Router();
const games = new Map();

const BOARD_SIZE = 9;
const MINE_COUNT = 10;

function makeGrid(size, valueFactory) {
  return Array.from({ length: size }, (_, row) =>
    Array.from({ length: size }, (_, col) => valueFactory(row, col))
  );
}

function inBounds(size, row, col) {
  return row >= 0 && row < size && col >= 0 && col < size;
}

function neighbors(size, row, col) {
  const cells = [];
  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) {
      if (dr === 0 && dc === 0) continue;
      const nr = row + dr;
      const nc = col + dc;
      if (inBounds(size, nr, nc)) cells.push([nr, nc]);
    }
  }
  return cells;
}

function computeAdjacency(mines, size) {
  const adj = makeGrid(size, () => 0);
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (mines[row][col]) {
        adj[row][col] = -1;
        continue;
      }
      let count = 0;
      for (const [nr, nc] of neighbors(size, row, col)) {
        if (mines[nr][nc]) count += 1;
      }
      adj[row][col] = count;
    }
  }
  return adj;
}

function createGame(size = BOARD_SIZE, mineCount = MINE_COUNT) {
  const gameId = crypto.randomUUID();
  const mines = makeGrid(size, () => false);
  const adj = makeGrid(size, () => 0);
  const revealed = makeGrid(size, () => false);
  const flagged = makeGrid(size, () => false);

  // Place mines randomly with no duplicates.
  let placed = 0;
  while (placed < mineCount) {
    const row = Math.floor(Math.random() * size);
    const col = Math.floor(Math.random() * size);
    if (mines[row][col]) continue;
    mines[row][col] = true;
    placed += 1;
  }

  const adjacency = computeAdjacency(mines, size);
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      adj[row][col] = adjacency[row][col];
    }
  }

  const game = {
    id: gameId,
    size,
    mineCount,
    mines,
    adj,
    revealed,
    flagged,
    safeCellsToReveal: size * size - mineCount,
    revealedSafeCells: 0,
    status: "playing",
  };

  games.set(gameId, game);
  return game;
}

function boardForClient(game, revealAll = false) {
  const board = makeGrid(game.size, () => "H");
  for (let row = 0; row < game.size; row += 1) {
    for (let col = 0; col < game.size; col += 1) {
      if (game.revealed[row][col] || revealAll) {
        if (game.mines[row][col]) {
          board[row][col] = "M";
        } else {
          board[row][col] = String(game.adj[row][col]);
        }
      } else if (game.flagged[row][col]) {
        board[row][col] = "F";
      }
    }
  }
  return board;
}

function floodReveal(game, startRow, startCol) {
  const stack = [[startRow, startCol]];
  while (stack.length > 0) {
    const [row, col] = stack.pop();
    if (!inBounds(game.size, row, col)) continue;
    if (game.revealed[row][col] || game.flagged[row][col]) continue;
    if (game.mines[row][col]) continue;

    game.revealed[row][col] = true;
    game.revealedSafeCells += 1;

    // Expand only from empty cells.
    if (game.adj[row][col] !== 0) continue;
    for (const [nr, nc] of neighbors(game.size, row, col)) {
      if (!game.revealed[nr][nc] && !game.flagged[nr][nc]) {
        stack.push([nr, nc]);
      }
    }
  }
}

function keyOf(row, col) {
  return `${row},${col}`;
}

function parseKey(key) {
  const [rowStr, colStr] = key.split(",");
  return [Number(rowStr), Number(colStr)];
}

function countFlags(game) {
  let total = 0;
  for (let row = 0; row < game.size; row += 1) {
    for (let col = 0; col < game.size; col += 1) {
      if (game.flagged[row][col]) total += 1;
    }
  }
  return total;
}

function applyReveal(game, row, col) {
  if (game.revealed[row][col] || game.flagged[row][col]) {
    return { action: "noop", reason: "cell blocked" };
  }

  if (game.mines[row][col]) {
    game.revealed[row][col] = true;
    game.status = "lose";
    return { action: "reveal", result: "mine" };
  }

  floodReveal(game, row, col);
  if (game.revealedSafeCells >= game.safeCellsToReveal) {
    game.status = "win";
  }
  return { action: "reveal", result: "safe" };
}

function applyFlag(game, row, col) {
  if (game.revealed[row][col]) return { action: "noop", reason: "cell revealed" };
  if (!game.flagged[row][col]) {
    game.flagged[row][col] = true;
    return { action: "flag", result: "set" };
  }
  return { action: "noop", reason: "already flagged" };
}

function buildConstraints(game) {
  const safe = new Set();
  const mines = new Set();
  const constraints = [];

  for (let row = 0; row < game.size; row += 1) {
    for (let col = 0; col < game.size; col += 1) {
      if (!game.revealed[row][col]) continue;
      const clue = game.adj[row][col];
      if (clue <= 0) continue;

      const unknown = [];
      let flaggedCount = 0;
      for (const [nr, nc] of neighbors(game.size, row, col)) {
        if (game.flagged[nr][nc]) {
          flaggedCount += 1;
        } else if (!game.revealed[nr][nc]) {
          unknown.push(keyOf(nr, nc));
        }
      }

      if (unknown.length === 0) continue;
      const minesLeft = clue - flaggedCount;
      if (minesLeft === 0) {
        for (const cell of unknown) safe.add(cell);
      } else if (minesLeft === unknown.length) {
        for (const cell of unknown) mines.add(cell);
      } else if (minesLeft > 0 && minesLeft < unknown.length) {
        constraints.push({ cells: unknown, minesLeft });
      }
    }
  }

  return { safe, mines, constraints };
}

function chooseBestRiskMove(game, constraints) {
  const riskByCell = new Map();
  const countByCell = new Map();
  const hidden = [];

  for (let row = 0; row < game.size; row += 1) {
    for (let col = 0; col < game.size; col += 1) {
      if (!game.revealed[row][col] && !game.flagged[row][col]) {
        hidden.push([row, col]);
      }
    }
  }
  if (hidden.length === 0) return null;

  const remainingMines = Math.max(0, game.mineCount - countFlags(game));
  const defaultRisk = hidden.length > 0 ? remainingMines / hidden.length : 1;

  for (const constraint of constraints) {
    const localRisk = constraint.minesLeft / constraint.cells.length;
    for (const cell of constraint.cells) {
      riskByCell.set(cell, (riskByCell.get(cell) || 0) + localRisk);
      countByCell.set(cell, (countByCell.get(cell) || 0) + 1);
    }
  }

  let best = null;
  for (const [row, col] of hidden) {
    const key = keyOf(row, col);
    const localCount = countByCell.get(key) || 0;
    const avgLocalRisk = localCount > 0 ? riskByCell.get(key) / localCount : defaultRisk;
    const risk = localCount > 0 ? Math.max(avgLocalRisk, defaultRisk * 0.6) : defaultRisk;
    if (
      !best ||
      risk < best.risk ||
      (risk === best.risk && localCount > best.coverage)
    ) {
      best = { row, col, risk, coverage: localCount };
    }
  }

  return best;
}

function chooseSolverMove(game) {
  const { safe, mines, constraints } = buildConstraints(game);
  if (safe.size > 0) {
    const [row, col] = parseKey([...safe][0]);
    return {
      action: "reveal",
      row,
      col,
      confidence: 1,
      reason: "Deterministic rule: clue already satisfied, neighbor is safe.",
    };
  }
  if (mines.size > 0) {
    const [row, col] = parseKey([...mines][0]);
    return {
      action: "flag",
      row,
      col,
      confidence: 1,
      reason: "Deterministic rule: all unknown neighbors must be mines.",
    };
  }

  let revealedCount = 0;
  for (let row = 0; row < game.size; row += 1) {
    for (let col = 0; col < game.size; col += 1) {
      if (game.revealed[row][col]) revealedCount += 1;
    }
  }
  if (revealedCount === 0) {
    const center = Math.floor(game.size / 2);
    return {
      action: "reveal",
      row: center,
      col: center,
      confidence: 0.5,
      reason: "Opening policy: reveal center to maximize information gain.",
    };
  }

  const bestGuess = chooseBestRiskMove(game, constraints);
  if (!bestGuess) return null;
  return {
    action: "reveal",
    row: bestGuess.row,
    col: bestGuess.col,
    confidence: Math.max(0, 1 - bestGuess.risk),
    reason: `Probabilistic guess: estimated mine risk ${(bestGuess.risk * 100).toFixed(1)}%.`,
  };
}

router.post("/new", (req, res) => {
  const game = createGame();
  res.json({
    boardSize: game.size,
    mineCount: game.mineCount,
    gameId: game.id,
  });
});

router.post("/reveal", (req, res) => {
  const { gameId, row, col } = req.body;
  const game = games.get(gameId);
  if (!game) return res.status(404).json({ error: "Game not found" });
  if (!inBounds(game.size, row, col)) {
    return res.status(400).json({ error: "Invalid row/col" });
  }
  if (game.status !== "playing") {
    return res.json({
      board: boardForClient(game, game.status === "lose"),
      gameStatus: game.status,
    });
  }
  if (game.revealed[row][col] || game.flagged[row][col]) {
    return res.json({
      board: boardForClient(game),
      gameStatus: game.status,
    });
  }

  applyReveal(game, row, col);

  return res.json({
    board: boardForClient(game, game.status === "lose"),
    gameStatus: game.status,
  });
});

router.post("/flag", (req, res) => {
  const { gameId, row, col } = req.body;
  const game = games.get(gameId);
  if (!game) return res.status(404).json({ error: "Game not found" });
  if (!inBounds(game.size, row, col)) {
    return res.status(400).json({ error: "Invalid row/col" });
  }
  if (game.status !== "playing") {
    return res.json({
      board: boardForClient(game, game.status === "lose"),
      gameStatus: game.status,
    });
  }
  if (!game.revealed[row][col]) {
    game.flagged[row][col] = !game.flagged[row][col];
  }
  return res.json({
    board: boardForClient(game),
    gameStatus: game.status,
  });
});

router.post("/ai-hint", (req, res) => {
  const { gameId } = req.body;
  const game = games.get(gameId);
  if (!game) return res.status(404).json({ error: "Game not found" });
  if (game.status !== "playing") {
    return res.json({
      gameStatus: game.status,
      move: null,
      message: "Game is over.",
    });
  }

  const move = chooseSolverMove(game);
  if (!move) {
    return res.json({
      gameStatus: game.status,
      move: null,
      message: "No valid AI move found.",
    });
  }

  return res.json({
    gameStatus: game.status,
    move,
    message: move.reason,
  });
});

router.post("/ai-move", (req, res) => {
  const { gameId } = req.body;
  const game = games.get(gameId);
  if (!game) return res.status(404).json({ error: "Game not found" });
  if (game.status !== "playing") {
    return res.json({
      board: boardForClient(game, game.status === "lose"),
      gameStatus: game.status,
      move: null,
      message: "Game is over.",
    });
  }

  const move = chooseSolverMove(game);
  if (!move) {
    return res.json({
      board: boardForClient(game),
      gameStatus: game.status,
      move: null,
      message: "No valid AI move found.",
    });
  }

  if (move.action === "flag") {
    applyFlag(game, move.row, move.col);
  } else {
    applyReveal(game, move.row, move.col);
  }

  return res.json({
    board: boardForClient(game, game.status === "lose"),
    gameStatus: game.status,
    move,
    message: move.reason,
  });
});

module.exports = router;
