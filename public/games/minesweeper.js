const gridEl = document.getElementById("mineGrid");
const statusEl = document.getElementById("status");
const restartBtn = document.getElementById("restartBtn");
const scoreboardEl = document.getElementById("scoreboard");
const aiHintBtn = document.getElementById("aiHintBtn");
const aiMoveBtn = document.getElementById("aiMoveBtn");
const aiInfoEl = document.getElementById("aiInfo");
const voiceBtn = document.getElementById("voiceBtn");
const voiceStatusEl = document.getElementById("voiceStatus");

const scoreKey = "hub_minesweeper_score";
let score = JSON.parse(localStorage.getItem(scoreKey) || '{"wins":0,"losses":0}');
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const recognition = SpeechRecognition ? new SpeechRecognition() : null;

let state = {
  gameId: null,
  boardSize: 9,
  board: [],
  gameStatus: "playing",
};

let listening = false;

if (recognition) {
  recognition.lang = "en-US";
  recognition.interimResults = false;
  recognition.continuous = false;
}

function saveScore() {
  localStorage.setItem(scoreKey, JSON.stringify(score));
}

function drawScore() {
  scoreboardEl.textContent = `Wins: ${score.wins}  |  Losses: ${score.losses}`;
}

function numberColor(value) {
  const colors = {
    1: "#60a5fa",
    2: "#34d399",
    3: "#f97316",
    4: "#a78bfa",
    5: "#f43f5e",
    6: "#22d3ee",
    7: "#e2e8f0",
    8: "#facc15",
  };
  return colors[value] || "#e2e8f0";
}

function speak(message) {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(new SpeechSynthesisUtterance(message));
}

function setVoiceStatus(message) {
  voiceStatusEl.textContent = `Voice: ${message}`;
}

function parseVoiceCommand(command) {
  const match = command.toLowerCase().match(/\b(flag|reveal|open|move)\s+(\d+)\b/);
  if (!match) return null;
  return {
    action: match[1] === "open" || match[1] === "move" ? "reveal" : match[1],
    moveNumber: Number(match[2]),
  };
}

function announceUnavailableMove() {
  const message = "play other move, move already played";
  setVoiceStatus(message);
  speak(message);
}

function announceVoiceMessage(message) {
  setVoiceStatus(message);
  speak(message);
}

function cellNumberToPosition(moveNumber) {
  const index = moveNumber - 1;
  return {
    row: Math.floor(index / state.boardSize),
    col: index % state.boardSize,
  };
}

function renderBoard() {
  gridEl.style.gridTemplateColumns = `repeat(${state.boardSize}, 30px)`;
  gridEl.innerHTML = "";

  state.board.forEach((row, r) => {
    row.forEach((cell, c) => {
      const btn = document.createElement("button");
      btn.className = "cell";
      btn.dataset.row = String(r);
      btn.dataset.col = String(c);

      if (cell === "H") {
        btn.classList.add("hidden");
        btn.classList.add("numbered");
        btn.textContent = String(r * state.boardSize + c + 1);
      } else if (cell === "F") {
        btn.classList.add("hidden", "flagged");
        btn.textContent = "F";
      } else {
        btn.classList.add("revealed");
        if (cell === "M") {
          btn.classList.add("hit");
          btn.textContent = "*";
        } else if (cell === "0") {
          btn.textContent = "";
        } else {
          btn.textContent = cell;
          btn.style.color = numberColor(Number(cell));
        }
      }

      btn.addEventListener("click", () => onReveal(r, c));
      btn.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        onFlag(r, c);
      });

      gridEl.appendChild(btn);
    });
  });
}

function setStatus() {
  if (state.gameStatus === "playing") {
    statusEl.textContent = "Status: Playing";
    statusEl.style.borderColor = "#334155";
  } else if (state.gameStatus === "win") {
    statusEl.textContent = "Status: You Win";
    statusEl.style.borderColor = "#22c55e";
  } else {
    statusEl.textContent = "Status: You Hit a Mine";
    statusEl.style.borderColor = "#ef4444";
  }
}

function setAIInfo(message) {
  aiInfoEl.textContent = `AI: ${message}`;
}

function applyOutcome(previousStatus) {
  if (previousStatus === "playing" && state.gameStatus === "win") {
    score.wins += 1;
    saveScore();
    drawScore();
  } else if (previousStatus === "playing" && state.gameStatus === "lose") {
    score.losses += 1;
    saveScore();
    drawScore();
  }
}

async function api(path, payload = {}) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error || "Request failed");
  }
  return response.json();
}

async function newGame() {
  statusEl.textContent = "Loading game...";
  setAIInfo("Analyzing...");
  const data = await api("/api/minesweeper/new");
  state.gameId = data.gameId;
  state.boardSize = data.boardSize;
  state.gameStatus = "playing";
  state.board = Array.from({ length: state.boardSize }, () =>
    Array.from({ length: state.boardSize }, () => "H")
  );
  renderBoard();
  setStatus();
  setAIInfo("Ready. Use AI Hint or AI Move.");
  setVoiceStatus('say "flag 3" or "reveal 3".');
}

async function onReveal(row, col) {
  if (state.gameStatus !== "playing") return;
  if (state.board[row][col] !== "H") {
    announceUnavailableMove();
    return;
  }
  const data = await api("/api/minesweeper/reveal", { gameId: state.gameId, row, col });
  state.board = data.board;
  const previousStatus = state.gameStatus;
  state.gameStatus = data.gameStatus;
  renderBoard();
  setStatus();
  applyOutcome(previousStatus);
}

async function playVoiceCommand(command) {
  const parsedCommand = parseVoiceCommand(command);
  const maxMove = state.boardSize * state.boardSize;
  if (
    !parsedCommand ||
    !parsedCommand.moveNumber ||
    parsedCommand.moveNumber < 1 ||
    parsedCommand.moveNumber > maxMove
  ) {
    announceVoiceMessage(`Say flag or reveal with a number from 1 to ${maxMove}.`);
    return;
  }

  const { action, moveNumber } = parsedCommand;
  const { row, col } = cellNumberToPosition(moveNumber);
  const cell = state.board[row][col];

  if (state.gameStatus !== "playing") {
    announceUnavailableMove();
    return;
  }

  if (action === "flag") {
    if (cell !== "H" && cell !== "F") {
      announceUnavailableMove();
      return;
    }

    setVoiceStatus(`${cell === "F" ? "removing flag from" : "flagging"} block ${moveNumber}.`);
    await onFlag(row, col);
    return;
  }

  if (cell === "F") {
    announceVoiceMessage(`block ${moveNumber} is flagged. say flag ${moveNumber} to unflag first.`);
    return;
  }

  if (cell !== "H") {
    announceUnavailableMove();
    return;
  }

  setVoiceStatus(`revealing block ${moveNumber}.`);
  await onReveal(row, col);
}

function startVoiceMove() {
  if (!recognition) {
    const message = "speech recognition is not supported in this browser.";
    setVoiceStatus(message);
    speak(message);
    return;
  }
  if (listening) return;
  listening = true;
  voiceBtn.textContent = "Listening...";
  setVoiceStatus('listening for "flag" or "reveal" and a number.');
  recognition.start();
}

async function onFlag(row, col) {
  if (state.gameStatus !== "playing") return;
  const data = await api("/api/minesweeper/flag", { gameId: state.gameId, row, col });
  state.board = data.board;
  state.gameStatus = data.gameStatus;
  renderBoard();
  setStatus();
}

function describeMove(move) {
  if (!move) return "No move.";
  const confidence = typeof move.confidence === "number" ? ` | confidence ${(move.confidence * 100).toFixed(0)}%` : "";
  return `${move.action.toUpperCase()} (${move.row},${move.col})${confidence}`;
}

async function onAIHint() {
  if (state.gameStatus !== "playing") return;
  const data = await api("/api/minesweeper/ai-hint", { gameId: state.gameId });
  if (!data.move) {
    setAIInfo(data.message || "No hint available.");
    return;
  }
  setAIInfo(`${describeMove(data.move)} | ${data.message}`);
}

async function onAIMove() {
  if (state.gameStatus !== "playing") return;
  const previousStatus = state.gameStatus;
  const data = await api("/api/minesweeper/ai-move", { gameId: state.gameId });
  state.board = data.board;
  state.gameStatus = data.gameStatus;
  renderBoard();
  setStatus();
  applyOutcome(previousStatus);
  if (data.move) {
    setAIInfo(`${describeMove(data.move)} | ${data.message}`);
  } else {
    setAIInfo(data.message || "No AI move.");
  }
}

restartBtn.addEventListener("click", () => {
  newGame().catch((error) => {
    statusEl.textContent = `Error: ${error.message}`;
  });
});
aiHintBtn.addEventListener("click", () => {
  onAIHint().catch((error) => {
    setAIInfo(`Error: ${error.message}`);
  });
});
aiMoveBtn.addEventListener("click", () => {
  onAIMove().catch((error) => {
    setAIInfo(`Error: ${error.message}`);
  });
});
voiceBtn.addEventListener("click", startVoiceMove);

if (recognition) {
  recognition.addEventListener("result", (event) => {
    const command = event.results[0][0].transcript;
    setVoiceStatus(`heard "${command}".`);
    playVoiceCommand(command).catch((error) => {
      announceVoiceMessage(`Error: ${error.message}`);
    });
  });

  recognition.addEventListener("error", (event) => {
    setVoiceStatus(`could not hear a move (${event.error}).`);
  });

  recognition.addEventListener("end", () => {
    listening = false;
    voiceBtn.textContent = "Voice Move";
  });
} else {
  voiceBtn.disabled = true;
  setVoiceStatus("speech recognition is not supported in this browser.");
}

drawScore();
newGame().catch((error) => {
  statusEl.textContent = `Error: ${error.message}`;
});
