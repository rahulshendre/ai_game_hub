const frame = document.getElementById("gameFrame");
const loading = document.getElementById("loading");
const emptyState = document.getElementById("emptyState");
const cards = document.querySelectorAll(".game-card");
const themeToggle = document.getElementById("themeToggle");
const THEME_KEY = "gameHubTheme";
const DARK_THEME = "dark";
const LIGHT_THEME = "light";

function getSavedTheme() {
  const savedTheme = localStorage.getItem(THEME_KEY);
  if (savedTheme === DARK_THEME || savedTheme === LIGHT_THEME) return savedTheme;
  return DARK_THEME;
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem(THEME_KEY, theme);
  if (themeToggle) {
    themeToggle.textContent = theme === DARK_THEME ? "Light mode" : "Dark mode";
  }

  const frameDocument = frame.contentDocument;
  if (frameDocument) {
    frameDocument.documentElement.setAttribute("data-theme", theme);
  }
}

function setLoading(isLoading) {
  loading.classList.toggle("visible", isLoading);
}

function loadGame(src) {
  setLoading(true);
  frame.style.display = "none";
  emptyState.style.display = "none";

  frame.onload = () => {
    applyTheme(getSavedTheme());
    setLoading(false);
    frame.style.display = "block";
  };
  frame.src = src;
}

if (themeToggle) {
  themeToggle.addEventListener("click", () => {
    const currentTheme = getSavedTheme();
    const nextTheme = currentTheme === DARK_THEME ? LIGHT_THEME : DARK_THEME;
    applyTheme(nextTheme);
  });
}

applyTheme(getSavedTheme());

cards.forEach((card) => {
  card.addEventListener("click", () => {
    cards.forEach((node) => node.classList.remove("active"));
    card.classList.add("active");
    const src = card.getAttribute("data-game");
    if (src) loadGame(src);
  });
});
