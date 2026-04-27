const express = require("express");
const crypto = require("crypto");

const router = express.Router();
const games = new Map();

const SIZE = 10;
const SHIPS = [
  { name: "Carrier", size: 5 },
  { name: "Battleship", size: 4 },
  { name: "Destroyer", size: 3 },
  { name: "Submarine", size: 3 },
  { name: "Patrol Boat", size: 2 },
];

function makeGrid(size, valueFactory) {
  return Array.from({ length: size }, (_, row) =>
    Array.from({ length: size }, (_, col) => valueFactory(row, col))
  );
}

function keyOf(row, col) {
  return `${row},${col}`;
}

function parseKey(key) {
  const [rowStr, colStr] = key.split(",");
  return [Number(rowStr), Number(colStr)];
}

function inBounds(row, col) {
  return row >= 0 && row < SIZE && col >= 0 && col < SIZE;
}

function placeShipsRandomly() {
  const boardShips = makeGrid(SIZE, () => null);
  const shipStates = SHIPS.map((ship) => ({
    name: ship.name,
    size: ship.size,
    cells: [],
    hits: new Set(),
    sunk: false,
  }));

  for (let i = 0; i < SHIPS.length; i += 1) {
    const ship = SHIPS[i];
    let placed = false;
    while (!placed) {
      const horizontal = Math.random() < 0.5;
      const startRow = Math.floor(Math.random() * SIZE);
      const startCol = Math.floor(Math.random() * SIZE);
      const cells = [];
      for (let n = 0; n < ship.size; n += 1) {
        const row = startRow + (horizontal ? 0 : n);
        const col = startCol + (horizontal ? n : 0);
        if (!inBounds(row, col) || boardShips[row][col] !== null) {
          cells.length = 0;
          break;
        }
        cells.push([row, col]);
      }
      if (cells.length !== ship.size) continue;
      for (const [row, col] of cells) {
        boardShips[row][col] = i;
      }
      shipStates[i].cells = cells;
      placed = true;
    }
  }
  return { boardShips, shipStates };
}

function allSunk(shipStates) {
  return shipStates.every((ship) => ship.sunk);
}

function processShot(state, row, col) {
  const shotKey = keyOf(row, col);
  if (state.shots.has(shotKey)) {
    return { error: "Cell already targeted" };
  }
  state.shots.add(shotKey);

  const shipIndex = state.boardShips[row][col];
  if (shipIndex === null) {
    return { result: "miss", shipName: null, shipCells: [] };
  }

  const ship = state.shipStates[shipIndex];
  ship.hits.add(shotKey);
  if (ship.hits.size >= ship.size) {
    ship.sunk = true;
    return {
      result: "sunk",
      shipName: ship.name,
      shipCells: ship.cells.map(([r, c]) => keyOf(r, c)),
    };
  }
  return { result: "hit", shipName: ship.name, shipCells: [] };
}

function buildPlayerBoard(playerState) {
  const view = makeGrid(SIZE, () => ".");
  for (let row = 0; row < SIZE; row += 1) {
    for (let col = 0; col < SIZE; col += 1) {
      const shipIndex = playerState.boardShips[row][col];
      const wasShot = playerState.shots.has(keyOf(row, col));
      if (shipIndex !== null && wasShot) {
        view[row][col] = "X";
      } else if (shipIndex !== null) {
        view[row][col] = "S";
      } else if (wasShot) {
        view[row][col] = "O";
      }
    }
  }
  return view;
}

function buildEnemyBoard(aiState) {
  const view = makeGrid(SIZE, () => ".");
  for (const shot of aiState.shots) {
    const [row, col] = parseKey(shot);
    view[row][col] = aiState.boardShips[row][col] === null ? "O" : "X";
  }
  return view;
}

function shuffledCoordinates() {
  const parity = [];
  const fallback = [];
  for (let row = 0; row < SIZE; row += 1) {
    for (let col = 0; col < SIZE; col += 1) {
      if ((row + col) % 2 === 0) parity.push([row, col]);
      else fallback.push([row, col]);
    }
  }
  for (let i = parity.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [parity[i], parity[j]] = [parity[j], parity[i]];
  }
  for (let i = fallback.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [fallback[i], fallback[j]] = [fallback[j], fallback[i]];
  }
  return { parity, fallback };
}

function addCandidate(candidates, game, row, col, score) {
  if (!inBounds(row, col)) return;
  const key = keyOf(row, col);
  if (game.aiKnowledge.playerShots.has(key)) return;
  const current = candidates.get(key);
  if (!current || current.score < score) {
    candidates.set(key, { row, col, score });
  }
}

function targetFromPendingHits(game) {
  const pending = [...game.aiKnowledge.pendingHits].map(parseKey);
  if (pending.length === 0) return null;

  const byRow = new Map();
  const byCol = new Map();
  for (const [row, col] of pending) {
    if (!byRow.has(row)) byRow.set(row, []);
    if (!byCol.has(col)) byCol.set(col, []);
    byRow.get(row).push(col);
    byCol.get(col).push(row);
  }

  const candidates = new Map();

  // If there are multiple aligned hits, extend line ends first.
  for (const [row, cols] of byRow) {
    if (cols.length < 2) continue;
    const sorted = cols.sort((a, b) => a - b);
    addCandidate(candidates, game, row, sorted[0] - 1, 10);
    addCandidate(candidates, game, row, sorted[sorted.length - 1] + 1, 10);
  }
  for (const [col, rows] of byCol) {
    if (rows.length < 2) continue;
    const sorted = rows.sort((a, b) => a - b);
    addCandidate(candidates, game, sorted[0] - 1, col, 10);
    addCandidate(candidates, game, sorted[sorted.length - 1] + 1, col, 10);
  }

  // Fall back to neighboring cells around each pending hit.
  for (const [row, col] of pending) {
    addCandidate(candidates, game, row - 1, col, 5);
    addCandidate(candidates, game, row + 1, col, 5);
    addCandidate(candidates, game, row, col - 1, 5);
    addCandidate(candidates, game, row, col + 1, 5);
  }

  if (candidates.size === 0) return null;
  const ordered = [...candidates.values()].sort((a, b) => b.score - a.score);
  return [ordered[0].row, ordered[0].col];
}

function pickFromPool(pool, playerShots) {
  while (pool.length > 0) {
    const candidate = pool.pop();
    if (!candidate) continue;
    const [row, col] = candidate;
    if (!playerShots.has(keyOf(row, col))) return [row, col];
  }
  return null;
}

function pickAIMove(game) {
  const targetMove = targetFromPendingHits(game);
  if (targetMove) return targetMove;

  const parityMove = pickFromPool(game.aiKnowledge.parityPool, game.aiKnowledge.playerShots);
  if (parityMove) return parityMove;

  return pickFromPool(game.aiKnowledge.fallbackPool, game.aiKnowledge.playerShots);
}

function gameSummary(game) {
  return {
    gameId: game.id,
    boardSize: SIZE,
    playerBoard: buildPlayerBoard(game.playerState),
    enemyBoard: buildEnemyBoard(game.aiState),
    playerSunkShips: game.playerState.shipStates.filter((s) => s.sunk).map((s) => s.name),
    enemySunkShips: game.aiState.shipStates.filter((s) => s.sunk).map((s) => s.name),
  };
}

function createGame() {
  const id = crypto.randomUUID();
  const playerState = placeShipsRandomly();
  const aiState = placeShipsRandomly();
  const pools = shuffledCoordinates();
  const game = {
    id,
    status: "playing",
    playerState: { ...playerState, shots: new Set() },
    aiState: { ...aiState, shots: new Set() },
    aiKnowledge: {
      parityPool: pools.parity,
      fallbackPool: pools.fallback,
      pendingHits: new Set(),
      playerShots: new Set(),
    },
  };
  games.set(id, game);
  return game;
}

router.post("/new", (req, res) => {
  const game = createGame();
  res.json({
    ...gameSummary(game),
    gameStatus: game.status,
  });
});

router.post("/attack", (req, res) => {
  const { gameId, row, col } = req.body;
  const game = games.get(gameId);
  if (!game) return res.status(404).json({ error: "Game not found" });
  if (!inBounds(row, col)) return res.status(400).json({ error: "Invalid row/col" });
  if (game.status !== "playing") {
    return res.json({
      result: "miss",
      aiMove: null,
      gameStatus: game.status,
      ...gameSummary(game),
    });
  }

  const playerAttack = processShot(game.aiState, row, col);
  if (playerAttack.error) {
    return res.status(400).json({ error: playerAttack.error });
  }

  if (allSunk(game.aiState.shipStates)) {
    game.status = "win";
    return res.json({
      result: playerAttack.result,
      aiMove: null,
      gameStatus: game.status,
      ...gameSummary(game),
    });
  }

  const aiTarget = pickAIMove(game);
  let aiMove = null;
  if (aiTarget) {
    const [aiRow, aiCol] = aiTarget;
    const aiShot = processShot(game.playerState, aiRow, aiCol);
    const aiKey = keyOf(aiRow, aiCol);
    game.aiKnowledge.playerShots.add(aiKey);

    if (aiShot.result === "hit") {
      game.aiKnowledge.pendingHits.add(aiKey);
    } else if (aiShot.result === "sunk") {
      for (const cellKey of aiShot.shipCells) {
        game.aiKnowledge.pendingHits.delete(cellKey);
      }
    }

    aiMove = { row: aiRow, col: aiCol, result: aiShot.result };
  }

  if (allSunk(game.playerState.shipStates)) {
    game.status = "lose";
  }

  return res.json({
    result: playerAttack.result,
    aiMove,
    gameStatus: game.status,
    ...gameSummary(game),
  });
});

module.exports = router;
