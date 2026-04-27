const statusEl = document.getElementById("status");
const gridEl = document.getElementById("tttGrid");
const restartBtn = document.getElementById("restartBtn");
const scoreboardEl = document.getElementById("scoreboard");
const voiceBtn = document.getElementById("voiceBtn");
const voiceStatusEl = document.getElementById("voiceStatus");

const scoreKey = "hub_tictactoe_score";
let score = JSON.parse(localStorage.getItem(scoreKey) || '{"wins":0,"losses":0,"draws":0}');
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const recognition = SpeechRecognition ? new SpeechRecognition() : null;

let state = {
  gameId: null,
  board: Array.from({ length: 9 }, () => ""),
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
  scoreboardEl.textContent = `Wins: ${score.wins}  |  Losses: ${score.losses}  |  Draws: ${score.draws}`;
}

function setStatus(message) {
  statusEl.textContent = message;
  if (state.gameStatus === "win") {
    statusEl.style.borderColor = "#22c55e";
  } else if (state.gameStatus === "lose") {
    statusEl.style.borderColor = "#ef4444";
  } else if (state.gameStatus === "draw") {
    statusEl.style.borderColor = "#94a3b8";
  } else {
    statusEl.style.borderColor = "#334155";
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

function render() {
  gridEl.innerHTML = "";
  state.board.forEach((cell, index) => {
    const btn = document.createElement("button");
    btn.className = "ttt-cell";
    btn.textContent = cell || String(index + 1);
    if (!cell) btn.classList.add("numbered");
    const disabled = state.gameStatus !== "playing" || cell !== "";
    btn.disabled = disabled;
    btn.addEventListener("click", () => onMove(index));
    gridEl.appendChild(btn);
  });

  if (state.gameStatus === "playing") setStatus("Status: Your turn");
  else if (state.gameStatus === "win") setStatus("Status: You won");
  else if (state.gameStatus === "lose") setStatus("Status: AI won");
  else setStatus("Status: Draw");
}

async function newGame() {
  const data = await api("/api/tictactoe/new");
  state.gameId = data.gameId;
  state.board = data.board;
  state.gameStatus = data.gameStatus;
  render();
  setVoiceStatus('say "play" followed by a cell number.');
}

async function onMove(cell) {
  if (state.gameStatus !== "playing") return;
  if (state.board[cell] !== "") {
    announceUnavailableMove();
    return;
  }
  try {
    const previous = state.gameStatus;
    const data = await api("/api/tictactoe/move", { gameId: state.gameId, cell });
    state.board = data.board;
    state.gameStatus = data.gameStatus;
    render();

    if (previous === "playing" && state.gameStatus === "win") {
      score.wins += 1;
      saveScore();
      drawScore();
    } else if (previous === "playing" && state.gameStatus === "lose") {
      score.losses += 1;
      saveScore();
      drawScore();
    } else if (previous === "playing" && state.gameStatus === "draw") {
      score.draws += 1;
      saveScore();
      drawScore();
    }
  } catch (error) {
    setStatus(`Error: ${error.message}`);
    if (/already/i.test(error.message)) announceUnavailableMove();
  }
}

function playVoiceMove(command) {
  const moveNumber = parsePlayCommand(command);
  if (!moveNumber || moveNumber < 1 || moveNumber > state.board.length) {
    const message = 'Say a play like "play 2".';
    setVoiceStatus(message);
    speak(message);
    return;
  }

  const cell = moveNumber - 1;
  if (state.gameStatus !== "playing" || state.board[cell] !== "") {
    announceUnavailableMove();
    return;
  }

  setVoiceStatus(`playing block ${moveNumber}.`);
  onMove(cell);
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
  setVoiceStatus('listening for "play" and a number.');
  recognition.start();
}

restartBtn.addEventListener("click", () => {
  newGame().catch((error) => setStatus(`Error: ${error.message}`));
});

voiceBtn.addEventListener("click", startVoiceMove);

if (recognition) {
  recognition.addEventListener("result", (event) => {
    const command = event.results[0][0].transcript;
    setVoiceStatus(`heard "${command}".`);
    playVoiceMove(command);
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
