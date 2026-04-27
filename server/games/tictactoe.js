const express = require("express");
const crypto = require("crypto");

const router = express.Router();
const games = new Map();

const WIN_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

function winnerOf(board) {
  for (const [a, b, c] of WIN_LINES) {
    if (board[a] && board[a] === board[b] && board[b] === board[c]) {
      return board[a];
    }
  }
  return null;
}

function isDraw(board) {
  return board.every((cell) => cell !== "") && !winnerOf(board);
}

function minimax(board, maximizing, depth = 0) {
  const winner = winnerOf(board);
  if (winner === "O") return { score: 10 - depth, move: null };
  if (winner === "X") return { score: depth - 10, move: null };
  if (isDraw(board)) return { score: 0, move: null };

  let bestMove = null;
  if (maximizing) {
    let bestScore = -Infinity;
    for (let i = 0; i < 9; i += 1) {
      if (board[i] !== "") continue;
      board[i] = "O";
      const result = minimax(board, false, depth + 1);
      board[i] = "";
      if (result.score > bestScore) {
        bestScore = result.score;
        bestMove = i;
      }
    }
    return { score: bestScore, move: bestMove };
  }

  let bestScore = Infinity;
  for (let i = 0; i < 9; i += 1) {
    if (board[i] !== "") continue;
    board[i] = "X";
    const result = minimax(board, true, depth + 1);
    board[i] = "";
    if (result.score < bestScore) {
      bestScore = result.score;
      bestMove = i;
    }
  }
  return { score: bestScore, move: bestMove };
}

function createGame() {
  const game = {
    id: crypto.randomUUID(),
    board: Array.from({ length: 9 }, () => ""),
    status: "playing",
    winner: null,
  };
  games.set(game.id, game);
  return game;
}

function responseFor(game, aiMove = null) {
  return {
    gameId: game.id,
    board: game.board,
    aiMove,
    gameStatus: game.status,
    winner: game.winner,
  };
}

router.post("/new", (req, res) => {
  const game = createGame();
  res.json(responseFor(game));
});

router.post("/move", (req, res) => {
  const { gameId, cell } = req.body;
  const game = games.get(gameId);
  if (!game) return res.status(404).json({ error: "Game not found" });
  if (typeof cell !== "number" || cell < 0 || cell > 8) {
    return res.status(400).json({ error: "Invalid cell" });
  }
  if (game.status !== "playing") {
    return res.json(responseFor(game));
  }
  if (game.board[cell] !== "") {
    return res.status(400).json({ error: "Cell already taken" });
  }

  game.board[cell] = "X";
  let winner = winnerOf(game.board);
  if (winner === "X") {
    game.status = "win";
    game.winner = "human";
    return res.json(responseFor(game));
  }
  if (isDraw(game.board)) {
    game.status = "draw";
    game.winner = "draw";
    return res.json(responseFor(game));
  }

  const { move } = minimax(game.board, true);
  let aiMove = null;
  if (move !== null) {
    game.board[move] = "O";
    aiMove = move;
  }

  winner = winnerOf(game.board);
  if (winner === "O") {
    game.status = "lose";
    game.winner = "ai";
  } else if (isDraw(game.board)) {
    game.status = "draw";
    game.winner = "draw";
  }

  return res.json(responseFor(game, aiMove));
});

module.exports = router;
