(() => {
  const ROWS = 10;
  const COLS = 14;
  const PRESETS = {
    river: {
      depot: { r: 4, c: 1 },
      shelter: { r: 5, c: 12 },
      hazards: [[2, 4, 1], [3, 6, 2], [4, 7, 3], [6, 8, 2], [7, 10, 1]],
      closures: [[2, 8], [3, 8], [4, 8], [7, 5]]
    },
    bridge: {
      depot: { r: 2, c: 1 },
      shelter: { r: 7, c: 12 },
      hazards: [[4, 5, 2], [5, 5, 2], [5, 6, 3], [6, 6, 2], [4, 9, 1]],
      closures: [[0, 7], [1, 7], [2, 7], [3, 7], [4, 7], [6, 7], [7, 7], [8, 7]]
    },
    flash: {
      depot: { r: 5, c: 1 },
      shelter: { r: 4, c: 12 },
      hazards: [
        [2, 5, 2], [3, 5, 3], [4, 5, 3], [5, 5, 2], [6, 5, 1],
        [3, 8, 1], [4, 8, 2], [5, 8, 3], [6, 8, 2], [7, 9, 1]
      ],
      closures: [[1, 6], [8, 4], [8, 5]]
    },
    clear: {
      depot: { r: 4, c: 1 },
      shelter: { r: 5, c: 12 },
      hazards: [],
      closures: []
    }
  };

  let currentPreset = "river";
  const grid = Array.from({ length: ROWS }, () => Array.from({ length: COLS }, () => ({ flood: 0, blocked: false })));
  const depot = { r: 4, c: 1 };
  const shelter = { r: 5, c: 12 };

  const mapGrid = document.getElementById("mapGrid");
  const routeStatus = document.getElementById("routeStatus");
  const tileInspector = document.getElementById("tileInspector");
  const riskWeightInput = document.getElementById("riskWeight");
  const riskWeightVal = document.getElementById("riskWeightVal");
  const tradeoffBanner = document.getElementById("tradeoffBanner");
  const dispatchMetrics = document.getElementById("dispatchMetrics");
  const tools = Array.from(document.querySelectorAll("[data-tool]"));

  let activeTool = "flood";
  let focusRoute = "both";
  let fastPath = null;
  let safePath = null;

  const keyOf = (r, c) => r + "," + c;
  const inBounds = (r, c) => r >= 0 && r < ROWS && c >= 0 && c < COLS;
  const isSame = (a, r, c) => a.r === r && a.c === c;

  function loadPreset(name) {
    const p = PRESETS[name] || PRESETS.river;
    currentPreset = name;
    grid.forEach((row) => row.forEach((cell) => { cell.flood = 0; cell.blocked = false; }));
    p.hazards.forEach(([r, c, flood]) => { grid[r][c].flood = flood; });
    p.closures.forEach(([r, c]) => { grid[r][c].blocked = true; });
    depot.r = p.depot.r; depot.c = p.depot.c;
    shelter.r = p.shelter.r; shelter.c = p.shelter.c;
    focusRoute = "both";
    updateFocusUI();
    document.querySelectorAll("[data-preset]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.preset === name);
    });
    calculateAndRender();
  }

  function describeCell(r, c) {
    const cell = grid[r][c];
    if (isSame(depot, r, c)) return "Relief depot";
    if (isSame(shelter, r, c)) return "Shelter";
    if (cell.blocked) return "Closed road";
    if (cell.flood) return "Flood level " + cell.flood;
    return "Open road";
  }

  function setTool(name) {
    activeTool = name;
    tools.forEach((button) => button.classList.toggle("is-selected", button.dataset.tool === name));
  }

  tools.forEach((button) => button.addEventListener("click", () => setTool(button.dataset.tool)));

  function applyTool(r, c) {
    if (activeTool !== "depot" && activeTool !== "shelter" &&
        (isSame(depot, r, c) || isSame(shelter, r, c))) return;
    if (activeTool === "depot") {
      if (isSame(shelter, r, c)) return;
      grid[r][c].blocked = false;
      grid[r][c].flood = 0;
      depot.r = r; depot.c = c;
    } else if (activeTool === "shelter") {
      if (isSame(depot, r, c)) return;
      grid[r][c].blocked = false;
      grid[r][c].flood = 0;
      shelter.r = r; shelter.c = c;
    } else if (activeTool === "flood") {
      grid[r][c].blocked = false;
      grid[r][c].flood = Number(document.getElementById("floodLevel").value);
    } else if (activeTool === "block") {
      grid[r][c].flood = 0;
      grid[r][c].blocked = true;
    } else {
      grid[r][c].flood = 0;
      grid[r][c].blocked = false;
    }
    calculateAndRender();
  }

  function findPath(riskAware) {
    const weight = Number(riskWeightInput.value) || 2.1;
    const start = keyOf(depot.r, depot.c);
    const goal = keyOf(shelter.r, shelter.c);
    const costs = new Map([[start, 0]]);
    const previous = new Map();
    const queue = [{ key: start, cost: 0 }];
    const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]];

    while (queue.length) {
      queue.sort((a, b) => a.cost - b.cost);
      const current = queue.shift();
      if (current.cost !== costs.get(current.key)) continue;
      if (current.key === goal) break;
      const [r, c] = current.key.split(",").map(Number);

      directions.forEach(([dr, dc]) => {
        const nr = r + dr;
        const nc = c + dc;
        if (!inBounds(nr, nc) || grid[nr][nc].blocked) return;
        const flood = grid[nr][nc].flood;
        const edgeCost = 1 + flood * 0.25 + (riskAware ? flood * weight : 0);
        const nextKey = keyOf(nr, nc);
        const nextCost = current.cost + edgeCost;
        if (nextCost < (costs.get(nextKey) ?? Infinity)) {
          costs.set(nextKey, nextCost);
          previous.set(nextKey, current.key);
          queue.push({ key: nextKey, cost: nextCost });
        }
      });
    }

    if (!costs.has(goal)) return null;
    const path = [goal];
    let cursor = goal;
    while (cursor !== start) {
      cursor = previous.get(cursor);
      if (!cursor) return null;
      path.push(cursor);
    }
    path.reverse();
    const exposure = path.reduce((sum, key) => {
      const [r, c] = key.split(",").map(Number);
      return sum + grid[r][c].flood;
    }, 0);
    const moves = Math.max(0, path.length - 1);
    const minutes = Math.round(moves * 3 + exposure * 2);
    return { path, moves, exposure, minutes, cost: costs.get(goal) };
  }

  function formatRoute(route, prefix) {
    const title = document.getElementById(prefix + "Title");
    const summary = document.getElementById(prefix + "Summary");
    const distance = document.getElementById(prefix + "Distance");
    const time = document.getElementById(prefix + "Time");
    const risk = document.getElementById(prefix + "Risk");
    if (!route) {
      title.textContent = "No route available";
      summary.textContent = "Clear a road closure to reconnect depot and shelter.";
      distance.textContent = "—";
      time.textContent = "—";
      risk.textContent = "—";
      return;
    }
    title.textContent = route.moves + " road " + (route.moves === 1 ? "move" : "moves");
    summary.textContent = "Estimated path cost " + route.cost.toFixed(1) + " points";
    distance.textContent = route.moves + " tiles";
    time.textContent = route.minutes + " min";
    risk.textContent = route.exposure + " pts";
  }

  function updateTradeoffBanner() {
    if (!fastPath || !safePath) {
      tradeoffBanner.innerHTML = "<strong>Route disconnected.</strong> Clear one or more road closures to restore access between depot and shelter.";
      return;
    }
    const moveDiff = safePath.moves - fastPath.moves;
    const timeDiff = safePath.minutes - fastPath.minutes;
    const riskDiff = fastPath.exposure - safePath.exposure;
    if (riskDiff === 0 && moveDiff === 0) {
      tradeoffBanner.innerHTML = "<strong>Identical optimal route.</strong> Both algorithms agree on the same path — try adding flood tiles along it or increasing the risk weight.";
    } else {
      tradeoffBanner.innerHTML = `<strong>Tradeoff:</strong> Risk-aware route avoids <b>${riskDiff}</b> flood exposure point${riskDiff === 1 ? "" : "s"} in exchange for <b>${moveDiff >= 0 ? "+" : ""}${moveDiff}</b> tile${Math.abs(moveDiff) === 1 ? "" : "s"} (${timeDiff >= 0 ? "+" : ""}${timeDiff} min est.).`;
    }
  }

  function updateFocusUI() {
    document.querySelectorAll(".route-card").forEach((card) => card.classList.remove("is-focused"));
    if (focusRoute === "fast") document.getElementById("fastCard").classList.add("is-focused");
    if (focusRoute === "safe") document.getElementById("safeCard").classList.add("is-focused");
    const bothChip = document.querySelector('.focus-chip[data-focus="both"]');
    if (bothChip) bothChip.classList.toggle("is-active", focusRoute === "both");
  }

  function renderMap() {
    mapGrid.replaceChildren();
    const fastSet = new Set(fastPath ? fastPath.path : []);
    const safeSet = new Set(safePath ? safePath.path : []);
    const weight = Number(riskWeightInput.value) || 2.1;

    for (let r = 0; r < ROWS; r += 1) {
      for (let c = 0; c < COLS; c += 1) {
        const cell = grid[r][c];
        const key = keyOf(r, c);
        const isDepot = isSame(depot, r, c);
        const isShelter = isSame(shelter, r, c);
        const button = document.createElement("button");
        let className = "tile";
        if (cell.blocked) className += " tile-block";
        else if (cell.flood) className += " tile-flood-" + cell.flood;
        if (fastSet.has(key) && safeSet.has(key)) className += " tile-path-both";
        else if (fastSet.has(key)) className += " tile-path-fast";
        else if (safeSet.has(key)) className += " tile-path-safe";
        if (focusRoute === "fast" && safeSet.has(key) && !fastSet.has(key)) className += " tile-route-muted";
        if (focusRoute === "safe" && fastSet.has(key) && !safeSet.has(key)) className += " tile-route-muted";
        if (isDepot) className += " tile-depot";
        if (isShelter) className += " tile-shelter";
        button.className = className;
        button.type = "button";
        button.dataset.r = r;
        button.dataset.c = c;
        button.setAttribute("role", "gridcell");
        button.setAttribute("aria-label", `Row ${r + 1}, column ${c + 1}: ${describeCell(r, c)}`);
        button.title = `(${r + 1}, ${c + 1}) · ${describeCell(r, c)}`;
        button.innerHTML = isDepot
          ? '<span class="tile-mark">D</span>'
          : isShelter
            ? '<span class="tile-mark">S</span>'
            : cell.blocked
              ? '<span class="tile-mark">×</span>'
              : cell.flood
                ? '<span class="tile-mark">' + cell.flood + '</span>'
                : "";
        button.addEventListener("mouseenter", () => {
          if (cell.blocked) {
            tileInspector.textContent = `(${r + 1}, ${c + 1}) Closed road · impassable`;
          } else {
            const qCost = (1 + cell.flood * 0.25).toFixed(2);
            const rCost = (1 + cell.flood * (0.25 + weight)).toFixed(2);
            tileInspector.textContent = `(${r + 1}, ${c + 1}) ${describeCell(r, c)} · fast ${qCost} / risk ${rCost}`;
          }
        });
        mapGrid.appendChild(button);
      }
    }
  }

  function updateDispatch() {
    const demand = Math.max(0, Number(document.getElementById("demand").value) || 0);
    const capacity = Math.max(1, Number(document.getElementById("capacity").value) || 1);
    const fleet = Math.max(0, Number(document.getElementById("fleet").value) || 0);
    const needed = Math.ceil(demand / capacity);
    const result = document.getElementById("dispatchResult");
    const shortage = Math.max(0, needed - fleet);
    const singleWaveCap = fleet * capacity;
    const uncovered = Math.max(0, demand - singleWaveCap);
    result.classList.toggle("shortfall", shortage > 0);
    if (demand === 0) {
      result.innerHTML = "<b>No kits requested.</b> Add demand to estimate a dispatch.";
    } else if (shortage > 0) {
      result.innerHTML = `<b>${needed} trips needed.</b> Short by ${shortage} truck${shortage === 1 ? "" : "s"} (${uncovered} kits uncovered in 1 wave).`;
    } else {
      result.innerHTML = `<b>${needed} trips planned.</b> Fleet covers all ${demand} kits (${fleet - needed} spare truck${fleet - needed === 1 ? "" : "s"}).`;
    }
    dispatchMetrics.innerHTML = `<div><small>1-wave cap</small><b>${singleWaveCap} kits</b></div><div><small>Uncovered</small><b>${uncovered} kits</b></div>`;
  }

  function calculateAndRender() {
    riskWeightVal.textContent = Number(riskWeightInput.value).toFixed(1) + "×";
    fastPath = findPath(false);
    safePath = findPath(true);
    renderMap();
    formatRoute(fastPath, "fast");
    formatRoute(safePath, "safe");
    updateTradeoffBanner();
    updateDispatch();
    routeStatus.textContent = fastPath && safePath ? "Routes are up to date" : "One or more routes unavailable";
  }

  mapGrid.addEventListener("click", (event) => {
    const tile = event.target.closest(".tile");
    if (!tile) return;
    applyTool(Number(tile.dataset.r), Number(tile.dataset.c));
  });

  document.querySelectorAll("[data-focus]").forEach((button) => {
    button.addEventListener("click", () => {
      focusRoute = button.dataset.focus;
      updateFocusUI();
      renderMap();
    });
  });

  document.querySelectorAll("[data-preset]").forEach((button) => {
    button.addEventListener("click", () => loadPreset(button.dataset.preset));
  });

  document.getElementById("runPlanner").addEventListener("click", calculateAndRender);
  document.getElementById("resetScenario").addEventListener("click", () => {
    document.getElementById("demand").value = 120;
    document.getElementById("capacity").value = 40;
    document.getElementById("fleet").value = 4;
    riskWeightInput.value = 2.1;
    setTool("flood");
    loadPreset("river");
  });

  document.getElementById("exportPlan").addEventListener("click", () => {
    const payload = {
      scenario: currentPreset,
      risk_weight: Number(riskWeightInput.value),
      depot,
      shelter,
      demand: Number(document.getElementById("demand").value),
      capacity: Number(document.getElementById("capacity").value),
      fleet: Number(document.getElementById("fleet").value),
      quickest_route: fastPath,
      risk_aware_route: safePath,
      note: "Simulated data exported from RescueGrid."
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rescuegrid-${currentPreset}-plan.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  riskWeightInput.addEventListener("input", calculateAndRender);
  ["demand", "capacity", "fleet", "floodLevel"].forEach((id) => {
    document.getElementById(id).addEventListener("input", updateDispatch);
    document.getElementById(id).addEventListener("change", calculateAndRender);
  });

  loadPreset("river");
})();
