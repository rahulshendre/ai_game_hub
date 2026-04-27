const statusEl = document.getElementById("status");
const restartBtn = document.getElementById("restartBtn");
const playerGrid = document.getElementById("playerGrid");
const enemyGrid = document.getElementById("enemyGrid");
const playerSunkEl = document.getElementById("playerSunk");
const enemySunkEl = document.getElementById("enemySunk");
const scoreboardEl = document.getElementById("scoreboard");
const voiceBtn = document.getElementById("voiceBtn");
const voiceStatusEl = document.getElementById("voiceStatus");

const scoreKey = "hub_battleship_score";
let score = JSON.parse(localStorage.getItem(scoreKey) || '{"wins":0,"losses":0}');
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const recognition = SpeechRecognition ? new SpeechRecognition() : null;

let state = {
  gameId: null,
  boardSize: 10,
  playerBoard: [],
  enemyBoard: [],
  gameStatus: "playing",
  enemySunkShips: [],
  playerSunkShips: [],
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

function setStatus(extra = "") {
  if (state.gameStatus === "playing") {
    statusEl.textContent = extra ? `Status: ${extra}` : "Status: Playing";
    statusEl.style.borderColor = "#334155";
  } else if (state.gameStatus === "win") {
    statusEl.textContent = "Status: You Won";
    statusEl.style.borderColor = "#22c55e";
  } else {
    statusEl.textContent = "Status: You Lost";
    statusEl.style.borderColor = "#ef4444";
  }
}

function speak(message) {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(new SpeechSynthesisUtterance(message));
}

function setVoiceStatus(message) {
  voiceStatusEl.textContent = `Voice: ${message}`;
}

function parsePlayCommand(command) {
  const match = command.toLowerCase().match(/\bplay\s+(\d+)\b/);
  if (!match) return null;
  return Number(match[1]);
}

function announceUnavailableMove() {
  const message = "play other move, move already played";
  setVoiceStatus(message);
  speak(message);
}

function cellNumberToPosition(cellNumber) {
  const index = cellNumber - 1;
  return {
    row: Math.floor(index / state.boardSize),
    col: index % state.boardSize,
  };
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

function renderGrid(element, board, mode) {
  element.style.gridTemplateColumns = `repeat(${state.boardSize}, 30px)`;
  element.innerHTML = "";

  board.forEach((row, r) => {
    row.forEach((cell, c) => {
      const btn = document.createElement("button");
      btn.className = "cell";
      if (mode === "enemy" && state.gameStatus === "playing" && cell === ".") {
        btn.classList.add("hidden");
        btn.classList.add("numbered");
        btn.textContent = String(r * state.boardSize + c + 1);
        btn.addEventListener("click", () => attack(r, c));
      }

      if (mode === "player") {
        if (cell === "S") {
          btn.classList.add("ship");
        } else if (cell === "X") {
          btn.classList.add("hit");
          btn.textContent = "X";
        } else if (cell === "O") {
          btn.classList.add("miss");
          btn.textContent = "o";
        }
      } else {
        if (cell === "X") {
          btn.classList.add("hit");
          btn.textContent = "X";
        } else if (cell === "O") {
          btn.classList.add("miss");
          btn.textContent = "o";
        }
      }

      element.appendChild(btn);
    });
  });
}

function render() {
  renderGrid(playerGrid, state.playerBoard, "player");
  renderGrid(enemyGrid, state.enemyBoard, "enemy");
  playerSunkEl.textContent = `Your sunk ships: ${state.playerSunkShips.join(", ") || "None"}`;
  enemySunkEl.textContent = `Enemy sunk ships: ${state.enemySunkShips.join(", ") || "None"}`;
}

function normalizeResult(result) {
  if (result === "hit") return "Hit";
  if (result === "miss") return "Miss";
  return "Sunk";
}

async function newGame() {
  statusEl.textContent = "Loading game...";
  const data = await api("/api/battleship/new");
  state.gameId = data.gameId;
  state.boardSize = data.boardSize;
  state.playerBoard = data.playerBoard;
  state.enemyBoard = data.enemyBoard;
  state.playerSunkShips = data.playerSunkShips;
  state.enemySunkShips = data.enemySunkShips;
  state.gameStatus = data.gameStatus;
  render();
  setStatus();
  setVoiceStatus('say "play" followed by an enemy block number.');
}

async function attack(row, col) {
  if (state.gameStatus !== "playing") return;
  if (state.enemyBoard[row][col] !== ".") {
    announceUnavailableMove();
    return;
  }
  try {
    const data = await api("/api/battleship/attack", { gameId: state.gameId, row, col });
    const previousStatus = state.gameStatus;
    state.playerBoard = data.playerBoard;
    state.enemyBoard = data.enemyBoard;
    state.playerSunkShips = data.playerSunkShips;
    state.enemySunkShips = data.enemySunkShips;
    state.gameStatus = data.gameStatus;

    let aiText = "";
    if (data.aiMove) {
      aiText = `, AI: (${data.aiMove.row},${data.aiMove.col}) ${normalizeResult(data.aiMove.result)}`;
    }
    setStatus(`You: ${normalizeResult(data.result)}${aiText}`);
    render();

    if (previousStatus === "playing" && state.gameStatus === "win") {
      score.wins += 1;
      saveScore();
      drawScore();
    } else if (previousStatus === "playing" && state.gameStatus === "lose") {
      score.losses += 1;
      saveScore();
      drawScore();
    }
  } catch (error) {
    setStatus(`Error: ${error.message}`);
    if (/already/i.test(error.message)) announceUnavailableMove();
  }
}

async function playVoiceAttack(command) {
  const cellNumber = parsePlayCommand(command);
  const maxCell = state.boardSize * state.boardSize;
  if (!cellNumber || cellNumber < 1 || cellNumber > maxCell) {
    const message = `Say play with a number from 1 to ${maxCell}.`;
    setVoiceStatus(message);
    speak(message);
    return;
  }

  const { row, col } = cellNumberToPosition(cellNumber);
  if (state.gameStatus !== "playing" || state.enemyBoard[row][col] !== ".") {
    announceUnavailableMove();
    return;
  }

  setVoiceStatus(`playing block ${cellNumber}.`);
  await attack(row, col);
}

function startVoicePlay() {
  if (!recognition) {
    const message = "speech recognition is not supported in this browser.";
    setVoiceStatus(message);
    speak(message);
    return;
  }
  if (listening) return;
  listening = true;
  voiceBtn.textContent = "Listening...";
  setVoiceStatus('listening for "play" and a number.');
  recognition.start();
}

restartBtn.addEventListener("click", () => {
  newGame().catch((error) => setStatus(`Error: ${error.message}`));
});

voiceBtn.addEventListener("click", startVoicePlay);

if (recognition) {
  recognition.addEventListener("result", (event) => {
    const command = event.results[0][0].transcript;
    setVoiceStatus(`heard "${command}".`);
    playVoiceAttack(command).catch((error) => {
      setVoiceStatus(`Error: ${error.message}`);
    });
  });

  recognition.addEventListener("error", (event) => {
    setVoiceStatus(`could not hear a play (${event.error}).`);
  });

  recognition.addEventListener("end", () => {
    listening = false;
    voiceBtn.textContent = "Voice Play";
  });
} else {
  voiceBtn.disabled = true;
  setVoiceStatus("speech recognition is not supported in this browser.");
}

drawScore();
newGame().catch((error) => setStatus(`Error: ${error.message}`));
