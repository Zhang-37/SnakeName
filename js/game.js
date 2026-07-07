(function () {
  "use strict";

  // ── DOM ──────────────────────────────────────────────────────────
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");
  const scoreEl = document.getElementById("score");
  const highScoreEl = document.getElementById("high-score");
  const lengthEl = document.getElementById("length");
  const levelEl = document.getElementById("level");
  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlay-title");
  const overlayMessage = document.getElementById("overlay-message");
  const overlaySub = document.getElementById("overlay-sub");
  const countdownEl = document.getElementById("countdown");
  const startBtn = document.getElementById("start-btn");
  const scorePopup = document.getElementById("score-popup");
  const settingsBtn = document.getElementById("settings-btn");
  const settingsPanel = document.getElementById("settings-panel");
  const settingsClose = document.getElementById("settings-close");
  const difficultySelect = document.getElementById("difficulty-select");
  const wrapWallsCheck = document.getElementById("wrap-walls");
  const soundCheck = document.getElementById("sound-enabled");
  const showGridCheck = document.getElementById("show-grid");

  // ── Constants ────────────────────────────────────────────────────
  const GRID = 20;
  const CELL = canvas.width / GRID;
  const STORAGE_KEY = "snake-game-v2";

  const DIFFICULTY = {
    easy: { baseTick: 160, speedUp: 6, label: "简单" },
    normal: { baseTick: 120, speedUp: 5, label: "普通" },
    hard: { baseTick: 85, speedUp: 4, label: "困难" },
  };

  const COLORS = {
    bg: "#1a2332",
    grid: "rgba(45, 58, 79, 0.35)",
    snakeHead: "#4ade80",
    snakeBody: "#22c55e",
    snakeBodyAlt: "#16a34a",
    food: "#fb923c",
    foodGlow: "rgba(251, 146, 60, 0.4)",
    eyes: "#0f1419",
    deathFlash: "rgba(248, 113, 113, 0.35)",
  };

  // ── State ────────────────────────────────────────────────────────
  let snake, direction, nextDirection, food, score, highScore, level;
  let gameLoop = null;
  let state = "idle";
  let settings = loadSettings();
  let foodPulse = 0;
  let deathFlash = 0;
  let lastTick = 0;
  let tickInterval = DIFFICULTY.normal.baseTick;
  let directionQueue = [];
  let audioCtx = null;

  // ── Persistence ──────────────────────────────────────────────────
  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      return {
        highScore: saved.highScore || 0,
        difficulty: saved.difficulty || "normal",
        wrapWalls: saved.wrapWalls || false,
        sound: saved.sound !== false,
        showGrid: saved.showGrid !== false,
      };
    } catch {
      return { highScore: 0, difficulty: "normal", wrapWalls: false, sound: true, showGrid: true };
    }
  }

  function saveSettings() {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        highScore,
        difficulty: settings.difficulty,
        wrapWalls: settings.wrapWalls,
        sound: settings.sound,
        showGrid: settings.showGrid,
      })
    );
  }

  function applySettingsToUI() {
    difficultySelect.value = settings.difficulty;
    wrapWallsCheck.checked = settings.wrapWalls;
    soundCheck.checked = settings.sound;
    showGridCheck.checked = settings.showGrid;
    highScoreEl.textContent = highScore;
  }

  // ── Audio ────────────────────────────────────────────────────────
  function ensureAudio() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
  }

  function playTone(freq, duration, type = "sine", volume = 0.12) {
    if (!settings.sound) return;
    ensureAudio();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(volume, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  }

  function playEatSound() {
    playTone(520, 0.08, "sine", 0.1);
    setTimeout(() => playTone(680, 0.1, "sine", 0.08), 60);
  }

  function playLevelUpSound() {
    [523, 659, 784].forEach((f, i) => setTimeout(() => playTone(f, 0.12, "square", 0.07), i * 80));
  }

  function playGameOverSound() {
    playTone(200, 0.3, "sawtooth", 0.1);
    setTimeout(() => playTone(150, 0.4, "sawtooth", 0.08), 200);
  }

  function playStartSound() {
    playTone(440, 0.1, "sine", 0.08);
    setTimeout(() => playTone(550, 0.15, "sine", 0.08), 100);
  }

  // ── Game Logic ───────────────────────────────────────────────────
  function getTickInterval() {
    const diff = DIFFICULTY[settings.difficulty];
    const reduction = Math.min(level - 1, 12) * diff.speedUp;
    return Math.max(diff.baseTick - reduction, 50);
  }

  function initGame() {
    const mid = Math.floor(GRID / 2);
    snake = [
      { x: mid, y: mid },
      { x: mid - 1, y: mid },
      { x: mid - 2, y: mid },
    ];
    direction = { x: 1, y: 0 };
    nextDirection = { x: 1, y: 0 };
    directionQueue = [];
    score = 0;
    level = 1;
    tickInterval = getTickInterval();
    foodPulse = 0;
    deathFlash = 0;
    lastTick = performance.now();
    updateHUD();
    spawnFood();
  }

  function updateHUD() {
    scoreEl.textContent = score;
    lengthEl.textContent = snake ? snake.length : 3;
    levelEl.textContent = level;
  }

  function spawnFood() {
    const occupied = new Set(snake.map((s) => `${s.x},${s.y}`));
    let pos;
    let attempts = 0;
    do {
      pos = {
        x: Math.floor(Math.random() * GRID),
        y: Math.floor(Math.random() * GRID),
      };
      attempts++;
    } while (occupied.has(`${pos.x},${pos.y}`) && attempts < 500);
    food = pos;
  }

  function showOverlay(title, message, opts = {}) {
    const { showBtn = true, sub = "", showCountdown = false } = opts;
    overlayTitle.textContent = title;
    overlayMessage.textContent = message;
    overlaySub.textContent = sub;
    overlaySub.classList.toggle("hidden", !sub);
    countdownEl.classList.toggle("hidden", !showCountdown);
    startBtn.textContent =
      state === "gameover" ? "再来一局" : state === "paused" ? "继续游戏" : "开始游戏";
    startBtn.style.display = showBtn && !showCountdown ? "inline-block" : "none";
    overlay.classList.remove("hidden");
  }

  function hideOverlay() {
    overlay.classList.add("hidden");
  }

  function showScorePopup(points) {
    scorePopup.textContent = `+${points}`;
    scorePopup.classList.remove("hidden");
    scorePopup.classList.add("animate");
    setTimeout(() => {
      scorePopup.classList.remove("animate");
      scorePopup.classList.add("hidden");
    }, 600);
  }

  function runCountdown(callback) {
    let count = 3;
    state = "countdown";
    showOverlay("准备好了吗", "", { showBtn: false, showCountdown: true });
    countdownEl.textContent = count;

    const timer = setInterval(() => {
      count--;
      if (count > 0) {
        countdownEl.textContent = count;
        playTone(440 + (3 - count) * 80, 0.08, "sine", 0.06);
      } else {
        clearInterval(timer);
        countdownEl.textContent = "GO!";
        playStartSound();
        setTimeout(() => {
          hideOverlay();
          callback();
        }, 400);
      }
    }, 600);
  }

  function startGame() {
    initGame();
    runCountdown(() => {
      state = "playing";
      lastTick = performance.now();
      if (gameLoop) cancelAnimationFrame(gameLoop);
      gameLoop = requestAnimationFrame(loop);
    });
  }

  function pauseGame() {
    if (state !== "playing") return;
    state = "paused";
    cancelAnimationFrame(gameLoop);
    gameLoop = null;
    showOverlay("已暂停", "按空格键或点击按钮继续", { showBtn: true });
  }

  function resumeGame() {
    if (state !== "paused") return;
    state = "playing";
    hideOverlay();
    lastTick = performance.now();
    gameLoop = requestAnimationFrame(loop);
  }

  function gameOver() {
    state = "gameover";
    cancelAnimationFrame(gameLoop);
    gameLoop = null;
    deathFlash = 1;
    playGameOverSound();
    draw();

    const isNewRecord = score > highScore;
    if (isNewRecord) {
      highScore = score;
      highScoreEl.textContent = highScore;
      saveSettings();
    }

    const diff = DIFFICULTY[settings.difficulty];
    showOverlay(
      isNewRecord ? "🎉 新纪录！" : "游戏结束",
      `得分：${score}`,
      {
        showBtn: true,
        sub: `长度 ${snake.length} · 等级 ${level} · ${diff.label}模式${isNewRecord ? " · 恭喜打破纪录！" : ""}`,
      }
    );
  }

  function setDirection(dx, dy) {
    if (state !== "playing") return;
    const last = directionQueue.length
      ? directionQueue[directionQueue.length - 1]
      : nextDirection;
    if (dx === -last.x && dy === -last.y) return;
    if (directionQueue.length < 2) {
      directionQueue.push({ x: dx, y: dy });
    }
  }

  function wrapPosition(pos) {
    return {
      x: ((pos.x % GRID) + GRID) % GRID,
      y: ((pos.y % GRID) + GRID) % GRID,
    };
  }

  function tick() {
    if (directionQueue.length) {
      nextDirection = directionQueue.shift();
    }
    direction = nextDirection;

    const head = snake[0];
    let newHead = { x: head.x + direction.x, y: head.y + direction.y };

    if (settings.wrapWalls) {
      newHead = wrapPosition(newHead);
    } else if (
      newHead.x < 0 ||
      newHead.x >= GRID ||
      newHead.y < 0 ||
      newHead.y >= GRID
    ) {
      gameOver();
      return;
    }

    if (snake.some((s) => s.x === newHead.x && s.y === newHead.y)) {
      gameOver();
      return;
    }

    snake.unshift(newHead);

    if (newHead.x === food.x && newHead.y === food.y) {
      score++;
      showScorePopup(1);
      playEatSound();

      const newLevel = Math.floor(score / 5) + 1;
      if (newLevel > level) {
        level = newLevel;
        tickInterval = getTickInterval();
        playLevelUpSound();
        levelEl.textContent = level;
      }

      scoreEl.textContent = score;
      lengthEl.textContent = snake.length;
      spawnFood();
    } else {
      snake.pop();
    }

    lengthEl.textContent = snake.length;
  }

  function loop(now) {
    if (state !== "playing") return;

    foodPulse += 0.08;

    if (now - lastTick >= tickInterval) {
      tick();
      lastTick = now;
    }

    draw();
    gameLoop = requestAnimationFrame(loop);
  }

  // ── Rendering ────────────────────────────────────────────────────
  function drawRoundedRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  }

  function drawGrid() {
    if (!settings.showGrid) return;
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 0.5;
    for (let i = 0; i <= GRID; i++) {
      ctx.beginPath();
      ctx.moveTo(i * CELL, 0);
      ctx.lineTo(i * CELL, canvas.height);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * CELL);
      ctx.lineTo(canvas.width, i * CELL);
      ctx.stroke();
    }
  }

  function drawFood() {
    const pulse = Math.sin(foodPulse) * 0.15 + 1;
    const pad = 2;
    const size = (CELL - pad * 2) * pulse;
    const offset = (CELL - pad * 2 - size) / 2;
    const px = food.x * CELL + pad + offset;
    const py = food.y * CELL + pad + offset;

    ctx.fillStyle = COLORS.foodGlow;
    ctx.beginPath();
    ctx.arc(food.x * CELL + CELL / 2, food.y * CELL + CELL / 2, CELL * 0.55 * pulse, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = COLORS.food;
    drawRoundedRect(px, py, size, size, 6);

    ctx.fillStyle = "rgba(255,255,255,0.35)";
    drawRoundedRect(px + 2, py + 2, size * 0.35, size * 0.35, 3);
  }

  function drawSnake() {
    snake.forEach((seg, i) => {
      const isHead = i === 0;
      const pad = 1;
      const size = CELL - pad * 2;
      const px = seg.x * CELL + pad;
      const py = seg.y * CELL + pad;
      const color = isHead ? COLORS.snakeHead : i % 2 === 0 ? COLORS.snakeBody : COLORS.snakeBodyAlt;

      ctx.fillStyle = color;
      drawRoundedRect(px, py, size, size, isHead ? 6 : 4);
    });
    drawEyes();
  }

  function drawEyes() {
    if (!snake.length) return;
    const head = snake[0];
    const cx = head.x * CELL + CELL / 2;
    const cy = head.y * CELL + CELL / 2;
    const eyeOffset = 3;
    let ex1, ey1, ex2, ey2;

    if (direction.x === 1) {
      ex1 = cx + 3; ey1 = cy - eyeOffset;
      ex2 = cx + 3; ey2 = cy + eyeOffset;
    } else if (direction.x === -1) {
      ex1 = cx - 3; ey1 = cy - eyeOffset;
      ex2 = cx - 3; ey2 = cy + eyeOffset;
    } else if (direction.y === -1) {
      ex1 = cx - eyeOffset; ey1 = cy - 3;
      ex2 = cx + eyeOffset; ey2 = cy - 3;
    } else {
      ex1 = cx - eyeOffset; ey1 = cy + 3;
      ex2 = cx + eyeOffset; ey2 = cy + 3;
    }

    ctx.fillStyle = COLORS.eyes;
    ctx.beginPath();
    ctx.arc(ex1, ey1, 2.2, 0, Math.PI * 2);
    ctx.arc(ex2, ey2, 2.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(ex1 + 0.5, ey1 - 0.5, 0.8, 0, Math.PI * 2);
    ctx.arc(ex2 + 0.5, ey2 - 0.5, 0.8, 0, Math.PI * 2);
    ctx.fill();
  }

  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    drawGrid();
    drawFood();
    drawSnake();

    if (deathFlash > 0) {
      ctx.fillStyle = COLORS.deathFlash;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      deathFlash -= 0.05;
    }
  }

  // ── Input ────────────────────────────────────────────────────────
  function handleKey(e) {
    const key = e.key.toLowerCase();

    if (key === " " || key === "spacebar") {
      e.preventDefault();
      if (state === "idle" || state === "gameover") startGame();
      else if (state === "playing") pauseGame();
      else if (state === "paused") resumeGame();
      return;
    }

    if (state === "playing") {
      switch (key) {
        case "arrowup": case "w": setDirection(0, -1); break;
        case "arrowdown": case "s": setDirection(0, 1); break;
        case "arrowleft": case "a": setDirection(-1, 0); break;
        case "arrowright": case "d": setDirection(1, 0); break;
      }
    }
  }

  function setupTouchSwipe() {
    let touchStart = null;
    const MIN_SWIPE = 30;

    canvas.addEventListener("touchstart", (e) => {
      e.preventDefault();
      const t = e.touches[0];
      touchStart = { x: t.clientX, y: t.clientY };
    }, { passive: false });

    canvas.addEventListener("touchend", (e) => {
      e.preventDefault();
      if (!touchStart) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - touchStart.x;
      const dy = t.clientY - touchStart.y;
      touchStart = null;

      if (Math.abs(dx) < MIN_SWIPE && Math.abs(dy) < MIN_SWIPE) return;

      if (state === "idle" || state === "gameover") {
        startGame();
        return;
      }

      if (Math.abs(dx) > Math.abs(dy)) {
        setDirection(dx > 0 ? 1 : -1, 0);
      } else {
        setDirection(0, dy > 0 ? 1 : -1);
      }
    }, { passive: false });
  }

  function setupDPad() {
    const holdTimers = new Map();

    document.querySelectorAll(".d-pad").forEach((btn) => {
      const map = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
      const [dx, dy] = map[btn.dataset.dir];

      const apply = () => {
        if (state === "idle" || state === "gameover") startGame();
        else setDirection(dx, dy);
      };

      btn.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        apply();
        holdTimers.set(btn, setInterval(apply, 120));
      });

      const stopHold = () => {
        const timer = holdTimers.get(btn);
        if (timer) {
          clearInterval(timer);
          holdTimers.delete(btn);
        }
      };

      btn.addEventListener("pointerup", stopHold);
      btn.addEventListener("pointerleave", stopHold);
      btn.addEventListener("pointercancel", stopHold);
    });
  }

  // ── Settings Panel ───────────────────────────────────────────────
  function openSettings() {
    if (state === "playing") pauseGame();
    settingsPanel.classList.remove("hidden");
  }

  function closeSettings() {
    settingsPanel.classList.add("hidden");
  }

  function bindSettings() {
    settingsBtn.addEventListener("click", openSettings);
    settingsClose.addEventListener("click", closeSettings);
    settingsPanel.querySelector(".settings-backdrop").addEventListener("click", closeSettings);

    difficultySelect.addEventListener("change", () => {
      settings.difficulty = difficultySelect.value;
      saveSettings();
    });
    wrapWallsCheck.addEventListener("change", () => {
      settings.wrapWalls = wrapWallsCheck.checked;
      saveSettings();
    });
    soundCheck.addEventListener("change", () => {
      settings.sound = soundCheck.checked;
      saveSettings();
    });
    showGridCheck.addEventListener("change", () => {
      settings.showGrid = showGridCheck.checked;
      saveSettings();
      draw();
    });
  }

  // ── Init ─────────────────────────────────────────────────────────
  function init() {
    highScore = settings.highScore;
    applySettingsToUI();
    bindSettings();
    document.addEventListener("keydown", handleKey);
    startBtn.addEventListener("click", () => {
      if (state === "idle" || state === "gameover") startGame();
      else if (state === "paused") resumeGame();
    });
    setupDPad();
    setupTouchSwipe();
    initGame();
    draw();
    showOverlay(
      "准备开始",
      "按空格键或点击开始游戏",
      { sub: `${DIFFICULTY[settings.difficulty].label}模式 · 每吃 5 个食物升一级` }
    );
  }

  init();
})();
