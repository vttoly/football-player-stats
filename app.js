/* Football player stats – real data (FBref via Kaggle) as an interactive player database */
(() => {
  "use strict";

  // ---------- Helpers ----------

  const $ = (id) => document.getElementById(id);
  const unique = (arr) => [...new Set(arr)];
  const isNum = (v) => typeof v === "number" && Number.isFinite(v);
  const fmt = (v, d = 0) => (isNum(v)
    ? v.toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d }) : "–");
  const escapeHtml = (s) => String(s ?? "").replace(/[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const collator = new Intl.Collator("en");
  const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const parts = (s, sep = " / ") => (s ? String(s).split(sep) : []);
  const debounce = (fn, ms = 200) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const clone = (o) => JSON.parse(JSON.stringify(o));
  // Same breakpoint as the 16:9 frame in styles.css: there only the side column and the table scroll
  const framed = matchMedia("(min-width: 1000px) and (min-height: 560px)");

  const POS = { GK: "Goalkeeper", DF: "Defender", MF: "Midfielder", FW: "Forward" };
  const mainPos = (r) => (r.pos || "").split(",")[0];
  const posLabel = (r) => (r.pos || "").split(",").map((p) => POS[p] || p).join(" / ");
  const isGK = (r) => mainPos(r) === "GK";
  // Detailed positions from Transfermarkt (data/positions.js): one per player (not per season), e.g. "CB"
  const POSITIONS = window.POSITION_DATA || null;
  const ROLE_NAMES = POSITIONS?.roles || {};
  const roleName = (r) => ROLE_NAMES[r.role] || "";
  // Height, stronger foot, contract end, peak and per-season market value from Transfermarkt (data/profiles.js)
  const PROFILES = window.PROFILE_DATA || null;
  const PROFILE_FIELDS = ["height", "foot", "contract", "mvpeak", "mv", "mvdate"];
  const FOOT = { R: "right", L: "left", B: "both" };
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const monthText = (iso) => (iso ? `${MONTHS[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}` : ""); // "2028-06-30" -> "Jun 2028"
  const money = (m) => (!isNum(m) ? "" : m >= 1 ? `€${fmt(m, m >= 10 || Number.isInteger(m) ? 0 : 1)}m` : `€${fmt(m * 1000)}k`);
  // "€60m · 1.88 m · right foot · contract until Jun 2027"
  const profileText = (r) => [
    isNum(r.mv) ? `${money(r.mv)}${r.mvdate ? ` (${monthText(r.mvdate)})` : ""}` : "",
    isNum(r.height) ? `${fmt(r.height / 100, 2)} m` : "",
    r.foot ? `${FOOT[r.foot]} foot` : "",
    r.contract ? `contract until ${monthText(r.contract)}` : "",
  ].filter(Boolean).join(" · ");
  // Club name(s) as buttons that open the club view ("Lens / Crystal Palace" -> two buttons)
  const clubLinks = (r) => parts(r.squad).map((c) =>
    `<button type="button" class="cell-link club-link" data-club="${escapeHtml(c)}" data-season="${escapeHtml(r.season)}" title="Open the club view of ${escapeHtml(c)}">${escapeHtml(c)}</button>`).join(" / ");
  // Header line: the detailed position if known, else FBref's position(s)
  const positionText = (r) => roleName(r) || posLabel(r);

  const val = (key) => (typeof key === "function" ? key : (r) => r[key]);
  const p90 = (key) => { const get = val(key); return (r) => { const v = get(r); return isNum(v) && r.min > 0 ? (v / r.min) * 90 : null; }; };
  const ratio = (a, b) => (r) => (isNum(r[a]) && isNum(r[b]) && r[b] > 0 ? (r[a] / r[b]) * 100 : null);
  const diff = (a, b) => (r) => (isNum(r[a]) && isNum(r[b]) ? r[a] - r[b] : null);
  const sum = (a, b) => (r) => (isNum(r[a]) && isNum(r[b]) ? r[a] + r[b] : null);

  const store = {
    get(key, fallback) { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (_) { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) { /* ignore */ } },
  };

  // ---------- Cups and European competitions (data/cups.js, Transfermarkt) ----------
  // Matches, minutes, goals, assists and cards can also count domestic cup, Champions League and Europa
  // League games – each switched on separately. Every other stat only exists for league games, so it stays
  // league-only (and per 90 values of it use league minutes): columns whose fields all have a counterpart
  // switch, the rest do not.

  const CUPS = window.CUP_DATA || null;
  const COMPS = [
    { key: "cup", short: "Cup", name: "Domestic cup", button: "Cups",
      about: "domestic cups: DFB-Pokal, Copa del Rey, FA Cup, Coppa Italia (no Coupe de France, no EFL Cup)" },
    { key: "cl", short: "CL", name: "Champions League", button: "CL", about: "Champions League (league phase and knockout rounds)" },
    { key: "el", short: "EL", name: "Europa League", button: "EL", about: "Europa League (league phase and knockout rounds)" },
  ];
  const COMP = Object.fromEntries(COMPS.map((x) => [x.key, x]));
  const COUNTED = ["mp", "min", "gls", "ast", "crdy", "crdr"]; // league fields with a counterpart per competition
  const compFields = (k) => [k === "cup" ? "cups" : `${k}_comps`, ...COUNTED.map((f) => `${k}_${f}`)];
  // Leagues whose cup is in the data (no Coupe de France, no EFL Cup)
  const CUP_LEAGUES = { Bundesliga: "DFB-Pokal", "La Liga": "Copa del Rey", "Premier League": "FA Cup", "Serie A": "Coppa Italia" };
  const SCOPE_KEY = "pstats.scope.v2";
  const scope = { cup: false, cl: false, el: false };
  const scopeOn = () => COMPS.filter((x) => scope[x.key]).map((x) => x.key);
  const hasCompData = (season, k) => !!CUPS?.seasons?.[season]?.[k];
  // Competitions counted for a row: switched on and with data for the player (no domestic cup for Ligue 1)
  const countedFor = (r) => scopeOn().filter((k) => isNum(r[`${k}_mp`]));
  const inclText = (r) => { const ks = countedFor(r); return ks.length ? `incl. ${ks.map((k) => COMP[k].short).join(" + ")}` : ""; };
  const combinedCache = new WeakMap();
  function combined(r, keys) {
    let byKey = combinedCache.get(r);
    if (!byKey) combinedCache.set(r, (byKey = new Map()));
    const id = keys.join("+");
    let c = byKey.get(id);
    if (!c) {
      c = { ...r };
      for (const f of COUNTED) {
        for (const k of keys) {
          const v = r[`${k}_${f}`];
          if (isNum(v)) c[f] = (isNum(c[f]) ? c[f] : 0) + v;
        }
      }
      byKey.set(id, c);
    }
    return c;
  }
  // The row as the current setting counts it
  const view = (r) => { const keys = countedFor(r); return keys.length ? combined(r, keys) : r; };
  const minutes = (r) => view(r).min;

  // ---------- Columns ----------
  // label: table header, title: full name, needs: fields that must exist in a season, def: shown by default

  const G = {
    info: "Player", time: "Playing time", att: "Attacking", pass: "Creation & passing",
    def: "Defending", disc: "Discipline", gk: "Goalkeeping", p90: "Per 90 minutes", cup: "Domestic cup", cl: "Champions League", el: "Europa League",
  };
  const txt = (id, label, title, extra = {}) => ({ id, label, title, group: G.info, type: "text", get: (r) => r[id] ?? "", needs: [], ...extra });
  const num = (id, label, title, group, extra = {}) => ({ id, label, title, group, type: "num", d: 0, get: (r) => r[id], needs: [id], ...extra });
  const pct = (id, label, title, group, a, b, extra = {}) => ({ id, label, title, group, type: "num", d: 1, unit: "%", get: ratio(a, b), needs: [a, b], ...extra });
  const per90 = (id, label, title, key, needs, extra = {}) => ({
    id: `${id}90`, label: `${label}/90`, title: `${title} per 90 minutes`, group: G.p90, type: "num", d: 2,
    get: p90(key), needs, ...extra,
  });
  const gpa = sum("gls", "ast");
  const npg = diff("gls", "pk");

  const COLUMNS = [
    txt("player", "Player", "Player name", { def: true, fixed: true }),
    txt("season", "Season", "Season", { def: true }),
    txt("squad", "Club", "Club (mid-season transfers: both clubs)", { def: true }),
    txt("comp", "League", "League", { def: true }),
    txt("nation", "Nation", "Nation (FIFA code)", { def: true }),
    txt("pos", "Pos", "Position(s)", { def: true }),
    txt("role", "Role", "Detailed position (Transfermarkt), e.g. Centre-Back, Left Winger", { get: roleName, def: !!POSITIONS }),
    num("age", "Age", "Age", G.info, { needs: [], def: true }),
    num("born", "Born", "Year of birth", G.info, { needs: [] }),
    num("mv", "MV €m", "Market value in € million (Transfermarkt: last valuation up to the end of the season)", G.info, { d: 1, def: !!PROFILES }),
    num("mvpeak", "Peak €m", "Highest market value so far, € million (Transfermarkt, as of mid-2026)", G.info, { d: 1 }),
    num("height", "Height", "Height in cm (Transfermarkt)", G.info),
    txt("foot", "Foot", "Stronger foot (Transfermarkt)", { get: (r) => FOOT[r.foot] || "", needs: ["foot"] }),
    txt("contract", "Contract", "Contract until (Transfermarkt, as of mid-2026; contracts that ran out by then are left out)", { needs: ["contract"] }),

    num("mp", "MP", "Matches played", G.time, { def: true }),
    num("starts", "Starts", "Matches started", G.time),
    num("min", "Min", "Minutes played", G.time, { def: true }),
    num("n90", "90s", "Minutes played ÷ 90", G.time, { d: 1, get: (r) => (isNum(r.min) ? r.min / 90 : null), needs: ["min"] }),
    num("ong", "onG", "Team goals while on the pitch", G.time),
    num("onga", "onGA", "Team goals conceded while on the pitch", G.time, { lower: true }),
    num("onpm", "+/−", "Team goal difference while on the pitch", G.time, { get: diff("ong", "onga"), needs: ["ong", "onga"] }),

    num("gls", "Gls", "Goals", G.att, { def: true }),
    num("ast", "Ast", "Assists", G.att, { def: true }),
    num("gpa", "G+A", "Goals + assists", G.att, { get: gpa, needs: ["gls", "ast"], def: true }),
    num("npg", "npG", "Non-penalty goals", G.att, { get: npg, needs: ["gls", "pk"] }),
    num("pk", "PK", "Penalties scored", G.att),
    num("pkatt", "PKatt", "Penalties attempted", G.att),
    num("sh", "Sh", "Shots", G.att),
    num("sot", "SoT", "Shots on target", G.att, { def: true }),
    pct("sotpct", "SoT%", "Shots on target (%)", G.att, "sot", "sh"),
    pct("conv", "G/Sh%", "Goals per shot (%)", G.att, "gls", "sh"),
    num("xg", "xG", "Expected goals", G.att, { d: 1, def: true }),
    num("npxg", "npxG", "Non-penalty expected goals", G.att, { d: 1 }),
    num("xag", "xAG", "Expected assisted goals", G.att, { d: 1 }),
    num("gmxg", "G−xG", "Goals minus expected goals", G.att, { d: 1, get: diff("gls", "xg"), needs: ["gls", "xg"] }),
    num("amxag", "A−xAG", "Assists minus expected assisted goals", G.att, { d: 1, get: diff("ast", "xag"), needs: ["ast", "xag"] }),

    num("kp", "KP", "Key passes", G.pass),
    num("ppa", "PPA", "Passes into the penalty area", G.pass),
    num("crs", "Crs", "Crosses", G.pass),
    num("cmp", "Cmp", "Passes completed", G.pass),
    num("att", "Att", "Passes attempted", G.pass),
    pct("cmppct", "Cmp%", "Pass completion (%)", G.pass, "cmp", "att"),
    num("prgp", "PrgP", "Progressive passes", G.pass),
    num("prgc", "PrgC", "Progressive carries", G.pass),
    num("prgr", "PrgR", "Progressive passes received", G.pass),
    num("sca", "SCA", "Shot-creating actions", G.pass),
    num("gca", "GCA", "Goal-creating actions", G.pass),
    num("succ", "Succ", "Successful take-ons", G.pass),
    num("to_att", "TOatt", "Take-ons attempted", G.pass),
    pct("succpct", "Succ%", "Take-on success (%)", G.pass, "succ", "to_att"),
    num("touches", "Touches", "Touches", G.pass),

    num("tkl", "Tkl", "Tackles", G.def),
    num("tklw", "TklW", "Tackles won", G.def),
    num("int", "Int", "Interceptions", G.def),
    num("blocks", "Blk", "Blocks", G.def),
    num("clr", "Clr", "Clearances", G.def),
    num("recov", "Recov", "Ball recoveries", G.def),
    num("err", "Err", "Errors leading to an opponent's shot", G.def, { lower: true }),
    num("aer_won", "AerW", "Aerial duels won", G.def),
    num("aer_lost", "AerL", "Aerial duels lost", G.def, { lower: true }),
    num("aerpct", "Aer%", "Aerial duels won (%)", G.def, {
      d: 1, unit: "%", needs: ["aer_won", "aer_lost"],
      get: (r) => (isNum(r.aer_won) && isNum(r.aer_lost) && r.aer_won + r.aer_lost > 0 ? (r.aer_won / (r.aer_won + r.aer_lost)) * 100 : null),
    }),

    num("crdy", "CrdY", "Yellow cards", G.disc, { def: true, lower: true }),
    num("crdr", "CrdR", "Red cards", G.disc, { lower: true }),
    num("fls", "Fls", "Fouls committed", G.disc, { lower: true }),
    num("fld", "Fld", "Fouls drawn", G.disc),
    num("off", "Off", "Offsides", G.disc, { lower: true }),
    num("og", "OG", "Own goals", G.disc, { lower: true }),

    num("gk_mp", "GK MP", "Matches as goalkeeper", G.gk),
    num("gk_min", "GK Min", "Minutes as goalkeeper", G.gk),
    num("ga", "GA", "Goals against", G.gk, { lower: true }),
    num("sota", "SoTA", "Shots on target against", G.gk),
    num("saves", "Saves", "Saves", G.gk),
    pct("savepct", "Save%", "Save percentage", G.gk, "saves", "sota"),
    num("cs", "CS", "Clean sheets", G.gk),
    pct("cspct", "CS%", "Clean sheet rate (%)", G.gk, "cs", "gk_mp"),
    pct("winpct", "Win%", "Win rate (goalkeeper matches, %)", G.gk, "w", "gk_mp"),
    num("w", "W", "Wins (goalkeeper matches)", G.gk),
    num("d", "D", "Draws (goalkeeper matches)", G.gk),
    num("l", "L", "Losses (goalkeeper matches)", G.gk),
    num("pka", "PKA", "Penalties faced", G.gk),
    num("pksv", "PKsv", "Penalties saved", G.gk),
    num("psxg", "PSxG", "Post-shot expected goals", G.gk, { d: 1 }),
    num("psxgd", "PSxG−GA", "Post-shot xG minus goals against", G.gk, { d: 1, get: diff("psxg", "ga"), needs: ["psxg", "ga"] }),
    num("stp", "Stp", "Crosses stopped", G.gk),
    num("opp", "Opp", "Crosses faced", G.gk),
    pct("stppct", "Stp%", "Crosses stopped (%)", G.gk, "stp", "opp"),

    txt("cups", "Cup", "Domestic cup(s) played (DFB-Pokal, Copa del Rey, FA Cup, Coppa Italia)", { group: G.cup, needs: ["cup_mp"] }),
    ...COMPS.flatMap(({ key: k, short, name }) => {
      const g = G[k];
      return [
        num(`${k}_mp`, `${short} MP`, `${name} matches played`, g),
        num(`${k}_min`, `${short} Min`, `${name} minutes played`, g),
        num(`${k}_gls`, `${short} Gls`, `${name} goals`, g),
        num(`${k}_ast`, `${short} Ast`, `${name} assists`, g),
        num(`${k}_gpa`, `${short} G+A`, `${name} goals + assists`, g, { get: sum(`${k}_gls`, `${k}_ast`), needs: [`${k}_gls`, `${k}_ast`] }),
        num(`${k}_crdy`, `${short} CrdY`, `${name} yellow cards`, g, { lower: true }),
        num(`${k}_crdr`, `${short} CrdR`, `${name} red cards`, g, { lower: true }),
      ];
    }),

    per90("gls", "Gls", "Goals", "gls", ["gls"], { def: true }),
    per90("ast", "Ast", "Assists", "ast", ["ast"]),
    per90("gpa", "G+A", "Goals + assists", gpa, ["gls", "ast"]),
    per90("npg", "npG", "Non-penalty goals", npg, ["gls", "pk"]),
    per90("xg", "xG", "Expected goals", "xg", ["xg"]),
    per90("npxg", "npxG", "Non-penalty xG", "npxg", ["npxg"]),
    per90("xag", "xAG", "Expected assisted goals", "xag", ["xag"]),
    per90("sh", "Sh", "Shots", "sh", ["sh"]),
    per90("sot", "SoT", "Shots on target", "sot", ["sot"]),
    per90("kp", "KP", "Key passes", "kp", ["kp"]),
    per90("sca", "SCA", "Shot-creating actions", "sca", ["sca"]),
    per90("gca", "GCA", "Goal-creating actions", "gca", ["gca"]),
    per90("prgp", "PrgP", "Progressive passes", "prgp", ["prgp"]),
    per90("prgc", "PrgC", "Progressive carries", "prgc", ["prgc"]),
    per90("succ", "Succ", "Successful take-ons", "succ", ["succ"]),
    per90("crs", "Crs", "Crosses", "crs", ["crs"]),
    per90("tkl", "Tkl", "Tackles", "tkl", ["tkl"]),
    per90("tklw", "TklW", "Tackles won", "tklw", ["tklw"]),
    per90("int", "Int", "Interceptions", "int", ["int"]),
    per90("blocks", "Blk", "Blocks", "blocks", ["blocks"]),
    per90("clr", "Clr", "Clearances", "clr", ["clr"]),
    per90("recov", "Recov", "Ball recoveries", "recov", ["recov"]),
    per90("fls", "Fls", "Fouls committed", "fls", ["fls"], { lower: true }),
    per90("fld", "Fld", "Fouls drawn", "fld", ["fld"]),
    per90("crdy", "CrdY", "Yellow cards", "crdy", ["crdy"], { lower: true }),
    per90("ga", "GA", "Goals against", "ga", ["ga"], { lower: true }),
    per90("saves", "Saves", "Saves", "saves", ["saves"]),
    per90("psxgd", "PSxG−GA", "PSxG minus goals against", diff("psxg", "ga"), ["psxg", "ga"]),
    per90("onpm", "+/−", "Team goal difference while on the pitch", diff("ong", "onga"), ["ong", "onga"]),
    per90("onga", "onGA", "Team goals conceded while on the pitch", "onga", ["onga"], { lower: true }),
  ];
  // Columns that also count cup / European games when those are switched on (per 90 values also need minutes)
  for (const c of COLUMNS) {
    c.getLeague = c.get;
    c.baseTitle = c.title;
    const fields = c.group === G.p90 ? [...c.needs, "min"] : c.needs;
    if (c.type === "num" && c.needs.length && fields.every((f) => COUNTED.includes(f))) {
      c.cupable = true;
      c.get = (r) => c.getLeague(view(r));
    }
  }
  const COL = Object.fromEntries(COLUMNS.map((c) => [c.id, c]));
  const NUM_COLUMNS = COLUMNS.filter((c) => c.type === "num");
  const GROUPS = unique(COLUMNS.map((c) => c.group));
  const DEFAULT_COLUMNS = COLUMNS.filter((c) => c.def).map((c) => c.id);
  const OPS = { gte: "≥", lte: "≤", eq: "=" };

  // Position presets: columns (shown in the usual group order), position filter and sort.
  // The same columns for every season – stats missing in a season's data show as "–".
  const BASE = ["player", "season", "squad", "comp", "nation", "pos", "role", "age", "mv", "mp", "min"];
  const PRESETS = [
    {
      pos: "GK", label: "Goalkeeper", sort: { id: "cs", dir: "desc" },
      columns: [...BASE, "gk_mp", "ga", "sota", "saves", "savepct", "cs", "cspct", "w", "d", "l",
        "pka", "pksv", "psxgd", "stppct", "ga90", "saves90"],
    },
    {
      pos: "DF", label: "Defender", sort: { id: "tklw", dir: "desc" },
      columns: [...BASE, "starts", "onga", "onpm", "gls", "ast", "tkl", "tklw", "int", "blocks", "clr", "recov", "err",
        "aerpct", "cmppct", "prgp", "crs", "crdy", "crdr", "fls", "fld", "og",
        "tklw90", "int90", "clr90", "recov90", "fls90", "crdy90"],
    },
    {
      pos: "MF", label: "Midfielder", sort: { id: "gpa", dir: "desc" },
      columns: [...BASE, "starts", "onpm", "gls", "ast", "gpa", "sh", "sot", "xag", "kp", "crs", "sca", "gca",
        "cmppct", "prgp", "prgc", "succ", "tklw", "int", "recov", "crdy", "fls", "fld",
        "gls90", "ast90", "gpa90", "sh90", "kp90", "sca90", "prgp90", "tklw90", "int90", "fld90"],
    },
    {
      pos: "FW", label: "Forward", sort: { id: "gls", dir: "desc" },
      columns: [...BASE, "gls", "ast", "gpa", "npg", "pk", "sh", "sot", "sotpct", "conv", "xg", "npxg", "gmxg",
        "xag", "succ", "off", "gls90", "npg90", "xg90", "xag90", "sh90", "gpa90"],
    },
  ];

  // ---------- Data ----------

  const DATA = window.PLAYER_DATA;
  const MATCHES = window.MATCH_DATA || null;
  const state = {
    bySeason: new Map(), byPlayer: new Map(), seasons: [], available: {}, dataVersion: 0,
    season: "", player: "", keys: {},
  };

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const el = document.createElement("script");
      el.src = src;
      el.onload = resolve;
      el.onerror = () => reject(new Error(`Could not load ${src}`));
      document.head.appendChild(el);
    });
  }

  // Seasons are stored in separate compact files (see scripts/update_data.py) and loaded on demand.
  const loading = new Map();
  function loadSeason(season) {
    if (!loading.has(season)) {
      const src = `${DATA.files[season]}?v=${encodeURIComponent(DATA.generated)}`;
      loading.set(season, loadScript(src).then(() => addSeason(window.PLAYER_SEASONS[season])));
    }
    return loading.get(season);
  }

  function addSeason(payload) {
    const { season, fields, lookups } = payload;
    const rows = payload.rows.map((arr) => {
      const r = { season };
      fields.forEach((k, i) => {
        const v = arr[i] ?? null;
        r[k] = lookups[k] && v !== null ? lookups[k][v] : v;
      });
      r.id = `${r.player}|${r.born ?? ""}`;
      r.role = POSITIONS?.players?.[r.id] || "";
      const pf = PROFILES?.players?.[r.id];
      const si = PROFILES ? PROFILES.seasons.indexOf(season) : -1;
      r.height = pf?.[0] ?? null;
      r.foot = pf?.[1] || "";
      r.contract = pf?.[2] || "";
      r.mvpeak = isNum(pf?.[3]) ? pf[3] / 1000 : null;
      const mv = si >= 0 ? pf?.[4 + si * 2] : null;
      const when = si >= 0 ? pf?.[5 + si * 2] : null;
      r.mv = isNum(mv) ? mv / 1000 : null;
      r.mvdate = isNum(when) ? `20${String(when).padStart(4, "0").slice(0, 2)}-${String(when).padStart(4, "0").slice(2)}` : "";
      return r;
    });
    const idx = Object.fromEntries((CUPS?.fields || []).map((f, i) => [f, i]));
    for (const [k, data] of Object.entries(CUPS?.seasons?.[season] || {})) {
      if (!COMP[k]) continue;
      const fields = compFields(k);
      const keys = ["comps", ...COUNTED]; // same order as compFields
      for (const r of rows) {
        const v = data.rows[r.id];
        if (v) { fields.forEach((f, i) => { r[f] = v[idx[keys[i]]]; }); continue; }
        // no game: 0 – except a domestic cup the data does not have (Ligue 1)
        if (k !== "cup" || parts(r.comp).some((l) => CUP_LEAGUES[l])) fields.forEach((f, i) => { r[f] = i ? 0 : ""; });
      }
    }
    state.bySeason.set(season, rows);
    for (const r of rows) {
      const list = state.byPlayer.get(r.id);
      if (list) { list.push(r); list.sort((a, b) => a.season.localeCompare(b.season)); } else state.byPlayer.set(r.id, [r]);
    }
    delete window.PLAYER_SEASONS[season]; // the decoded rows are kept, the raw payload is not needed any more
    state.dataVersion++;
  }

  const has = (season, c) => c.needs.every((f) => state.available[season]?.has(f));
  const seasonRows = (season = state.season) => state.bySeason.get(season) || [];
  const playerRow = (id, season = state.season) => (state.byPlayer.get(id) || []).find((r) => r.season === season);
  const allRows = () => [...state.bySeason.values()].flat();
  const allLoaded = () => state.seasons.every((s) => state.bySeason.has(s));

  // ---------- Selected player: header, key figures, recent matches ----------

  function renderSpotlight() {
    const sel = playerRow(state.player);
    renderHeader(sel);
    renderKpis(sel);
    renderMatches(sel);
  }

  function renderHeader(sel) {
    $("playerName").textContent = sel ? sel.player : "No player selected";
    $("openDash").hidden = !sel;
    $("playerMeta").innerHTML = sel
      ? [escapeHtml(positionText(sel)), clubLinks(sel), ...[sel.comp, sel.nation, isNum(sel.age) ? `age ${sel.age}` : "", `Season ${sel.season}`, profileText(sel)].map(escapeHtml)]
        .filter(Boolean).join(" · ")
      : "Search for a player above or click a row in the database.";
  }

  // A stat of one season against an earlier one. With cups / European games counted, two seasons whose data
  // covers different competitions (2026/27 has none) cannot be compared, so both are then taken league-only.
  function compareSeasons(c, r, prev) {
    if (!prev || !has(r.season, c) || !has(prev.season, c)) return null;
    const covered = (season) => scopeOn().filter((k) => hasCompData(season, k)).join();
    const leagueOnly = !!c.cupable && covered(r.season) !== covered(prev.season);
    const get = leagueOnly ? c.getLeague : c.get;
    return { v: get(r), pv: get(prev), leagueOnly };
  }

  function deltaHtml(c, cmp, prevLabel) {
    const dv = cmp.v - cmp.pv;
    const better = c.lower ? dv < 0 : dv > 0;
    const cls = Math.abs(dv) < 1e-9 ? "" : better ? "up" : "down";
    const arrow = dv > 0 ? "▲" : dv < 0 ? "▼" : "■";
    const note = cmp.leagueOnly ? " (league only)" : "";
    return `<div class="delta ${cls}"${cmp.leagueOnly ? ` title="The two seasons have data for different competitions, so both are compared with league games only"` : ""}>${arrow} ${dv > 0 ? "+" : ""}${fmt(dv, c.d)} vs. ${prevLabel}${note}</div>`;
  }

  function renderKpis(sel) {
    if (!sel) { $("kpis").innerHTML = ""; return; }
    const s = view(sel); // matches, minutes, goals, assists incl. cup / European games if chosen
    const inc = inclText(sel) ? ` ${inclText(sel)}` : "";
    const idx = state.seasons.indexOf(state.season);
    const prev = idx > 0 ? playerRow(state.player, state.seasons[idx - 1]) : null;
    const tiles = isGK(sel)
      ? [
        { label: `Matches${inc}`, v: s !== sel ? s.mp : sel.gk_mp ?? sel.mp }, { label: `Minutes${inc}`, v: s.min },
        { label: "Goals against", v: sel.ga }, { label: "Saves", v: sel.saves }, { label: "Clean sheets", v: sel.cs },
        { col: COL.savepct, label: "Save percentage" }, { col: COL.ga90, label: "Goals against / 90 min" },
      ]
      : [
        { label: `Matches${inc}`, v: s.mp }, { label: `Minutes${inc}`, v: s.min },
        { label: `Goals${inc}`, v: s.gls }, { label: `Assists${inc}`, v: s.ast },
        { label: "Shots on target", v: sel.sot },
        { col: COL.gls90, label: `Goals / 90 min${inc}` },
        { col: COL.xg90, label: "xG / 90 min" },
      ];

    $("kpis").innerHTML = tiles.map((tile) => {
      let { v } = tile;
      let unit = "", d = 0, delta = "";
      if (tile.col) {
        const c = tile.col;
        unit = c.unit === "%" ? " %" : "";
        d = c.d;
        v = has(state.season, c) ? c.get(sel) : null;
        const cmp = compareSeasons(c, sel, prev);
        if (cmp && isNum(cmp.v) && isNum(cmp.pv)) {
          delta = deltaHtml(c, cmp, "last season");
        } else if (!has(state.season, c)) {
          delta = `<div class="delta">not in the ${state.season} data</div>`;
        }
      }
      return `<div class="kpi"><div class="label">${escapeHtml(tile.label)}</div>
        <div class="value${isNum(v) ? "" : " na"}">${isNum(v) ? fmt(v, d) + unit : "–"}</div>${delta}</div>`;
    }).join("");
  }

  const RES_TEXT = { W: "Win", D: "Draw", L: "Loss" };
  const shortDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

  function clubMatches(sel) {
    if (!MATCHES || !sel || sel.season !== MATCHES.season) return null;
    const clubs = sel.squad.split(" / ");
    const club = clubs.find((c) => MATCHES.clubs[c]); // first = club with most minutes
    if (!club) return null;
    const data = MATCHES.clubs[club];
    const now = Date.now();
    return {
      club,
      others: clubs.filter((c) => c !== club),
      last: data.last.slice(0, 5),
      next: data.next.find((m) => new Date(m.date).getTime() > now) || null,
    };
  }

  function renderMatches(sel) {
    const info = clubMatches(sel);
    $("matchCard").hidden = !info;
    $("formStrip").hidden = !info || !info.last.length;
    if (!info) return;

    const pill = (m) => `<span class="res ${m.res}" title="${RES_TEXT[m.res]}">${m.res}</span>`;
    $("formStrip").innerHTML = `<span class="lbl">Form</span>` + info.last.map((m) =>
      `<span class="res ${m.res}" title="${escapeHtml(`${shortDate(m.date)} · ${m.home ? "vs" : "at"} ${m.opp} · ${m.gf}–${m.ga} (${RES_TEXT[m.res]})`)}">${m.res}</span>`).join("");

    $("matchTitle").textContent = `Last ${info.last.length} matches – ${info.club}`;
    const notes = [`League and Champions League, latest first`, `cup matches not included`];
    if (MATCHES.updated) notes.push(`results up to ${shortDate(MATCHES.updated)}`);
    if (info.others.length) notes.push(`${sel.player} also played for ${info.others.join(", ")} this season`);
    $("matchSubtitle").textContent = notes.join(" · ");

    $("matchList").innerHTML = info.last.length ? info.last.map((m) => `
      <li>
        <span class="date">${escapeHtml(shortDate(m.date))}</span>
        <span class="comp">${escapeHtml(m.comp)}</span>
        <span class="ha" title="${m.home ? "Home" : "Away"}">${m.home ? "H" : "A"}</span>
        <span class="opp">${escapeHtml(m.opp)}</span>
        <span class="score">${m.gf}–${m.ga}${m.pens ? `<span class="pens">pens ${m.pens[0]}–${m.pens[1]}</span>` : ""}</span>
        ${pill(m)}
      </li>`).join("") : `<li class="muted">No matches played yet.</li>`;

    const n = info.next;
    $("nextMatch").innerHTML = n
      ? `<div class="k">Next match</div>
         <div class="opp">${n.home ? "vs" : "at"} ${escapeHtml(n.opp)}</div>
         <div class="when">${escapeHtml(new Date(n.date).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))}
           · ${escapeHtml(n.comp)} · ${n.home ? "home" : "away"}</div>`
      : `<div class="k">Next match</div><div class="when">No upcoming match in the data.</div>`;
  }

  // ---------- Selected player: controls ----------

  const optionLabel = (r) => `${r.player} (${r.squad})`;

  function refreshSpotlightControls({ background = false } = {}) {
    const sel = $("seasonSelect");
    sel.innerHTML = state.seasons.slice().reverse().map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("");
    sel.value = state.season;

    const key = `${state.dataVersion}|${state.season}`;
    if (state.keys.playerList !== key) {
      state.keys.playerList = key;
      $("playerList").innerHTML = seasonRows().slice().sort((a, b) => collator.compare(a.player, b.player))
        .map((r) => `<option value="${escapeHtml(optionLabel(r))}"></option>`).join("");
    }
    const r = playerRow(state.player);
    // background updates must not overwrite what the user is typing
    if (!(background && document.activeElement === $("playerSearch"))) $("playerSearch").value = r ? optionLabel(r) : "";
  }

  function defaultPlayer() {
    const key = (r) => (r.gls || 0) + (r.ast || 0);
    return seasonRows().filter((r) => !isGK(r)).sort((a, b) => key(b) - key(a))[0]?.id || "";
  }

  function findByText(text, rows) {
    const q = norm(text.trim());
    if (!q) return null;
    return rows.find((r) => norm(optionLabel(r)) === q)
      || rows.find((r) => norm(r.player) === q)
      || rows.find((r) => norm(r.player).startsWith(q))
      || rows.find((r) => norm(r.player).includes(q))
      || null;
  }

  async function selectPlayer(id, season = state.season) {
    if (!state.bySeason.has(season)) {
      try { await loadSeason(season); } catch (err) { $("playerMeta").textContent = err.message; return; }
    }
    state.player = id;
    state.season = season;
    refreshSpotlightControls();
    renderSpotlight();
    renderTable(); // highlight the selected player's rows
  }

  // After picking a player in the database or the best-players overview: show the player at the top
  function showSelectedPlayer() {
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (framed.matches) $("side").scrollTo({ top: 0, behavior: "smooth" });
  }

  // ---------- Database: state ----------

  const DB_KEY = "pstats.db.v1";
  const SAVED_KEY = "pstats.savedFilters.v1";
  const MULTI = [
    { key: "seasons", label: "Season", all: "All seasons" },
    { key: "leagues", label: "League", all: "All leagues" },
    { key: "clubs", label: "Club", all: "All clubs" },
    { key: "nations", label: "Nation", all: "All nations" },
    { key: "pos", label: "Position", all: "All positions" },
    ...(POSITIONS ? [{ key: "roles", label: "Role", all: "All roles" }] : []),
  ];

  const db = { columns: DEFAULT_COLUMNS.slice(), sort: { id: "gls", dir: "desc" }, pageSize: 50, page: 0, filters: null };
  let cache = { key: "", rows: [] };

  const emptyFilters = () => ({
    q: "", seasons: [], leagues: [], clubs: [], nations: [], pos: [], roles: [], ageMin: null, ageMax: null, minMin: null, rules: [],
  });
  const defaultFilters = () => ({ ...emptyFilters(), seasons: [state.seasons[state.seasons.length - 1]] });

  // Anything read from localStorage is checked before use
  function sanitizeFilters(f) {
    const out = emptyFilters();
    if (!f || typeof f !== "object") return out;
    if (typeof f.q === "string") out.q = f.q.slice(0, 100);
    for (const { key } of MULTI) if (Array.isArray(f[key])) out[key] = f[key].filter((x) => typeof x === "string");
    for (const key of ["ageMin", "ageMax", "minMin"]) if (isNum(f[key])) out[key] = f[key];
    if (Array.isArray(f.rules)) {
      out.rules = f.rules
        .filter((x) => x && COL[x.col]?.type === "num" && OPS[x.op])
        .map((x) => ({ col: x.col, op: x.op, value: isNum(x.value) ? x.value : null }));
    }
    return out;
  }

  function loadDbState() {
    const saved = store.get(DB_KEY, null);
    db.filters = defaultFilters();
    if (!saved) return;
    if (Array.isArray(saved.columns)) {
      const set = new Set(saved.columns.filter((id) => COL[id]));
      set.add("player");
      db.columns = COLUMNS.filter((c) => set.has(c.id)).map((c) => c.id);
    }
    if (saved.sort && COL[saved.sort.id] && ["asc", "desc"].includes(saved.sort.dir)) db.sort = saved.sort;
    if ([25, 50, 100, 250].includes(saved.pageSize)) db.pageSize = saved.pageSize;
    if (saved.filters) db.filters = sanitizeFilters(saved.filters);
  }

  const persist = () => store.set(DB_KEY, { columns: db.columns, sort: db.sort, pageSize: db.pageSize, filters: db.filters });

  // ---------- Database: filtering and sorting ----------

  function filteredRows() {
    const f = db.filters;
    const key = JSON.stringify([state.dataVersion, f, db.sort, scope]);
    if (cache.key === key) return cache.rows;

    const seasons = f.seasons.length ? f.seasons : state.seasons;
    const q = norm(f.q.trim());
    const leagues = new Set(f.leagues), clubs = new Set(f.clubs), nations = new Set(f.nations), pos = new Set(f.pos);
    const roles = new Set(f.roles);
    const rules = f.rules.filter((x) => isNum(x.value)).map((x) => ({ ...x, col: COL[x.col] }));
    const eps = (c) => 0.5 * 10 ** -c.d;

    const rows = seasons.flatMap((s) => seasonRows(s)).filter((r) => {
      if (q && !norm(r.player).includes(q)) return false;
      if (leagues.size && !parts(r.comp).some((x) => leagues.has(x))) return false;
      if (clubs.size && !parts(r.squad).some((x) => clubs.has(x))) return false;
      if (nations.size && !nations.has(r.nation)) return false;
      if (pos.size && !parts(r.pos, ",").some((x) => pos.has(x))) return false;
      if (roles.size && !roles.has(r.role)) return false;
      if (f.ageMin !== null && !(isNum(r.age) && r.age >= f.ageMin)) return false;
      if (f.ageMax !== null && !(isNum(r.age) && r.age <= f.ageMax)) return false;
      if (f.minMin !== null && !(isNum(minutes(r)) && minutes(r) >= f.minMin)) return false;
      for (const rule of rules) {
        const v = rule.col.get(r);
        if (!isNum(v)) return false;
        if (rule.op === "gte" && !(v >= rule.value - 1e-9)) return false;
        if (rule.op === "lte" && !(v <= rule.value + 1e-9)) return false;
        if (rule.op === "eq" && !(Math.abs(v - rule.value) < eps(rule.col))) return false;
      }
      return true;
    });

    const col = COL[db.sort.id];
    const sign = db.sort.dir === "asc" ? 1 : -1;
    const keyed = rows.map((r) => [col.get(r), r]);
    keyed.sort(([a, ra], [b, rb]) => {
      const emptyA = col.type === "num" ? !isNum(a) : !a, emptyB = col.type === "num" ? !isNum(b) : !b;
      if (emptyA !== emptyB) return emptyA ? 1 : -1; // missing values always last
      const c = emptyA ? 0 : col.type === "num" ? (a - b) * sign : collator.compare(a, b) * sign;
      return c || collator.compare(ra.player, rb.player) || rb.season.localeCompare(ra.season);
    });
    cache = { key, rows: keyed.map((x) => x[1]) };
    return cache.rows;
  }

  const listText = (arr, noun, labels = {}) => (arr.length <= 3 ? arr.map((x) => labels[x] || x).join(", ") : `${arr.length} ${noun}`);

  function describeFilters(f) {
    const out = [];
    if (f.q.trim()) out.push(`name contains “${f.q.trim()}”`);
    out.push(f.seasons.length ? listText(f.seasons, "seasons") : "all seasons");
    if (f.leagues.length) out.push(listText(f.leagues, "leagues"));
    if (f.clubs.length) out.push(listText(f.clubs, "clubs"));
    if (f.nations.length) out.push(listText(f.nations, "nations"));
    if (f.pos.length) out.push(listText(f.pos, "positions", Object.fromEntries(Object.entries(POS).map(([k, v]) => [k, `${v}s`]))));
    if (f.roles.length) out.push(listText(f.roles, "roles", ROLE_NAMES));
    if (f.ageMin !== null || f.ageMax !== null) {
      out.push(f.ageMin !== null && f.ageMax !== null ? `age ${f.ageMin}–${f.ageMax}` : f.ageMin !== null ? `age ${f.ageMin}+` : `age ≤ ${f.ageMax}`);
    }
    if (f.minMin !== null) out.push(`${fmt(f.minMin)}+ min`);
    for (const r of f.rules) if (isNum(r.value)) out.push(`${COL[r.col].label} ${OPS[r.op]} ${fmt(r.value, COL[r.col].d)}`);
    return out.join(" · ");
  }

  // ---------- Database: table ----------

  // Columns without a single value in the filtered rows (e.g. xG for 2025/26 and later) are left out
  // of the table and the CSV export. They stay selected and come back when the filters give them values.
  let emptyCache = { key: "", ids: new Set() };
  function emptyColumns() {
    const rows = filteredRows();
    if (emptyCache.key === cache.key) return emptyCache.ids;
    const ids = new Set();
    if (rows.length) {
      for (const c of NUM_COLUMNS) if (!rows.some((r) => isNum(c.get(r)))) ids.add(c.id);
    }
    emptyCache = { key: cache.key, ids };
    return ids;
  }
  const selectedColumns = () => db.columns.map((id) => COL[id]).filter(Boolean);
  const visibleColumns = () => { const empty = emptyColumns(); return selectedColumns().filter((c) => !empty.has(c.id)); };

  function cellHtml(c, r) {
    const v = c.get(r);
    if (c.type === "num") {
      if (isNum(v)) return fmt(v, c.d);
      const why = has(r.season, c) ? "no value" : `not in the ${r.season} data`;
      return `<span class="na" title="${why}">–</span>`;
    }
    if (c.id === "player") return `<button type="button" class="cell-link">${escapeHtml(v)}</button>`;
    if (c.id === "squad" && v) return clubLinks(r);
    return v ? escapeHtml(v) : `<span class="na">–</span>`;
  }

  function renderTable() {
    const rows = filteredRows();
    const cols = visibleColumns();
    const pages = Math.max(1, Math.ceil(rows.length / db.pageSize));
    db.page = Math.min(Math.max(0, db.page), pages - 1);
    const start = db.page * db.pageSize;
    const pageRows = rows.slice(start, start + db.pageSize);
    state.pageRows = pageRows;

    const th = (c) => {
      const sorted = db.sort.id === c.id;
      const aria = sorted ? (db.sort.dir === "asc" ? "ascending" : "descending") : "none";
      return `<th scope="col" class="${c.type}${c.fixed ? " sticky" : ""}${sorted ? " sorted" : ""}" aria-sort="${aria}">` +
        `<button type="button" data-sort="${c.id}" title="${escapeHtml(c.title)}${c.lower ? " (lower is better)" : ""} – click to sort">` +
        `${escapeHtml(c.label)}${c.cupable && scopeOn().length ? `<span class="cup-mark" aria-hidden="true">+</span>` : ""}<span class="arrow">${sorted ? (db.sort.dir === "asc" ? "▲" : "▼") : ""}</span></button></th>`;
    };
    const body = pageRows.length
      ? pageRows.map((r, i) => `<tr data-i="${i}" class="${r.id === state.player ? (r.season === state.season ? "current sel" : "current") : ""}" title="Open the dashboard for ${escapeHtml(r.player)} (${escapeHtml(r.season)})">` +
        cols.map((c) => `<td class="${c.type}${c.fixed ? " sticky" : ""}">${cellHtml(c, r)}</td>`).join("") + `</tr>`).join("")
      : `<tr class="empty"><td colspan="${cols.length}">No players match these filters.</td></tr>`;
    $("dataTable").innerHTML = `<thead><tr>${cols.map(th).join("")}</tr></thead><tbody>${body}</tbody>`;

    $("dbCount").textContent = `${fmt(rows.length)} ${rows.length === 1 ? "row" : "rows"} (one row per player and season)`;
    const hidden = selectedColumns().filter((c) => emptyColumns().has(c.id));
    $("hiddenCols").hidden = !hidden.length;
    $("hiddenCols").textContent = hidden.length
      ? `${hidden.length} empty ${hidden.length === 1 ? "column" : "columns"} hidden: ${hidden.map((c) => c.label).join(", ")}`
      : "";
    $("hiddenCols").title = hidden.length
      ? `No values for these filters, so not shown: ${hidden.map((c) => c.title).join(", ")}` : "";
    const loadingNote = allLoaded() ? "" : " · loading older seasons …";
    $("dbSubtitle").textContent = `${describeFilters(db.filters)}${cupNote(db.filters.seasons.length ? db.filters.seasons : state.seasons)}${loadingNote}`;
    $("colCount").textContent = cols.length;
    updatePresetButtons();

    $("pager").innerHTML = `
      <span class="muted">${rows.length ? `${fmt(start + 1)}–${fmt(start + pageRows.length)} of ${fmt(rows.length)}` : "0 rows"}</span>
      <span class="pager-nav">
        <button class="btn" type="button" data-page="first" ${db.page === 0 ? "disabled" : ""} aria-label="First page">«</button>
        <button class="btn" type="button" data-page="prev" ${db.page === 0 ? "disabled" : ""} aria-label="Previous page">‹</button>
        <span>Page ${db.page + 1} of ${pages}</span>
        <button class="btn" type="button" data-page="next" ${db.page >= pages - 1 ? "disabled" : ""} aria-label="Next page">›</button>
        <button class="btn" type="button" data-page="last" ${db.page >= pages - 1 ? "disabled" : ""} aria-label="Last page">»</button>
      </span>
      <label class="inline">Rows per page
        <select id="pageSize">${[25, 50, 100, 250].map((n) => `<option${n === db.pageSize ? " selected" : ""}>${n}</option>`).join("")}</select>
      </label>`;
  }

  function onFiltersChanged() {
    db.page = 0;
    persist();
    renderTable();
  }

  // ---------- Database: multi-select dropdowns ----------

  function multiOptions(key) {
    const rows = allRows();
    if (key === "seasons") return state.seasons.slice().reverse().map((s) => [s, s]);
    if (key === "pos") return Object.entries(POS);
    if (key === "roles") return Object.entries(ROLE_NAMES);
    if (key === "leagues") return unique(rows.flatMap((r) => parts(r.comp))).sort(collator.compare).map((x) => [x, x]);
    if (key === "nations") return unique(rows.map((r) => r.nation).filter(Boolean)).sort(collator.compare).map((x) => [x, x]);
    // clubs: narrowed down to the chosen seasons and leagues
    const f = db.filters;
    const scoped = rows.filter((r) => (!f.seasons.length || f.seasons.includes(r.season))
      && (!f.leagues.length || parts(r.comp).some((x) => f.leagues.includes(x))));
    return unique(scoped.flatMap((r) => parts(r.squad))).sort(collator.compare).map((x) => [x, x]);
  }

  function buildMultiSelects() {
    const anchor = $("fName").closest(".field");
    const html = MULTI.map(({ key, label }) => `
      <div class="field">${escapeHtml(label)}
        <details class="dd ms" data-key="${key}">
          <summary class="select"></summary>
          <div class="pop">
            <input type="search" class="ms-search" placeholder="Search …" aria-label="Search ${escapeHtml(label.toLowerCase())}s" autocomplete="off">
            <div class="ms-list" role="group" aria-label="${escapeHtml(label)}"></div>
            <div class="pop-actions"><button type="button" class="link" data-act="clear">Clear selection</button></div>
          </div>
        </details>
      </div>`).join("");
    anchor.insertAdjacentHTML("afterend", html);

    for (const dd of document.querySelectorAll(".ms")) {
      const key = dd.dataset.key;
      const search = dd.querySelector(".ms-search");
      dd.addEventListener("toggle", () => {
        if (!dd.open) { search.value = ""; return; }
        renderMultiList(dd);
        if (!search.hidden && document.activeElement !== search) search.focus();
      });
      search.addEventListener("input", () => renderMultiList(dd));
      dd.querySelector(".ms-list").addEventListener("change", (e) => {
        const value = e.target.value;
        const list = db.filters[key];
        db.filters[key] = e.target.checked ? unique([...list, value]) : list.filter((x) => x !== value);
        updateMultiSummaries();
        onFiltersChanged();
      });
      dd.querySelector("[data-act=clear]").addEventListener("click", () => {
        db.filters[key] = [];
        renderMultiList(dd);
        updateMultiSummaries();
        onFiltersChanged();
      });
    }
  }

  function renderMultiList(dd) {
    const key = dd.dataset.key;
    const selected = db.filters[key];
    const options = multiOptions(key);
    const known = new Set(options.map(([v]) => v));
    const all = [...selected.filter((v) => !known.has(v)).map((v) => [v, v]), ...options]; // keep stale selections visible
    const search = dd.querySelector(".ms-search");
    search.hidden = all.length <= 8;
    const q = norm(search.value.trim());
    const shown = q ? all.filter(([v, l]) => norm(l).includes(q) || norm(v).includes(q)) : all;
    dd.querySelector(".ms-list").innerHTML = shown.length
      ? shown.map(([v, l]) => `<label class="opt"><input type="checkbox" value="${escapeHtml(v)}"${selected.includes(v) ? " checked" : ""}> ${escapeHtml(l)}</label>`).join("")
      : `<p class="muted small">Nothing found.</p>`;
  }

  function updateMultiSummaries() {
    for (const dd of document.querySelectorAll(".ms")) {
      const cfg = MULTI.find((m) => m.key === dd.dataset.key);
      const sel = db.filters[cfg.key];
      const label = (v) => (cfg.key === "pos" ? POS[v] || v : cfg.key === "roles" ? ROLE_NAMES[v] || v : v);
      const summary = dd.querySelector("summary");
      summary.textContent = !sel.length ? cfg.all : sel.length === 1 ? label(sel[0]) : `${sel.length} selected`;
      summary.title = sel.map(label).join(", ");
      summary.classList.toggle("active", sel.length > 0);
    }
  }

  // ---------- Database: stat filters ----------

  function columnOptions(selected) {
    return GROUPS.map((g) => {
      const cols = NUM_COLUMNS.filter((c) => c.group === g);
      if (!cols.length) return "";
      return `<optgroup label="${escapeHtml(g)}">${cols.map((c) =>
        `<option value="${c.id}"${c.id === selected ? " selected" : ""}>${escapeHtml(c.title)}${c.title !== c.label ? ` (${escapeHtml(c.label)})` : ""}</option>`).join("")}</optgroup>`;
    }).join("");
  }

  function renderRules() {
    $("ruleList").innerHTML = db.filters.rules.map((rule, i) => `
      <div class="rule" data-i="${i}">
        <select data-f="col" aria-label="Statistic">${columnOptions(rule.col)}</select>
        <select data-f="op" aria-label="Comparison">${Object.entries(OPS).map(([k, s]) => `<option value="${k}"${k === rule.op ? " selected" : ""}>${s}</option>`).join("")}</select>
        <input type="number" step="any" data-f="value" value="${isNum(rule.value) ? rule.value : ""}" placeholder="value" aria-label="Value">
        <button class="btn icon" type="button" data-f="remove" aria-label="Remove this filter" title="Remove">×</button>
      </div>`).join("");
  }

  // ---------- Database: column picker ----------

  function renderColumnPicker() {
    const on = new Set(db.columns);
    const empty = emptyColumns();
    $("colGroups").innerHTML = GROUPS.map((g) => {
      const cols = COLUMNS.filter((c) => c.group === g);
      const all = cols.every((c) => on.has(c.id));
      return `<fieldset>
        <legend>${escapeHtml(g)} <button type="button" class="link" data-group="${escapeHtml(g)}">${all ? "none" : "all"}</button></legend>
        ${cols.map((c) => `<label class="opt${empty.has(c.id) ? " no-data" : ""}" title="${escapeHtml(c.title)}${empty.has(c.id) ? " – no values for the current filters, so it is not shown" : ""}"><input type="checkbox" value="${c.id}"${on.has(c.id) ? " checked" : ""}${c.fixed ? " disabled" : ""}>
          ${escapeHtml(c.title)}${c.title !== c.label ? ` <span class="muted">${escapeHtml(c.label)}</span>` : ""}</label>`).join("")}
      </fieldset>`;
    }).join("");
  }

  function setColumns(ids) {
    db.columns = orderColumns(ids);
    persist();
    renderColumnPicker();
    renderTable();
  }

  // ---------- Database: position presets ----------

  const orderColumns = (ids) => { const set = new Set([...ids, "player"]); return COLUMNS.filter((c) => set.has(c.id)).map((c) => c.id); };

  function renderPresets() {
    $("presets").innerHTML = PRESETS.map((p) => `<button class="btn chip" type="button" data-preset="${p.pos}" aria-pressed="false"
      title="${escapeHtml(`Columns for ${p.label.toLowerCase()}s, position filter “${p.label}”, sorted by ${COL[p.sort.id].title.toLowerCase()}`)}">${escapeHtml(p.label)}</button>`).join("");
  }

  // A preset counts as active while its columns and its position filter are unchanged
  function updatePresetButtons() {
    const cols = db.columns.join();
    for (const btn of $("presets").querySelectorAll("[data-preset]")) {
      const p = PRESETS.find((x) => x.pos === btn.dataset.preset);
      const active = orderColumns(p.columns).join() === cols && db.filters.pos.length === 1 && db.filters.pos[0] === p.pos;
      btn.setAttribute("aria-pressed", String(active));
    }
  }

  function applyPreset(pos) {
    const p = PRESETS.find((x) => x.pos === pos);
    db.columns = orderColumns(p.columns);
    db.filters.pos = [p.pos];
    db.sort = { ...p.sort };
    updateMultiSummaries();
    renderColumnPicker();
    onFiltersChanged();
  }

  // ---------- Database: saved filters ----------

  const savedFilters = () => (Array.isArray(store.get(SAVED_KEY, [])) ? store.get(SAVED_KEY, []) : [])
    .filter((x) => x && typeof x.name === "string").map((x) => ({ name: x.name, filters: sanitizeFilters(x.filters) }));

  function renderSaved() {
    const list = savedFilters();
    $("savedList").innerHTML = list.length
      ? list.map((x, i) => `<li>
          <button type="button" class="saved-load" data-i="${i}">
            <span class="name">${escapeHtml(x.name)}</span>
            <span class="muted small">${escapeHtml(describeFilters(x.filters))}</span>
          </button>
          <button type="button" class="btn icon" data-del="${i}" aria-label="Delete ${escapeHtml(x.name)}" title="Delete">×</button>
        </li>`).join("")
      : `<li class="muted small empty">No saved filters yet. Set up filters, give them a name and save them here.</li>`;
  }

  function applyFilters(f) {
    db.filters = clone(f);
    syncFilterInputs();
    onFiltersChanged();
  }

  function syncFilterInputs() {
    const f = db.filters;
    $("fName").value = f.q;
    $("fAgeMin").value = f.ageMin ?? "";
    $("fAgeMax").value = f.ageMax ?? "";
    $("fMinMin").value = f.minMin ?? "";
    updateMultiSummaries();
    renderRules();
  }

  // ---------- Database: CSV export ----------

  function exportCsv() {
    const cols = visibleColumns();
    const rows = filteredRows();
    const esc = (v) => { const s = String(v ?? ""); return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const lines = [cols.map((c) => esc(c.group === G.info ? c.label : `${c.label} (${c.title})`)).join(",")];
    for (const r of rows) {
      lines.push(cols.map((c) => {
        const v = c.get(r);
        return c.type === "num" ? (isNum(v) ? String(Number(v.toFixed(c.d))) : "") : esc(v);
      }).join(","));
    }
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `player-stats-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- Database: events ----------

  const numOrNull = (s) => { const n = parseFloat(s); return Number.isFinite(n) ? n : null; };

  function bindDatabase() {
    buildMultiSelects();

    const typed = debounce(onFiltersChanged, 200);
    $("fName").addEventListener("input", (e) => { db.filters.q = e.target.value; typed(); });
    for (const [id, key] of [["fAgeMin", "ageMin"], ["fAgeMax", "ageMax"], ["fMinMin", "minMin"]]) {
      $(id).addEventListener("input", (e) => { db.filters[key] = numOrNull(e.target.value); typed(); });
    }

    $("addRule").addEventListener("click", () => {
      db.filters.rules.push({ col: "gls", op: "gte", value: null });
      renderRules();
      persist();
      $("ruleList").lastElementChild.querySelector("[data-f=col]").focus();
    });
    $("ruleList").addEventListener("change", (e) => {
      const i = +e.target.closest(".rule")?.dataset.i;
      const f = e.target.dataset.f;
      if (f === "col" || f === "op") { db.filters.rules[i][f] = e.target.value; onFiltersChanged(); }
    });
    $("ruleList").addEventListener("input", (e) => {
      if (e.target.dataset.f !== "value") return;
      db.filters.rules[+e.target.closest(".rule").dataset.i].value = numOrNull(e.target.value);
      typed();
    });
    $("ruleList").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-f=remove]");
      if (!btn) return;
      db.filters.rules.splice(+btn.closest(".rule").dataset.i, 1);
      renderRules();
      onFiltersChanged();
    });
    $("resetFilters").addEventListener("click", () => applyFilters(defaultFilters()));

    // Table: sort, select a player, paging
    $("dataTable").addEventListener("click", (e) => {
      const sortBtn = e.target.closest("[data-sort]");
      if (sortBtn) {
        const c = COL[sortBtn.dataset.sort];
        db.sort = db.sort.id === c.id
          ? { id: c.id, dir: db.sort.dir === "asc" ? "desc" : "asc" }
          : { id: c.id, dir: c.type === "num" && !c.lower ? "desc" : "asc" };
        db.page = 0;
        persist();
        renderTable();
        return;
      }
      const clubBtn = e.target.closest("[data-club]");
      if (clubBtn) { openClub(clubBtn.dataset.club, clubBtn.dataset.season); return; }
      const tr = e.target.closest("tbody tr[data-i]");
      if (tr && !window.getSelection()?.toString()) {
        const r = state.pageRows[+tr.dataset.i];
        selectPlayer(r.id, r.season); // also shown in the "Selected player" column
        openDashboard(r.id, r.season);
      }
    });
    $("pager").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-page]");
      if (!btn) return;
      const pages = Math.ceil(filteredRows().length / db.pageSize);
      db.page = { first: 0, prev: db.page - 1, next: db.page + 1, last: pages - 1 }[btn.dataset.page];
      renderTable();
      document.querySelector("#database .table-wrap").scrollTop = 0;
      if (!framed.matches) $("database").scrollIntoView({ block: "start", behavior: "smooth" });
    });
    $("pager").addEventListener("change", (e) => {
      if (e.target.id !== "pageSize") return;
      db.pageSize = +e.target.value;
      db.page = 0;
      persist();
      renderTable();
    });

    // Column picker
    $("colGroups").addEventListener("change", (e) => {
      const set = new Set(db.columns);
      if (e.target.checked) set.add(e.target.value); else set.delete(e.target.value);
      setColumns([...set]);
    });
    $("colGroups").addEventListener("click", (e) => {
      const g = e.target.closest("[data-group]")?.dataset.group;
      if (!g) return;
      const cols = COLUMNS.filter((c) => c.group === g).map((c) => c.id);
      const set = new Set(db.columns);
      const all = cols.every((id) => set.has(id));
      for (const id of cols) { if (all) set.delete(id); else set.add(id); }
      setColumns([...set]);
    });
    $("columnsDd").addEventListener("toggle", () => { if ($("columnsDd").open) renderColumnPicker(); });
    $("columnsDd").querySelector(".pop-actions").addEventListener("click", (e) => {
      const which = e.target.closest("[data-cols]")?.dataset.cols;
      if (which) setColumns(which === "default" ? DEFAULT_COLUMNS : which === "all" ? COLUMNS.map((c) => c.id) : []);
    });

    // Saved filters
    $("savedDd").addEventListener("toggle", () => { if ($("savedDd").open) renderSaved(); });
    $("saveForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const name = $("saveName").value.trim();
      if (!name) return;
      const list = savedFilters().filter((x) => x.name !== name); // same name = overwrite
      list.push({ name, filters: clone(db.filters) });
      list.sort((a, b) => collator.compare(a.name, b.name));
      store.set(SAVED_KEY, list);
      $("saveName").value = "";
      renderSaved();
    });
    $("savedList").addEventListener("click", (e) => {
      const list = savedFilters();
      const load = e.target.closest("[data-i]");
      const del = e.target.closest("[data-del]");
      if (del) {
        list.splice(+del.dataset.del, 1);
        store.set(SAVED_KEY, list);
        renderSaved();
      } else if (load) {
        applyFilters(list[+load.dataset.i].filters);
        $("savedDd").open = false;
      }
    });

    $("exportCsv").addEventListener("click", exportCsv);

    renderPresets();
    $("presets").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-preset]");
      if (btn) applyPreset(btn.dataset.preset);
    });

    // Dropdowns close on outside click and Escape
    document.addEventListener("click", (e) => {
      for (const dd of document.querySelectorAll("details.dd[open]")) if (!dd.contains(e.target)) dd.open = false;
    });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      for (const dd of document.querySelectorAll("details.dd[open]")) { dd.open = false; dd.querySelector("summary").focus(); }
    });
  }

  // ---------- Best players by position ----------
  // Rating score 0–100 = plain average of the player's percentile ranks in the chosen metrics.
  // Comparison group: all players of the same position group in the season (all top 5 leagues) with
  // at least the minimum minutes – the league filter only narrows the list, so scores stay comparable.
  // Position groups come from the detailed Transfermarkt positions (centre-backs, wingers …); without
  // that data, or for a player Transfermarkt has no position for, FBref's main position (GK/DF/MF/FW).

  const BEST_KEY = "pstats.best.v1";
  const GK_METRICS = ["savepct", "ga90", "cspct", "winpct", "psxgd90", "stppct"];
  const MAIN_GROUPS = [
    { pos: "GK", label: "Goalkeepers", metrics: GK_METRICS },
    { pos: "DF", label: "Defenders", metrics: ["tklw90", "int90", "blocks90", "clr90", "recov90", "aerpct", "cmppct", "prgp90", "onpm90", "onga90", "fls90"] },
    { pos: "MF", label: "Midfielders", metrics: ["gls90", "ast90", "xag90", "kp90", "sca90", "prgp90", "prgc90", "cmppct", "succ90", "tklw90", "int90", "recov90", "onpm90"] },
    { pos: "FW", label: "Forwards", metrics: ["npg90", "ast90", "xg90", "xag90", "sot90", "conv", "sca90", "succ90", "onpm90"] },
  ].map((g) => ({ ...g, test: (r) => mainPos(r) === g.pos }));
  const ROLE_GROUPS = [
    { pos: "GK", label: "Goalkeepers", roles: ["GK"], metrics: GK_METRICS },
    { pos: "CB", label: "Centre-backs", roles: ["CB"],
      metrics: ["tklw90", "int90", "blocks90", "clr90", "recov90", "aerpct", "cmppct", "prgp90", "onpm90", "onga90", "fls90"] },
    { pos: "FB", label: "Full-backs", roles: ["LB", "RB"],
      metrics: ["tklw90", "int90", "recov90", "crs90", "kp90", "ast90", "xag90", "prgp90", "prgc90", "succ90", "onpm90"] },
    { pos: "CM", label: "Central midfielders", roles: ["DM", "CM"],
      metrics: ["tklw90", "int90", "recov90", "cmppct", "prgp90", "prgc90", "kp90", "sca90", "gls90", "ast90", "onpm90"] },
    { pos: "AM", label: "Attacking midfielders", roles: ["AM"],
      metrics: ["gls90", "ast90", "xg90", "xag90", "kp90", "sca90", "succ90", "prgc90", "sot90", "sh90", "fld90", "onpm90"] },
    { pos: "W", label: "Wingers", roles: ["LW", "RW", "LM", "RM"],
      metrics: ["npg90", "ast90", "xg90", "xag90", "kp90", "sca90", "succ90", "prgc90", "crs90", "sot90", "fld90", "onpm90"] },
    { pos: "ST", label: "Strikers", roles: ["CF", "SS"], metrics: ["npg90", "ast90", "xg90", "xag90", "sot90", "conv", "sca90", "succ90", "onpm90"] },
  ].map((g) => ({
    ...g,
    // FBref's goalkeepers are reliable: one without a Transfermarkt position still counts as a goalkeeper
    test: g.pos === "GK" ? (r) => r.role === "GK" || (!r.role && isGK(r)) : (r) => g.roles.includes(r.role),
  }));
  const BEST_POS = POSITIONS ? ROLE_GROUPS : MAIN_GROUPS;

  // The group a player is compared with, and the metrics: the detailed position's group, else (no Transfermarkt
  // position) everyone with the same main position, with that position's default metrics
  function compareGroup(r) {
    const g = BEST_POS.find((x) => x.test(r));
    if (g) return { group: g, metrics: best.metrics[g.pos], fallback: false };
    const m = MAIN_GROUPS.find((x) => x.test(r));
    return m ? { group: m, metrics: m.metrics, fallback: true } : null;
  }
  // Metrics to choose from: everything numeric except the player info (age, year of birth)
  const METRIC_GROUPS = [G.p90, ...GROUPS.filter((g) => g !== G.p90 && g !== G.info)];
  const best = { season: "", league: "", minMin: null, metrics: {}, open: new Set() };

  function loadBest() {
    const saved = store.get(BEST_KEY, null) || {};
    best.season = state.seasons.includes(saved.season) ? saved.season : state.seasons[state.seasons.length - 1];
    best.league = typeof saved.league === "string" ? saved.league : "";
    best.minMin = isNum(saved.minMin) ? saved.minMin : null;
    for (const p of BEST_POS) {
      const ids = Array.isArray(saved.metrics?.[p.pos]) ? saved.metrics[p.pos].filter((id) => COL[id]?.type === "num" && COL[id].group !== G.info) : [];
      best.metrics[p.pos] = ids.length ? ids : p.metrics.slice();
    }
  }
  const persistBest = () => store.set(BEST_KEY, { season: best.season, league: best.league, minMin: best.minMin, metrics: best.metrics });

  // Default minimum: 40 % of the most minutes anyone played that season (rounded down to full matches)
  function minMinutesFor(season) {
    if (best.minMin !== null) return best.minMin;
    const max = seasonRows(season).reduce((m, r) => Math.max(m, minutes(r) || 0), 0);
    return Math.floor((max * 0.4) / 90) * 90;
  }
  const bestMinMinutes = () => minMinutesFor(best.season);

  // Share of the group with a worse value (ties count half), 0–100
  function percentileIn(v, sorted, lower) {
    let lo = 0, hi = sorted.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] < v) lo = m + 1; else hi = m; }
    const below = lo;
    hi = sorted.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] <= v) lo = m + 1; else hi = m; }
    const equal = lo - below, above = sorted.length - lo;
    return (((lower ? above : below) + equal / 2) / sorted.length) * 100;
  }

  // Comparison group of one position in one season, with the chosen metrics' distributions.
  // score(r) also works for a player outside the group (e.g. fewer minutes than the minimum).
  // leagues (optional): only players of these leagues – the league comparison (see REF below)
  function positionComparison(season, posGroup, metricIds, leagues = null) {
    const minMin = minMinutesFor(season);
    const group = seasonRows(season).filter((r) => posGroup.test(r) && isNum(minutes(r)) && minutes(r) >= minMin
      && (!leagues || parts(r.comp).some((l) => leagues.includes(l))));
    const chosen = metricIds.map((id) => COL[id]).filter(Boolean);
    const used = chosen.filter((c) => has(season, c));
    const missing = chosen.filter((c) => !has(season, c));
    const dists = used.map((c) => group.map((r) => c.get(r)).filter(isNum).sort((a, b) => a - b));
    const score = (r) => {
      const items = used.map((c, i) => {
        const v = c.get(r);
        return { c, v, p: isNum(v) && dists[i].length ? percentileIn(v, dists[i], c.lower) : 0 };
      });
      const total = items.length ? items.reduce((a, x) => a + x.p, 0) / items.length : null;
      return { r, items, score: total };
    };
    return { group, used, missing, minMin, score, leagues };
  }

  // A score from only a few metrics (seasons without FBref's advanced stats) is a rough guide – say so
  const THIN_METRICS = 6;
  function thinNote(used, missing, season) {
    if (!missing.length || used.length >= THIN_METRICS) return "";
    return `Rough score: only ${used.length} of ${used.length + missing.length} metrics have data for ${season} ` +
      `(FBref has published no xG and few advanced stats since 2025/26).`;
  }

  // ---------- League comparison ----------
  // Ratings and percentiles either against the position group of all top 5 leagues (default, comparable across
  // leagues) or only against the players of the player's own league. A player who changed leagues mid-season has
  // one combined row: their group is the players of both leagues. One setting for the whole page.

  const REF_KEY = "pstats.ref.v1";
  const REFS = [{ key: "all", label: "All leagues" }, { key: "league", label: "Own league" }];
  let ref = store.get(REF_KEY, "all") === "league" ? "league" : "all";
  const byLeague = () => ref === "league";
  const THE = new Set(["Bundesliga", "Premier League"]);
  const leagueName = (ls) => ls.map((l) => (THE.has(l) ? `the ${l}` : l)).join(" and ").replace(/^the (.*) and the /, "the $1 and ");
  // "in the Bundesliga" / "in all top 5 leagues"
  const whereText = (cmp) => (cmp.leagues ? `in ${leagueName(cmp.leagues)}` : "in all top 5 leagues");

  // Comparisons per league set, cached for one render: compFor(r) is the comparison r is measured against
  function comparisons(season, posGroup, metricIds, mode = ref) {
    const cache = new Map();
    return (r) => {
      const ls = mode === "league" ? parts(r.comp) : null;
      const key = ls ? ls.join("|") : "";
      if (!cache.has(key)) cache.set(key, positionComparison(season, posGroup, metricIds, ls && ls.length ? ls : null));
      return cache.get(key);
    };
  }
  // Rank of r in cmp's group by score (null if r is not in the group)
  function rankIn(cmp, r) {
    if (!cmp.group.includes(r)) return null;
    if (!cmp.ranked) cmp.ranked = cmp.group.map((x) => cmp.score(x).score);
    const s = cmp.score(r).score;
    return cmp.ranked.filter((x) => x > s).length + 1;
  }

  function renderRefToggles() {
    for (const t of document.querySelectorAll("[data-ref-toggle]")) {
      t.innerHTML = (t.dataset.refToggle === "plain" ? "" : `<span class="seg-label">Rated against</span>`) + REFS.map((x) =>
        `<button type="button" class="seg${x.key === ref ? " on" : ""}" data-ref="${x.key}" aria-pressed="${x.key === ref}"
          title="${x.key === "all" ? "Ratings and percentiles against the same position in all top 5 leagues" : "Ratings and percentiles only against the same position in the player's own league"}">${x.label}</button>`).join("");
    }
  }
  function setRef(k) {
    if (k === ref) return;
    ref = k;
    store.set(REF_KEY, ref);
    renderRefToggles();
    renderBest();
    if ($("dash").open) renderDashboard();
    if ($("club").open) renderClub();
  }
  function bindRef() {
    for (const t of document.querySelectorAll("[data-ref-toggle]")) {
      t.addEventListener("click", (e) => { const b = e.target.closest("[data-ref]"); if (b) setRef(b.dataset.ref); });
    }
    renderRefToggles();
  }

  function computeBest(pos) {
    const posGroup = BEST_POS.find((x) => x.pos === pos);
    const { group, used, missing, minMin } = positionComparison(best.season, posGroup, best.metrics[pos]);
    const compFor = comparisons(best.season, posGroup, best.metrics[pos]);
    const inLeague = group.filter((r) => !best.league || parts(r.comp).includes(best.league));
    const top = inLeague.map((r) => compFor(r).score(r))
      .filter((x) => isNum(x.score))
      .sort((a, b) => b.score - a.score || minutes(b.r) - minutes(a.r))
      .slice(0, 5);
    // with "own league": the size of each league's group, for the note
    // (one league each – groups of players who changed leagues are left out of the note)
    const sizes = byLeague() ? unique(inLeague.map((r) => compFor(r))).filter((c) => c.leagues?.length === 1)
      .sort((a, b) => collator.compare(a.leagues[0], b.leagues[0])).map((c) => [leagueName(c.leagues), c.group.length]) : null;
    return { group, used, missing, top, minMin, sizes };
  }

  const metricValue = (c, v) => (isNum(v) ? `${fmt(v, c.d)}${c.unit === "%" ? " %" : ""}` : "no value");

  function buildBestCards() {
    $("bestGrid").innerHTML = BEST_POS.map((p) => `
      <article class="card best-card" data-pos="${p.pos}">
        <header class="best-head">
          <h3>${p.label}</h3>
          <details class="dd best-metrics">
            <summary class="btn small">Metrics <span class="badge"></span></summary>
            <div class="pop pop-right">
              <div class="pop-actions">
                <button type="button" class="link" data-act="default">Default for ${p.label.toLowerCase()}</button>
              </div>
              <div class="metric-list"></div>
            </div>
          </details>
        </header>
        <ol class="best-list"></ol>
        <p class="best-note muted small"></p>
      </article>`).join("");

    for (const card of $("bestGrid").querySelectorAll(".best-card")) {
      const pos = card.dataset.pos;
      const dd = card.querySelector(".best-metrics");
      dd.addEventListener("toggle", () => { if (dd.open) renderMetricPicker(card); });
      dd.querySelector(".metric-list").addEventListener("change", (e) => {
        const set = new Set(best.metrics[pos]);
        if (e.target.checked) set.add(e.target.value); else set.delete(e.target.value);
        if (!set.size) { e.target.checked = true; return; } // at least one metric
        best.metrics[pos] = NUM_COLUMNS.filter((c) => set.has(c.id)).map((c) => c.id);
        persistBest();
        renderBestCard(card);
      });
      dd.querySelector("[data-act=default]").addEventListener("click", () => {
        best.metrics[pos] = BEST_POS.find((x) => x.pos === pos).metrics.slice();
        persistBest();
        renderMetricPicker(card);
        renderBestCard(card);
      });
      card.querySelector(".best-list").addEventListener("click", (e) => {
        const sel = e.target.closest("[data-select]");
        if (sel) {
          selectPlayer(sel.dataset.select, best.season);
          showSelectedPlayer();
          return;
        }
        const item = e.target.closest(".best-item");
        if (!item) return;
        const key = `${pos}|${item.dataset.id}`;
        if (best.open.has(key)) best.open.delete(key); else best.open.add(key);
        item.classList.toggle("open");
        item.querySelector(".expand").setAttribute("aria-expanded", String(item.classList.contains("open")));
      });
    }
  }

  function renderMetricPicker(card) {
    const pos = card.dataset.pos;
    const on = new Set(best.metrics[pos]);
    card.querySelector(".metric-list").innerHTML = METRIC_GROUPS.map((g) => {
      const cols = NUM_COLUMNS.filter((c) => c.group === g);
      return `<fieldset><legend>${escapeHtml(g)}</legend>${cols.map((c) => {
        const missing = !has(best.season, c);
        return `<label class="opt${missing ? " no-data" : ""}" title="${escapeHtml(c.title)}${c.lower ? " – lower is better" : ""}${missing ? ` – not in the ${best.season} data` : ""}">
          <input type="checkbox" value="${c.id}"${on.has(c.id) ? " checked" : ""}> ${escapeHtml(c.title)}${c.lower ? ` <span class="muted">↓</span>` : ""}</label>`;
      }).join("")}</fieldset>`;
    }).join("");
  }

  function renderBestCard(card) {
    const pos = card.dataset.pos;
    const label = BEST_POS.find((x) => x.pos === pos).label.toLowerCase();
    const { group, used, missing, top, minMin, sizes } = computeBest(pos);
    card.querySelector(".badge").textContent = used.length;

    card.querySelector(".best-list").innerHTML = top.length ? top.map(({ r, items, score }, i) => {
      const open = best.open.has(`${pos}|${r.id}`);
      const rows = items.slice().sort((a, b) => b.p - a.p).map(({ c, v, p }) => `
        <tr>
          <td>${escapeHtml(c.title)}${c.lower ? ` <span class="muted" title="lower is better">↓</span>` : ""}</td>
          <td class="num">${metricValue(c, v)}</td>
          <td class="pbar"><span class="bar"><i style="width:${p.toFixed(1)}%"></i></span><span class="num">${Math.round(p)}</span></td>
        </tr>`).join("");
      return `<li class="best-item${open ? " open" : ""}" data-id="${escapeHtml(r.id)}">
        <div class="best-row">
          <span class="rank">${i + 1}</span>
          <span class="who">
            <button type="button" class="name" data-select="${escapeHtml(r.id)}" title="Show ${escapeHtml(r.player)} at the top">${escapeHtml(r.player)}</button>
            <span class="muted small">${escapeHtml(r.squad)} · ${escapeHtml(r.comp)} · <span title="${escapeHtml(positionText(r))}">${escapeHtml(r.role || r.pos)}</span> · ${fmt(minutes(r))} min</span>
          </span>
          <span class="score" title="Rating score (0–100)">${fmt(score, 0)}</span>
          <button type="button" class="expand" aria-expanded="${open}" aria-label="Show how the score of ${escapeHtml(r.player)} is calculated">▸</button>
        </div>
        <div class="breakdown">
          <table>
            <thead><tr><th>Metric</th><th class="num">Value</th><th class="num">Percentile</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
          <p class="muted small">Score = average of ${items.length} percentiles = ${items.map((x) => Math.round(x.p)).join(" + ")} ÷ ${items.length} = <strong>${fmt(score, 1)}</strong></p>
        </div>
      </li>`;
    }).join("") : `<li class="muted small empty">No ${label} with at least ${fmt(minMin)} minutes${best.league ? ` in the ${escapeHtml(best.league)}` : ""}.</li>`;

    const notes = [sizes
      ? `${used.length} ${used.length === 1 ? "metric" : "metrics"}, each player compared with the ${label} of their own league (${fmt(minMin)}+ min${sizes.length === 1 ? `: ${fmt(sizes[0][1])} in ${sizes[0][0]}`
        : `; ${sizes.map(([n, k]) => `${n.replace(/^the /, "")} ${fmt(k)}`).join(", ")}`}).`
      : `${used.length} ${used.length === 1 ? "metric" : "metrics"}, compared with ${fmt(group.length)} ${label} (${fmt(minMin)}+ min, all top 5 leagues).`];
    if (missing.length) notes.push(`Left out – not in the ${best.season} data: ${missing.map((c) => c.title).join(", ")}.`);
    const thin = thinNote(used, missing, best.season);
    if (thin) notes.unshift(thin);
    card.querySelector(".best-note").textContent = notes.join(" ");
  }

  function renderBest() {
    const seasons = state.seasons.slice().reverse();
    $("bestSeason").innerHTML = seasons.map((x) => `<option${x === best.season ? " selected" : ""}>${escapeHtml(x)}</option>`).join("");
    const leagues = unique(allRows().flatMap((r) => parts(r.comp))).sort(collator.compare);
    if (best.league && !leagues.includes(best.league)) leagues.push(best.league);
    $("bestLeague").innerHTML = `<option value="">All leagues (top 5)</option>` +
      leagues.map((l) => `<option value="${escapeHtml(l)}"${l === best.league ? " selected" : ""}>${escapeHtml(l)}</option>`).join("");
    $("bestMinMin").value = best.minMin ?? "";
    $("bestMinMin").placeholder = `auto (${fmt(bestMinMinutes())})`;
    $("bestSubtitle").textContent = `Top 5 per position by rating score · ${best.league || "all top 5 leagues"} · season ${best.season}` +
      (byLeague() ? " · rated within their own league" : "") +
      (state.bySeason.has(best.season) ? "" : " · loading …");
    for (const card of $("bestGrid").querySelectorAll(".best-card")) renderBestCard(card);
  }

  function bindBest() {
    loadBest();
    $("bestHowBody").innerHTML = `
      <ol>
        <li><strong>Comparison group:</strong> ${POSITIONS
          ? `all players of the same position group – from their detailed position on Transfermarkt: centre-backs, full-backs (left/right-backs),
            central midfielders (defensive and central), attacking midfielders, wingers (incl. left/right midfielders), strikers (incl. second strikers) –`
          : "all players whose main position (the first one listed) is the same,"} from all top 5 leagues,
          with at least the minimum minutes in the chosen season.${POSITIONS ? " Players Transfermarkt has no position for are not listed." : ""} The league filter only narrows the top 5 list –
          everyone is compared with the same group, so scores are comparable across leagues.
          With <em>Rated against: Own league</em>, each player is compared only with the same position in their own league
          (a player who changed leagues mid-season: with both leagues) – a ranking per league. The setting also applies to the dashboard and the club view.</li>
        <li><strong>Percentile per metric:</strong> for each chosen metric, a player's percentile is the share of the group with a worse value
          (ties count half): 100 = best in the group, 50 = average. For metrics marked ↓ a lower value is better.
          A missing value (e.g. no shots, so no goals per shot) counts as 0.</li>
        <li><strong>Rating score:</strong> the plain average of these percentiles – every metric weighs the same.</li>
        <li>Metrics that are not in a season's data (from 2025/26 e.g. npxG, xAG, progressive passes and pass completion) are left out.
          Choose metrics per position with the <em>Metrics</em> button; click a player to see every value and percentile.</li>
      </ol>`;
    buildBestCards();

    $("bestSeason").addEventListener("change", async (e) => {
      best.season = e.target.value;
      persistBest();
      renderBest();
      if (!state.bySeason.has(best.season)) {
        try { await loadSeason(best.season); } catch (err) { console.warn(err); }
        renderBest();
      }
    });
    $("bestLeague").addEventListener("change", (e) => { best.league = e.target.value; persistBest(); renderBest(); });
    $("bestMinMin").addEventListener("input", debounce((e) => {
      best.minMin = numOrNull(e.target.value);
      persistBest();
      renderBest();
    }, 300));
  }

  // ---------- Switch: league + cups / Champions League / Europa League ----------

  const compNames = (keys) => { const n = keys.map((k) => COMP[k].name); return n.length > 1 ? `${n.slice(0, -1).join(", ")} and ${n.at(-1)}` : n.join(""); };

  // Short note for subtitles: what "+" means, and seasons without data for a switched-on competition
  function cupNote(seasons) {
    const on = scopeOn();
    if (!on.length) return "";
    const gaps = seasons.map((x) => [x, on.filter((k) => !hasCompData(x, k))]).filter(([, ks]) => ks.length);
    return ` · + = incl. ${compNames(on)}${on.includes("cup") ? " (no Coupe de France, no EFL Cup)" : ""}` +
      (gaps.length ? `; no data for ${gaps.map(([x, ks]) => (ks.length === on.length ? x : `${x} (${ks.map((k) => COMP[k].short).join(", ")})`)).join(", ")}` : "");
  }

  function compLine(r, k) {
    const mp = r[`${k}_mp`];
    const n = (v, one, many) => `${fmt(v)} ${v === 1 ? one : many}`;
    const name = k === "cup" ? (r.cups || parts(r.comp).map((l) => CUP_LEAGUES[l]).filter(Boolean).join(" / ") || "domestic cup") : COMP[k].name;
    if (!mp) return `<strong>${escapeHtml(name)}</strong>: no matches`;
    const cards = r[`${k}_crdy`] || r[`${k}_crdr`] ? `, ${fmt(r[`${k}_crdy`])} yellow / ${fmt(r[`${k}_crdr`])} red` : "";
    return `<strong>${escapeHtml(name)}</strong>: ${n(mp, "match", "matches")}, ${fmt(r[`${k}_min`])} min, ` +
      `${n(r[`${k}_gls`], "goal", "goals")}, ${n(r[`${k}_ast`], "assist", "assists")}${cards}`;
  }

  // Cup and European games of the player in the dashboard's season
  function dashCupLine(r) {
    const withData = COMPS.filter((x) => hasCompData(r.season, x.key)).map((x) => x.key);
    if (!withData.length) return `Cups and European competitions: no data for ${escapeHtml(r.season)} yet.`;
    const items = [];
    for (const k of withData) {
      if (k === "cup" && !isNum(r.cup_mp)) { items.push(`Domestic cup: not in the data for ${escapeHtml(r.comp)} (no Coupe de France)`); continue; }
      if (k !== "cup" && !r[`${k}_mp`]) continue; // most players play no European games: leave those out
      items.push(compLine(r, k));
    }
    const through = withData.map((k) => `${COMP[k].short} ${CUPS.seasons[r.season][k].through}`).join(", ");
    const counted = countedFor(r);
    return `${escapeHtml(r.season)} – ${items.join(" · ")} <span class="muted">(games up to: ${escapeHtml(through)})</span>. ` +
      (counted.length ? `Key figures marked “incl. …” count ${compNames(counted)} games too.`
        : "Not counted in the key figures – switch on Cups / CL / EL to include them.");
  }

  function applyScopeTitles() {
    const on = scopeOn();
    for (const c of COLUMNS) {
      if (c.cupable) c.title = on.length ? `${c.baseTitle} (incl. ${on.map((k) => COMP[k].short).join(" + ")})` : c.baseTitle;
    }
    for (const btn of document.querySelectorAll("[data-scope-toggle] [data-scope]")) {
      btn.classList.toggle("on", scope[btn.dataset.scope]);
      btn.setAttribute("aria-pressed", String(scope[btn.dataset.scope]));
    }
  }

  function toggleScope(k) {
    scope[k] = !scope[k];
    store.set(SCOPE_KEY, scope);
    applyScopeTitles();
    renderSpotlight();
    renderTable();
    if ($("columnsDd").open) renderColumnPicker();
    renderBest();
    if ($("dash").open) renderDashboard();
    if ($("club").open) renderClub();
  }

  function bindScope() {
    const toggles = document.querySelectorAll("[data-scope-toggle]"); // top bar and dashboard
    if (!CUPS) { for (const t of toggles) t.hidden = true; return; }
    const saved = store.get(SCOPE_KEY, null);
    if (saved && typeof saved === "object") {
      for (const x of COMPS) scope[x.key] = saved[x.key] === true;
    } else {
      scope.cup = store.get("pstats.scope.v1", false) === true; // earlier "League + cups" setting
    }
    for (const t of toggles) {
      t.innerHTML = `<span class="seg-label">League +</span>` + COMPS.map((x) =>
        `<button type="button" class="seg" data-scope="${x.key}" aria-pressed="false" title="Also count ${escapeHtml(x.about)} in matches, minutes, goals, assists and cards">${x.button}</button>`).join("");
      t.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-scope]");
        if (btn) toggleScope(btn.dataset.scope);
      });
    }
    applyScopeTitles();
  }

  // ---------- Player dashboard (dialog) ----------
  // Opened by clicking a row in the database or the "Dashboard" button next to the selected player.
  // Key figures for the player's position plus percentiles against all players of the same main position
  // (same comparison group and metrics as "Best players by position").

  // The first 8 with data in the season – the later ones stand in for stats a season lacks (since 2025/26
  // FBref has no xG and few advanced stats)
  const DASH_TILES = {
    GK: ["gk_mp", "min", "ga", "saves", "cs", "savepct", "ga90", "psxgd", "cspct"],
    DF: ["mp", "min", "tklw", "int", "clr", "blocks", "recov", "gpa", "onpm", "crdy", "fls"],
    MF: ["mp", "min", "gls", "ast", "kp", "xag", "tklw", "recov", "int", "gpa", "sot"],
    FW: ["mp", "min", "gls", "ast", "xg", "sot", "gls90", "gmxg", "sh", "conv"],
  };
  // others: up to two more players shown side by side with the main one (same season)
  const dash = { id: "", season: "", others: [] };
  const CMP_MAX = 3; // players in a comparison, incl. the main one – one colour each (--series-1 … 3)

  function openDashboard(id, season) {
    if (!playerRow(id, season)) return;
    if (id !== dash.id) dash.others = [];
    dash.id = id;
    dash.season = season;
    renderDashboard();
    const dlg = $("dash");
    if (!dlg.open) dlg.showModal();
    dlg.querySelector(".dash-body").scrollTop = 0;
    $("dashClose").focus();
  }

  const unitOf = (c) => (c.unit === "%" ? " %" : "");

  function dashTiles(r) {
    const seasons = state.seasons;
    const prevSeason = seasons[seasons.indexOf(r.season) - 1];
    const prev = prevSeason ? playerRow(r.id, prevSeason) : null;
    const ids = (DASH_TILES[mainPos(r)] || DASH_TILES.MF).filter((id) => has(r.season, COL[id])).slice(0, 8);
    return ids.map((id) => {
      const c = COL[id];
      const v = c.get(r);
      let delta = "";
      const cmp = compareSeasons(c, r, prev);
      // Totals of a season still in progress are not comparable with a full season: show last season's
      // value for them, and the change (better/worse) only for rates (per 90 minutes, percentages)
      const rate = c.group === G.p90 || c.unit === "%";
      if (cmp && isNum(cmp.v) && isNum(cmp.pv) && rate) {
        delta = deltaHtml(c, cmp, escapeHtml(prev.season));
      } else if (cmp && isNum(cmp.pv)) {
        delta = `<div class="delta">${escapeHtml(prev.season)}: ${fmt(cmp.pv, c.d)}${unitOf(c)}${cmp.leagueOnly ? " (league only)" : ""}</div>`;
      } else if (prev) {
        delta = `<div class="delta">no value for ${escapeHtml(prev.season)}</div>`;
      }
      return `<div class="kpi" title="${escapeHtml(c.title)}${c.lower ? " – lower is better" : ""}">
        <div class="label">${escapeHtml(c.baseTitle)}${c.cupable && inclText(r) ? ` (${inclText(r)})` : ""}</div>
        <div class="value${isNum(v) ? "" : " na"}">${isNum(v) ? fmt(v, c.d) + unitOf(c) : "–"}</div>${delta}</div>`;
    }).join("");
  }

  function renderDashboard() {
    const r = playerRow(dash.id, dash.season);
    if (!r) return;
    $("dashName").textContent = r.player;
    $("dashProfile").textContent = profileText(r)
      + (isNum(r.mvpeak) && isNum(r.mv) && r.mvpeak > r.mv ? ` · peak value ${money(r.mvpeak)}` : "");
    $("dashProfile").hidden = !$("dashProfile").textContent;
    $("dashMeta").innerHTML = [escapeHtml(positionText(r)), clubLinks(r), ...[r.comp, r.nation, isNum(r.age) ? `age ${r.age}` : ""].map(escapeHtml)]
      .filter(Boolean).join(" · ");
    $("dashSeasons").innerHTML = state.seasons.map((s) => {
      const ok = !!playerRow(r.id, s);
      const on = s === r.season;
      return `<button type="button" class="seg${on ? " on" : ""}" data-season="${escapeHtml(s)}" aria-pressed="${on}"${ok ? "" : ` disabled title="No ${escapeHtml(s)} data for this player"`}>${escapeHtml(s)}</button>`;
    }).join("");

    renderCompareBar(r);
    const multi = dash.others.length > 0;
    $("dashSingle").hidden = multi;
    $("dashMulti").hidden = !multi;
    if (multi) { renderComparison(r); return; }

    $("dashTilesTitle").textContent = `Key figures · ${r.season}`;
    $("dashTiles").innerHTML = dashTiles(r);
    $("dashCup").innerHTML = dashCupLine(r);

    const cg = compareGroup(r);
    if (!cg) {
      $("dashCompare").innerHTML = `<p class="muted small">No comparison: the position of this player is unknown.</p>`;
      return;
    }
    const posName = cg.group.label.toLowerCase();
    const allCmp = positionComparison(r.season, cg.group, cg.metrics);
    const ls = parts(r.comp);
    const leagueCmp = ls.length ? positionComparison(r.season, cg.group, cg.metrics, ls) : null;
    const cmp = byLeague() && leagueCmp ? leagueCmp : allCmp;
    const me = cmp.score(r);
    const inGroup = cmp.group.includes(r);
    const where = whereText(cmp);
    // rank in both groups: the chosen one first
    const rankLine = (c) => { const k = rankIn(c, r); return k ? `${fmt(k)} of ${fmt(c.group.length)} ${whereText(c)}` : ""; };
    const ranks = [cmp, cmp === allCmp ? leagueCmp : allCmp].filter(Boolean).map(rankLine).filter(Boolean);
    $("dashCompareTitle").textContent = `Compared with other ${posName} ${where}`;
    const level = (p) => (p >= 67 ? "high" : p >= 34 ? "mid" : "low");

    const rows = me.items.map(({ c, v, p }) => `
      <li class="pct-row" title="${escapeHtml(c.title)}: ${metricValue(c, v)} – better than ${Math.round(p)} % of the ${fmt(cmp.group.length)} ${posName} ${escapeHtml(where)}">
        <span class="pct-label">${escapeHtml(c.title)}${c.lower ? ` <span class="muted" title="lower is better">↓</span>` : ""}</span>
        <span class="pct-value num">${metricValue(c, v)}</span>
        <span class="pct-bar ${level(p)}"><i style="width:${p.toFixed(1)}%"></i><b aria-hidden="true"></b></span>
        <span class="pct-num num">${Math.round(p)}</span>
      </li>`).join("");

    const notes = [
      `Percentile = share of the ${fmt(cmp.group.length)} ${posName} ${where} with at least ${fmt(cmp.minMin)} minutes in ${r.season} with a worse value; 50 = average (marked on each bar).`,
    ];
    if (cmp.leagues && cmp.group.length < 8) notes.push(`Only ${fmt(cmp.group.length)} ${posName} ${where} reach the minimum – percentiles from such a small group are rough.`);
    if (cmp.leagues && cmp.leagues.length > 1) notes.push(`${r.player} played in ${leagueName(cmp.leagues)} this season, so the comparison group is the players of both leagues.`);
    if (!inGroup) notes.push(`${r.player} played ${fmt(minutes(r))} minutes – fewer than the minimum, so the comparison is less reliable.`);
    if (cmp.missing.length) notes.push(`Left out – not in the ${r.season} data: ${cmp.missing.map((c) => c.title).join(", ")}.`);
    const thin = thinNote(cmp.used, cmp.missing, r.season);
    if (thin) notes.unshift(thin);
    if (cg.fallback) {
      notes.push(`Transfermarkt has no detailed position for ${r.player}, so the comparison is with all ${posName} and their default metrics.`);
    } else {
      notes.push(`The metrics are the ones chosen for ${posName} under “Best players by position”.`);
      if (POSITIONS && r.role) notes.push(`Position group from Transfermarkt (${roleName(r)}; one position per player, not per season).`);
    }

    $("dashCompare").innerHTML = `
      <div class="dash-score">
        <div class="kpi score-tile">
          <div class="label">Rating score (0–100)</div>
          <div class="value${isNum(me.score) ? "" : " na"}">${isNum(me.score) ? fmt(me.score, 0) : "–"}</div>
          <div class="delta">${ranks.length ? `Rank ${ranks.join("<br>")}` : "not ranked (too few minutes)"}</div>
        </div>
      </div>
      ${rows ? `<div class="pct-head muted small" aria-hidden="true"><span>Metric</span><span class="num">Value</span><span>Percentile vs. ${posName} ${escapeHtml(where)}</span><span></span></div>
        <ol class="pct-list">${rows}</ol>` : `<p class="muted small">No metrics with data for ${escapeHtml(r.season)}.</p>`}
      <p class="muted small dash-note">${escapeHtml(notes.join(" "))}</p>`;
    renderSimilar(r);
  }

  // ---------- Similar players (dashboard) ----------
  // Players of the same position group and season with the most similar playing style: every player gets a
  // percentile (within that group) for each style metric, and similarity = 100 − the average difference of
  // those percentiles. Team-dependent metrics (+/−) and pure output totals are left out.

  const SIM_METRICS = {
    GK: ["savepct", "ga90", "cspct", "psxgd90", "stppct", "saves90", "cmppct"],
    outfield: ["npg90", "xg90", "sh90", "sot90", "ast90", "xag90", "kp90", "sca90", "prgp90", "prgc90", "succ90",
      "crs90", "cmppct", "tklw90", "int90", "blocks90", "clr90", "recov90", "fld90", "fls90", "aerpct"],
  };
  const SIM_FILTERS = [
    { key: "all", label: "All" },
    { key: "younger", label: "Younger", test: (x, r) => isNum(x.age) && isNum(r.age) && x.age < r.age },
    { key: "same", label: "Same league", test: (x, r) => parts(x.comp).some((l) => parts(r.comp).includes(l)) },
    { key: "league", label: "Other leagues", test: (x, r) => !parts(x.comp).some((l) => parts(r.comp).includes(l)) },
  ];
  const SIM_KEY = "pstats.similar.v1";
  let simFilter = SIM_FILTERS.some((f) => f.key === store.get(SIM_KEY, "all")) ? store.get(SIM_KEY, "all") : "all";
  const simCache = new Map(); // season|group|scope|minimum -> profiles of the group

  // Percentile profile of everyone in the player's comparison group (plus the player, if below the minimum)
  function similarityPool(r, cg) {
    const season = r.season;
    const minMin = minMinutesFor(season);
    const key = `${state.dataVersion}|${season}|${cg.group.pos}|${scopeOn().join(",")}|${minMin}`;
    let pool = simCache.get(key);
    if (!pool) {
      const group = seasonRows(season).filter((x) => cg.group.test(x) && isNum(minutes(x)) && minutes(x) >= minMin);
      // metrics with data for most of the group (FBref's coverage differs per season)
      const ids = SIM_METRICS[cg.group.pos === "GK" ? "GK" : "outfield"];
      const metrics = ids.map((id) => COL[id]).filter((c) => c && has(season, c)
        && group.filter((x) => isNum(c.get(x))).length >= 0.7 * group.length);
      const dists = metrics.map((c) => group.map((x) => c.get(x)).filter(isNum).sort((a, b) => a - b));
      const profile = (x) => metrics.map((c, i) => { const v = c.get(x); return isNum(v) ? percentileIn(v, dists[i], c.lower) : null; });
      pool = { group, metrics, profile, profiles: new Map(group.map((x) => [x, profile(x)])), minMin };
      simCache.set(key, pool);
    }
    return pool;
  }

  function similarPlayers(r, cg, limit = 5) {
    const pool = similarityPool(r, cg);
    const me = pool.profiles.get(r) || pool.profile(r);
    const need = Math.ceil(pool.metrics.length * 0.6);
    const f = SIM_FILTERS.find((x) => x.key === simFilter);
    const out = [];
    for (const [x, prof] of pool.profiles) {
      if (x.id === r.id || (f.test && !f.test(x, r))) continue;
      const diffs = [];
      pool.metrics.forEach((c, i) => { if (me[i] !== null && prof[i] !== null) diffs.push({ c, d: Math.abs(me[i] - prof[i]) }); });
      if (diffs.length < need) continue;
      const sim = 100 - diffs.reduce((a, y) => a + y.d, 0) / diffs.length;
      out.push({ r: x, sim, diffs });
    }
    out.sort((a, b) => b.sim - a.sim || minutes(b.r) - minutes(a.r));
    return { pool, list: out.slice(0, limit) };
  }

  function renderSimilar(r) {
    $("simFilter").innerHTML = SIM_FILTERS.map((f) => `<button type="button" class="seg${f.key === simFilter ? " on" : ""}" data-sim="${f.key}" aria-pressed="${f.key === simFilter}">${f.label}</button>`).join("");
    const cg = compareGroup(r);
    if (!cg) { $("simList").innerHTML = `<p class="muted small">No similar players: the position of this player is unknown.</p>`; return; }
    const posName = cg.group.label.toLowerCase();
    const { pool, list } = similarPlayers(r, cg);
    if (pool.metrics.length < 4) { $("simList").innerHTML = `<p class="muted small">Too few metrics in the ${escapeHtml(r.season)} data to compare playing styles.</p>`; return; }
    const full = dash.others.length >= CMP_MAX - 1;
    const rows = list.map(({ r: x, sim, diffs }, i) => {
      const sorted = diffs.slice().sort((a, b) => a.d - b.d);
      const alike = sorted.slice(0, 3).map((y) => y.c.title).join(", ");
      const apart = sorted.slice(-2).reverse().map((y) => y.c.title).join(", ");
      const short = `closest in ${sorted.slice(0, 3).map((y) => y.c.label).join(", ")} · differs most in ${sorted.slice(-2).reverse().map((y) => y.c.label).join(", ")}`;
      const inCmp = dash.others.includes(x.id);
      return `<li class="sim-row" title="Most alike: ${escapeHtml(alike)}. Biggest differences: ${escapeHtml(apart)}.">
        <span class="sim-rank muted">${i + 1}</span>
        <span class="sim-who"><button type="button" class="cell-link sim-name" data-open="${escapeHtml(x.id)}" title="Open the dashboard of ${escapeHtml(x.player)}">${escapeHtml(x.player)}</button>
          <span class="muted small">${escapeHtml([positionText(x), x.squad, x.comp, isNum(x.age) ? `age ${x.age}` : "", money(x.mv)].filter(Boolean).join(" · "))}</span>
          <span class="muted small sim-why">${escapeHtml(short)}</span></span>
        <span class="sim-val num"><b>${fmt(sim, 0)}</b><span class="muted small"> % similar</span></span>
        <button type="button" class="btn small" data-cmp="${escapeHtml(x.id)}"${inCmp || full ? " disabled" : ""}
          title="${inCmp ? "Already in the comparison" : full ? `Up to ${CMP_MAX} players` : `Compare ${escapeHtml(r.player)} with ${escapeHtml(x.player)}`}">${inCmp ? "Added" : "Compare"}</button>
      </li>`;
    }).join("");
    const filterName = { younger: " younger", same: " same-league", league: " other-league" }[simFilter] || "";
    const notes = [`Playing style compared with the ${fmt(pool.group.length)} ${posName} with at least ${fmt(pool.minMin)} minutes in ${r.season}: each player's percentile in ${pool.metrics.length} metrics (${pool.metrics.map((c) => c.label).join(", ")}); similarity = 100 − the average gap between the percentiles.`];
    if (!pool.profiles.has(r)) notes.push(`${r.player} played fewer minutes than the minimum, so the profile is less reliable.`);
    $("simList").innerHTML = (rows ? `<ol class="sim-list">${rows}</ol>` : `<p class="muted small">No${filterName} ${escapeHtml(posName)} with enough data.</p>`)
      + `<p class="muted small dash-note">${escapeHtml(notes.join(" "))}</p>`;
  }

  // ---------- Player comparison (inside the dashboard) ----------

  const cmpColor = (i) => `var(--series-${i + 1})`;
  const cmpDot = (i) => `<i class="cmp-dot" style="background:${cmpColor(i)}" aria-hidden="true"></i>`;

  // Chips for the players in the comparison, and the search field's suggestions (players of this season)
  function renderCompareBar(r) {
    const ids = [dash.id, ...dash.others];
    $("cmpChips").innerHTML = ids.length < 2 ? "" : ids.map((id, i) => {
      const p = playerRow(id, r.season) || (state.byPlayer.get(id) || [])[0];
      const name = escapeHtml(p ? p.player : id.split("|")[0]);
      return `<li class="cmp-chip">${cmpDot(i)}${i === 0
        ? `<span>${name}</span>`
        : `<button type="button" class="cmp-name" data-main="${escapeHtml(id)}" title="Make ${name} the main player">${name}</button>
           <button type="button" class="cmp-remove" data-remove="${escapeHtml(id)}" aria-label="Remove ${name} from the comparison" title="Remove">✕</button>`}</li>`;
    }).join("");
    const input = $("cmpInput");
    const full = ids.length >= CMP_MAX;
    input.disabled = full;
    input.placeholder = full ? `Up to ${CMP_MAX} players – remove one to add another` : "Type a name …";
    const key = `${state.dataVersion}|${r.season}|${ids.join(",")}`;
    if (dash.listKey !== key) {
      dash.listKey = key;
      $("cmpList").innerHTML = seasonRows(r.season).filter((x) => !ids.includes(x.id))
        .sort((a, b) => collator.compare(a.player, b.player))
        .map((x) => `<option value="${escapeHtml(optionLabel(x))}"></option>`).join("");
    }
  }

  function addToComparison(text) {
    const ids = [dash.id, ...dash.others];
    // most minutes first, so a part of a name finds the regular player (e.g. "Mbapp" → Kylian, not Ethan)
    const rows = seasonRows(dash.season).filter((x) => !ids.includes(x.id))
      .sort((a, b) => (minutes(b) || 0) - (minutes(a) || 0));
    const hit = findByText(text, rows);
    if (!hit || ids.length >= CMP_MAX) return false;
    dash.others.push(hit.id);
    $("cmpInput").value = "";
    renderDashboard();
    return true;
  }

  // Key figures of all players, side by side: the main player's position decides which ones.
  // The best value of a row is marked – not for matches/minutes, which say how much someone played.
  const NO_BEST = new Set(["mp", "min", "gk_mp"]);

  function renderComparison(main) {
    const season = main.season;
    const players = [dash.id, ...dash.others].map((id) => ({ id, r: playerRow(id, season) }));
    const present = players.filter((p) => p.r);
    const rawName = (p) => (p.r ? p.r.player : (state.byPlayer.get(p.id) || [])[0]?.player || p.id.split("|")[0]);
    const name = (p) => escapeHtml(rawName(p));
    const head = players.map((p, i) => `<th scope="col">${cmpDot(i)}${name(p)}${p.r ? `<span class="muted small">${escapeHtml(p.r.squad)}</span>` : `<span class="muted small">no ${escapeHtml(season)} data</span>`}</th>`).join("");

    const infoRow = (label, f) => `<tr class="info"><th scope="row">${label}</th>${players.map((p) => `<td>${p.r ? escapeHtml(f(p.r) || "–") : "–"}</td>`).join("")}</tr>`;
    const ids = (DASH_TILES[mainPos(main)] || DASH_TILES.MF).filter((id) => has(season, COL[id]));
    const statRows = ids.map((id) => {
      const c = COL[id];
      const vals = players.map((p) => (p.r ? c.get(p.r) : null));
      const nums = vals.filter(isNum);
      const bestV = !NO_BEST.has(id) && nums.length > 1 && new Set(nums).size > 1 ? (c.lower ? Math.min(...nums) : Math.max(...nums)) : null;
      const cells = players.map((p, i) => {
        const v = vals[i];
        const best = isNum(v) && v === bestV;
        const tip = [best ? `Best of the ${nums.length}` : "", c.cupable && p.r && inclText(p.r) ? inclText(p.r) : ""].filter(Boolean).join(" · ");
        return `<td class="num${best ? " cmp-best" : ""}"${tip ? ` title="${escapeHtml(tip)}"` : ""}>${isNum(v) ? fmt(v, c.d) + unitOf(c) : "–"}</td>`;
      }).join("");
      const incl = c.cupable && present.some((p) => inclText(p.r)) ? `<span class="cup-mark" aria-hidden="true">+</span>` : "";
      return `<tr><th scope="row" title="${escapeHtml(c.title)}${c.lower ? " – lower is better" : ""}">${escapeHtml(c.baseTitle)}${c.lower ? ` <span class="muted" title="lower is better">↓</span>` : ""}${incl}</th>${cells}</tr>`;
    }).join("");

    // Percentiles: every player against the main player's comparison group, with its metrics
    const cg = compareGroup(main);
    let pctHtml = `<p class="muted small">No percentiles: the position of ${escapeHtml(main.player)} is unknown.</p>`;
    const notes = [];
    if (cg) {
      const posName = cg.group.label.toLowerCase();
      // all top 5 leagues: one group for everyone; own league: each player against their own league's group
      const compFor = comparisons(season, cg.group, cg.metrics);
      const cmp = compFor(main);
      const cmps = players.map((p) => (p.r ? compFor(p.r) : null));
      const scored = players.map((p, i) => (p.r ? cmps[i].score(p.r) : null));
      const tiles = players.map((p, i) => {
        const s = scored[i];
        const rank = s ? rankIn(cmps[i], s.r) : null;
        const of = s ? `of ${fmt(cmps[i].group.length)}${byLeague() ? ` ${whereText(cmps[i])}` : ""}` : "";
        return `<div class="kpi cmp-score" style="--c:${cmpColor(i)}">
          <div class="label">${cmpDot(i)}${name(p)}</div>
          <div class="value${s && isNum(s.score) ? "" : " na"}">${s && isNum(s.score) ? fmt(s.score, 0) : "–"}</div>
          <div class="delta">${!s ? `no ${escapeHtml(season)} data` : rank ? `Rank ${fmt(rank)} ${escapeHtml(of)}` : "not ranked (too few minutes or other position)"}</div></div>`;
      }).join("");
      const rows = cmp.used.map((c, k) => {
        const lines = players.map((p, i) => {
          const it = scored[i]?.items[k];
          if (!it) return `<div class="cmp-line"><span class="pct-value num">–</span><span class="pct-bar"><b aria-hidden="true"></b></span><span class="pct-num num">–</span></div>`;
          return `<div class="cmp-line" title="${name(p)}: ${metricValue(c, it.v)} – better than ${Math.round(it.p)} % of the ${fmt(cmps[i].group.length)} ${posName} ${escapeHtml(whereText(cmps[i]))}">
            <span class="pct-value num">${metricValue(c, it.v)}</span>
            <span class="pct-bar"><i style="width:${it.p.toFixed(1)}%;background:${cmpColor(i)}"></i><b aria-hidden="true"></b></span>
            <span class="pct-num num">${Math.round(it.p)}</span></div>`;
        }).join("");
        return `<li class="cmp-pct-row"><span class="pct-label">${escapeHtml(c.title)}${c.lower ? ` <span class="muted" title="lower is better">↓</span>` : ""}</span><div class="cmp-lines">${lines}</div></li>`;
      }).join("");
      pctHtml = `<div class="kpis cmp-scores">${tiles}</div>
        ${rows ? `<div class="cmp-pct-row cmp-pct-head muted small" aria-hidden="true"><span>Metric</span><div class="cmp-line"><span class="num">Value</span><span>Percentile vs. ${escapeHtml(posName)}${byLeague() ? " of their own league" : ""}</span><span></span></div></div>
        <ol class="pct-list">${rows}</ol>` : `<p class="muted small">No metrics with data for ${escapeHtml(season)}.</p>`}`;
      notes.push(byLeague()
        ? `Each player is compared with the ${posName} of their own league with at least ${fmt(cmp.minMin)} minutes in ${season} (${unique(present.map((p) => compFor(p.r))).map((c) => `${(c.leagues || []).join(" + ")} ${fmt(c.group.length)}`).join(", ")}), using the metrics chosen for ${posName} under “Best players by position”. Percentile = share of that group with a worse value; 50 = average (marked on each bar). The rating score is the average of the percentiles – it says how someone stands within their league, so scores from different leagues are not directly comparable.`
        : `Everyone is compared with the ${fmt(cmp.group.length)} ${posName} with at least ${fmt(cmp.minMin)} minutes in ${season} (all top 5 leagues) – the comparison group of ${main.player} – using the metrics chosen for ${posName} under “Best players by position”. Percentile = share of that group with a worse value; 50 = average (marked on each bar). The rating score is the average of the percentiles.`);
      const other = present.filter((p) => p.r !== main && !cg.group.test(p.r)).map((p) => p.r.player);
      if (other.length) notes.push(`${other.join(" and ")} ${other.length > 1 ? "play" : "plays"} another position, so ${other.length > 1 ? "their" : "the"} values are measured against ${posName} too.`);
      const few = present.filter((p) => isNum(minutes(p.r)) && minutes(p.r) < cmp.minMin).map((p) => `${p.r.player} (${fmt(minutes(p.r))})`);
      if (few.length) notes.push(`Fewer minutes than the minimum, so less reliable: ${few.join(", ")}.`);
      if (cmp.missing.length) notes.push(`Left out – not in the ${season} data: ${cmp.missing.map((c) => c.title).join(", ")}.`);
      const thin = thinNote(cmp.used, cmp.missing, season);
      if (thin) notes.unshift(thin);
    }
    if (statRows.includes("cup-mark")) notes.unshift(`+ = incl. ${compNames(scopeOn())} games where the data has them (see the switch above${scope.cup ? "; no Coupe de France, no EFL Cup" : ""}).`);
    const absent = players.filter((p) => !p.r).map(rawName);
    if (absent.length) notes.push(`No ${season} data for ${absent.join(", ")} – pick another season or remove them.`);

    $("dashMulti").innerHTML = `
      <section aria-labelledby="cmpTitle">
        <h3 id="cmpTitle">Key figures · ${escapeHtml(season)}</h3>
        <div class="cmp-wrap"><table class="cmp-table">
          <thead><tr><th scope="col"><span class="sr-only">Metric</span></th>${head}</tr></thead>
          <tbody>${infoRow("Position", positionText)}${infoRow("League", (x) => x.comp)}${infoRow("Age", (x) => (isNum(x.age) ? String(x.age) : ""))}${PROFILES ? infoRow("Market value", (x) => (isNum(x.mv) ? `${money(x.mv)} (${monthText(x.mvdate)})` : ""))
            + infoRow("Height", (x) => (isNum(x.height) ? `${fmt(x.height / 100, 2)} m` : "")) + infoRow("Foot", (x) => FOOT[x.foot] || "")
            + infoRow("Contract until", (x) => monthText(x.contract)) : ""}${statRows}</tbody>
        </table></div>
      </section>
      <section aria-labelledby="cmpPctTitle">
        <h3 id="cmpPctTitle">Rating and percentiles${cg ? ` vs. ${escapeHtml(cg.group.label.toLowerCase())}` : ""}</h3>
        ${pctHtml}
        ${notes.length ? `<p class="muted small dash-note">${escapeHtml(notes.join(" "))}</p>` : ""}
      </section>`;
  }

  function bindDashboard() {
    const dlg = $("dash");
    $("dashClose").addEventListener("click", () => dlg.close());
    // click on the backdrop (outside the dialog box) closes it
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
    $("dashSeasons").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-season]");
      if (btn && !btn.disabled) { dash.season = btn.dataset.season; renderDashboard(); }
    });
    $("openDash").addEventListener("click", () => openDashboard(state.player, state.season));

    const input = $("cmpInput");
    // picking a suggestion fills in its exact text: add right away; Enter adds the best match of what was typed
    input.addEventListener("input", () => {
      const v = input.value.trim();
      if (v && [...$("cmpList").options].some((o) => o.value === v)) addToComparison(v);
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); if (!addToComparison(input.value)) input.select(); }
    });
    $("simFilter").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-sim]");
      if (!btn) return;
      simFilter = btn.dataset.sim;
      store.set(SIM_KEY, simFilter);
      renderSimilar(playerRow(dash.id, dash.season));
    });
    $("simList").addEventListener("click", (e) => {
      const cmp = e.target.closest("[data-cmp]");
      const open = e.target.closest("[data-open]");
      if (cmp && !cmp.disabled) {
        dash.others.push(cmp.dataset.cmp);
        renderDashboard();
        $("dash").querySelector(".dash-body").scrollTop = 0;
      } else if (open) {
        openDashboard(open.dataset.open, dash.season);
      }
    });
    $("cmpChips").addEventListener("click", (e) => {
      const rm = e.target.closest("[data-remove]");
      const main = e.target.closest("[data-main]");
      if (rm) {
        dash.others = dash.others.filter((id) => id !== rm.dataset.remove);
        renderDashboard();
        input.focus();
      } else if (main) { // swap: the clicked player becomes the main one, the old main one stays in the comparison
        const id = main.dataset.main;
        dash.others = dash.others.map((x) => (x === id ? dash.id : x));
        dash.id = id;
        renderDashboard();
      }
    });
  }

  // ---------- Club view (dialog) ----------
  // Opened by clicking a club name (database, player header, dashboard). The squad of one season: key figures,
  // recent results (current season) and every player who played for the club, by position, with the rating score
  // from "Best players by position". Players who changed clubs mid-season have combined stats for both clubs.

  const SQUAD_GROUPS = [
    { label: "Goalkeepers", roles: ["GK"], main: "GK" },
    { label: "Defenders", roles: ["CB", "LB", "RB"], main: "DF" },
    { label: "Midfielders", roles: ["DM", "CM", "AM", "LM", "RM"], main: "MF" },
    { label: "Forwards", roles: ["LW", "RW", "CF", "SS"], main: "FW" },
  ];
  const squadGroup = (r) => SQUAD_GROUPS.find((g) => (r.role ? g.roles.includes(r.role) : mainPos(r) === g.main)) || null;
  const SQUAD_COLS = [
    { id: "player", label: "Player", text: true },
    { id: "pos", label: "Pos", text: true, get: (r) => r.role || r.pos },
    { id: "age", label: "Age" },
    { id: "mp", label: "MP" },
    { id: "min", label: "Min" },
    { id: "gls", label: "Gls" },
    { id: "ast", label: "Ast" },
    { id: "rating", label: "Rating", title: "Rating score 0–100 against the same position group – in all top 5 leagues or in the player's own league, see “Rated against” (as in “Best players by position”); grey = fewer minutes than the minimum" },
    { id: "mv", label: "MV €m" },
    { id: "contract", label: "Contract", text: true },
  ];
  const club = { name: "", season: "", sort: { id: "min", dir: "desc" } };

  function clubRows(name, season) {
    return seasonRows(season).filter((r) => parts(r.squad).includes(name));
  }
  // The club's league: from players who only played for this club (a transfer's "Lens / Crystal Palace" row
  // has "Ligue 1 / Premier League")
  function clubLeague(name, season) {
    const rows = clubRows(name, season);
    const own = rows.find((r) => parts(r.squad).length === 1);
    if (own) return own.comp;
    const r = rows[0];
    return r ? parts(r.comp)[parts(r.squad).indexOf(name)] || parts(r.comp)[0] : "";
  }
  function clubsOf(league, season) {
    const set = new Set();
    for (const r of seasonRows(season)) if (parts(r.squad).length === 1 && r.comp === league) set.add(r.squad);
    return [...set].sort(collator.compare);
  }

  async function openClub(name, season = state.season) {
    if (!state.bySeason.has(season)) { try { await loadSeason(season); } catch (_) { return; } }
    if (!clubRows(name, season).length) return;
    club.name = name;
    club.season = season;
    if ($("dash").open) $("dash").close();
    renderClub();
    const dlg = $("club");
    if (!dlg.open) dlg.showModal();
    dlg.querySelector(".dash-body").scrollTop = 0;
    $("clubClose").focus();
  }

  function renderClub() {
    const { name, season } = club;
    const rows = clubRows(name, season);
    const league = clubLeague(name, season);
    $("clubName").textContent = name;
    $("clubMeta").textContent = [league, season, `${rows.length} players used`].filter(Boolean).join(" · ");
    $("clubSeasons").innerHTML = state.seasons.map((s) => {
      const ok = !state.bySeason.has(s) || clubRows(name, s).length > 0;
      const on = s === season;
      return `<button type="button" class="seg${on ? " on" : ""}" data-season="${escapeHtml(s)}" aria-pressed="${on}"${ok ? "" : ` disabled title="${escapeHtml(name)} is not in the ${escapeHtml(s)} data (not in a top 5 league)"`}>${escapeHtml(s)}</button>`;
    }).join("");
    $("clubPick").innerHTML = clubsOf(league, season).map((c) => `<option${c === name ? " selected" : ""}>${escapeHtml(c)}</option>`).join("");

    // Rating score per player, against their position group (cached per group for this render)
    const comps = new Map();
    const rating = (r) => {
      const cg = compareGroup(r);
      if (!cg) return null;
      const key = cg.group.pos + (cg.fallback ? "*" : "");
      if (!comps.has(key)) comps.set(key, comparisons(season, cg.group, cg.metrics));
      const cmp = comps.get(key)(r);
      const s = cmp.score(r).score;
      return isNum(s) ? { v: s, low: !(isNum(minutes(r)) && minutes(r) >= cmp.minMin) } : null;
    };
    const rated = new Map(rows.map((r) => [r, rating(r)]));
    const value = (r, id) => (id === "rating" ? rated.get(r)?.v ?? null : id === "pos" ? (r.role || r.pos) : COL[id] ? COL[id].get(r) : r[id]);

    // Key figures
    const only = rows.filter((r) => parts(r.squad).length === 1);
    const top = (id) => rows.filter((r) => isNum(COL[id].get(r)) && COL[id].get(r) > 0).sort((a, b) => COL[id].get(b) - COL[id].get(a))[0];
    const withMv = rows.filter((r) => isNum(r.mv));
    const mins = rows.filter((r) => isNum(minutes(r)) && minutes(r) > 0 && isNum(r.age));
    const avgAge = mins.length ? mins.reduce((a, r) => a + r.age * minutes(r), 0) / mins.reduce((a, r) => a + minutes(r), 0) : null;
    const best = rows.filter((r) => rated.get(r) && !rated.get(r).low).sort((a, b) => rated.get(b).v - rated.get(a).v)[0];
    const tile = (label, valueHtml, sub, title = "") => `<div class="kpi"${title ? ` title="${escapeHtml(title)}"` : ""}><div class="label">${label}</div>
      <div class="value${valueHtml === "–" ? " na" : ""}">${valueHtml}</div>${sub ? `<div class="delta">${sub}</div>` : ""}</div>`;
    const who = (r, v) => (r ? `<button type="button" class="cell-link" data-open="${escapeHtml(r.id)}">${escapeHtml(r.player)}</button>${v}` : "");
    const gls = top("gls"), ast = top("ast");
    $("clubTilesTitle").textContent = `Key figures · ${season}`;
    $("clubTiles").innerHTML = [
      tile("Players used", fmt(rows.length), only.length < rows.length ? `${rows.length - only.length} also played for another club` : ""),
      PROFILES ? tile("Squad market value", withMv.length ? money(withMv.reduce((a, r) => a + r.mv, 0)) : "–",
        withMv.length ? `${withMv.length} of ${rows.length} players with a value` : "", "Sum of the players' Transfermarkt market values for this season") : "",
      tile("Average age", isNum(avgAge) ? fmt(avgAge, 1) : "–", "weighted by minutes played"),
      tile(`Top scorer${COL.gls.cupable && inclText(rows[0] || {}) ? ` (${inclText(rows[0])})` : ""}`, gls ? fmt(COL.gls.get(gls)) : "–", who(gls, "")),
      tile("Most assists", ast ? fmt(COL.ast.get(ast)) : "–", who(ast, "")),
      tile(byLeague() ? "Best rating (within league)" : "Best rating", best ? fmt(rated.get(best).v, 0) : "–", who(best, best ? ` · ${escapeHtml(positionText(best))}` : ""), "Highest rating score among players with at least the minimum minutes"),
    ].join("");

    // Recent results (current season only)
    const m = MATCHES && season === MATCHES.season ? MATCHES.clubs[name] : null;
    $("clubFormSec").hidden = !m;
    if (m) {
      const now = Date.now();
      const next = m.next.filter((x) => new Date(x.date).getTime() > now);
      $("clubForm").innerHTML = `
        <div class="club-matches">
          <ol class="match-list">${m.last.length ? m.last.map((x) => `
            <li>
              <span class="date">${escapeHtml(shortDate(x.date))}</span>
              <span class="comp">${escapeHtml(x.comp)}</span>
              <span class="ha" title="${x.home ? "Home" : "Away"}">${x.home ? "H" : "A"}</span>
              <span class="opp">${escapeHtml(x.opp)}</span>
              <span class="score">${x.gf}–${x.ga}${x.pens ? `<span class="pens">pens ${x.pens[0]}–${x.pens[1]}</span>` : ""}</span>
              <span class="res ${x.res}" title="${RES_TEXT[x.res]}">${x.res}</span>
            </li>`).join("") : `<li class="muted">No matches played yet.</li>`}</ol>
          <div class="club-next">
            <div class="k muted small">Next matches</div>
            ${next.length ? next.map((x) => `<div class="club-next-item"><b>${x.home ? "vs" : "at"} ${escapeHtml(x.opp)}</b>
              <span class="muted small">${escapeHtml(new Date(x.date).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))} · ${escapeHtml(x.comp)}</span></div>`).join("")
              : `<p class="muted small">No upcoming match in the data.</p>`}
          </div>
        </div>
        <p class="muted small dash-note">League and Champions League, latest first; cup matches not included${MATCHES.updated ? ` · results up to ${escapeHtml(shortDate(MATCHES.updated))}` : ""}.</p>`;
    }

    // Squad by position group, sorted within each group
    const { id: sid, dir } = club.sort;
    const sortCol = SQUAD_COLS.find((c) => c.id === sid);
    const cmp = (a, b) => {
      const va = sid === "player" ? a.player : value(a, sid), vb = sid === "player" ? b.player : value(b, sid);
      const na = va === null || va === "" || va === undefined, nb = vb === null || vb === "" || vb === undefined;
      if (na || nb) return na - nb;
      // ratings from too few minutes after the reliable ones
      if (sid === "rating" && rated.get(a).low !== rated.get(b).low) return rated.get(a).low - rated.get(b).low;
      const d = sortCol.text ? collator.compare(String(va), String(vb)) : va - vb;
      return (dir === "asc" ? d : -d) || (minutes(b) || 0) - (minutes(a) || 0);
    };
    const groups = [...SQUAD_GROUPS, { label: "Position unknown" }].map((g) => ({
      g, rows: rows.filter((r) => (g.roles ? squadGroup(r) === g : !squadGroup(r))).sort(cmp),
    })).filter((x) => x.rows.length);
    const cols = SQUAD_COLS.filter((c) => c.id !== "mv" || PROFILES).filter((c) => c.id !== "contract" || PROFILES);
    const cell = (c, r) => {
      if (c.id === "player") {
        const others = parts(r.squad).filter((x) => x !== name);
        return `<td class="text"><button type="button" class="cell-link" data-open="${escapeHtml(r.id)}" title="Open the dashboard of ${escapeHtml(r.player)}">${escapeHtml(r.player)}</button>${others.length ? ` <span class="muted small" title="Also played for ${escapeHtml(others.join(", "))} this season – the stats include both clubs">↔ ${escapeHtml(others.join(", "))}</span>` : ""}</td>`;
      }
      if (c.id === "pos") return `<td class="text" title="${escapeHtml(positionText(r))}">${escapeHtml(value(r, "pos") || "–")}</td>`;
      if (c.id === "contract") return `<td class="text">${r.contract ? escapeHtml(monthText(r.contract)) : `<span class="na">–</span>`}</td>`;
      if (c.id === "rating") {
        const x = rated.get(r);
        return x ? `<td class="num${x.low ? " na" : ""}"${x.low ? ` title="fewer minutes than the minimum – less reliable"` : ""}>${fmt(x.v, 0)}</td>` : `<td class="num"><span class="na">–</span></td>`;
      }
      const col = COL[c.id];
      const v = col.get(r);
      return `<td class="num">${isNum(v) ? fmt(v, col.d) : `<span class="na">–</span>`}</td>`;
    };
    const head = cols.map((c) => {
      const on = c.id === sid;
      const col = COL[c.id];
      const mark = col?.cupable && scopeOn().length ? `<span class="cup-mark" aria-hidden="true">+</span>` : "";
      return `<th class="${c.text ? "text" : "num"}${on ? " sorted" : ""}" aria-sort="${on ? (dir === "asc" ? "ascending" : "descending") : "none"}">
        <button type="button" data-sort="${c.id}" title="${escapeHtml(c.title || col?.title || c.label)}">${escapeHtml(c.label)}${mark}<span class="arrow">${on ? (dir === "asc" ? "▲" : "▼") : ""}</span></button></th>`;
    }).join("");
    const body = groups.map(({ g, rows: rs }) => `<tbody>
      <tr class="squad-group"><th colspan="${cols.length}" scope="colgroup">${escapeHtml(g.label)} <span class="muted small">${rs.length}</span></th></tr>
      ${rs.map((r) => `<tr>${cols.map((c) => cell(c, r)).join("")}</tr>`).join("")}</tbody>`).join("");
    $("clubSquadTitle").textContent = `Squad · ${season}`;
    $("clubSquad").innerHTML = `<div class="squad-wrap"><table class="squad-table"><thead><tr>${head}</tr></thead>${body}</table></div>
      <p class="muted small dash-note">${escapeHtml([
        "Everyone who played at least once in the league for the club. Click a name for the player's dashboard, a column header to sort within the position groups.",
        only.length < rows.length ? "↔ = also played for another club this season; their stats include both clubs." : "",
        scopeOn().length ? `+ = incl. ${compNames(scopeOn())} games where the data has them.` : "",
      ].filter(Boolean).join(" "))}</p>`;
  }

  function bindClub() {
    const dlg = $("club");
    $("clubClose").addEventListener("click", () => dlg.close());
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg) { dlg.close(); return; }
      const open = e.target.closest("[data-open]");
      if (open) { dlg.close(); openDashboard(open.dataset.open, club.season); return; }
      const sort = e.target.closest("[data-sort]");
      if (sort) {
        const id = sort.dataset.sort;
        const c = SQUAD_COLS.find((x) => x.id === id);
        club.sort = club.sort.id === id ? { id, dir: club.sort.dir === "asc" ? "desc" : "asc" } : { id, dir: c.text ? "asc" : "desc" };
        renderClub();
      }
    });
    $("clubSeasons").addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-season]");
      if (!btn || btn.disabled) return;
      if (!state.bySeason.has(btn.dataset.season)) { try { await loadSeason(btn.dataset.season); } catch (_) { return; } }
      if (!clubRows(club.name, btn.dataset.season).length) { renderClub(); return; }
      club.season = btn.dataset.season;
      renderClub();
    });
    $("clubPick").addEventListener("change", (e) => { club.name = e.target.value; renderClub(); dlg.querySelector(".dash-body").scrollTop = 0; });
    // club names in the player header and the dashboard
    for (const el of [$("playerMeta"), $("dashMeta")]) {
      el.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-club]");
        if (btn) openClub(btn.dataset.club, btn.dataset.season);
      });
    }
  }

  // ---------- Start ----------

  const fail = (msg) => { document.querySelector("main").innerHTML = `<p>${escapeHtml(msg)}</p>`; };

  async function init() {
    if (!DATA) { fail("Could not load the data (data/players.js)."); return; }
    state.seasons = DATA.seasons.slice();
    state.available = Object.fromEntries(Object.entries(DATA.available).map(([s, f]) => [s, new Set(f)]));
    for (const s of PROFILES?.seasons || []) if (state.available[s]) for (const f of PROFILE_FIELDS) state.available[s].add(f);
    for (const [season, comps] of Object.entries(CUPS?.seasons || {})) {
      for (const k of Object.keys(comps)) if (COMP[k] && state.available[season]) for (const f of compFields(k)) state.available[season].add(f);
    }
    state.season = state.seasons[state.seasons.length - 1];
    $("playerMeta").textContent = "Loading data …";
    try {
      await loadSeason(state.season); // newest season first, the rest follows in the background
    } catch (err) {
      fail(`${err.message}. Please reload the page.`);
      return;
    }

    $("footer").innerHTML =
      `Data: <a href="${escapeHtml(DATA.source)}" target="_blank" rel="noopener">Football Players Stats on Kaggle</a> ` +
      `(Hubert Sidorowicz, MIT licence), sourced from <a href="https://fbref.com" target="_blank" rel="noopener">FBref</a>; ` +
      `the 2024/25 advanced stats (xG, progressive passes …) originally come from Opta (Stats Perform) · Updated: ${escapeHtml(DATA.generated)} · ` +
      `Seasons: ${state.seasons.join(", ")} · Mid-season transfers are combined per season. ` +
      `Since 2025/26 FBref has no xG and few advanced stats (xG, key passes, tackles, progressive passes …): ` +
      `those columns are hidden for these seasons, and ratings and similar players use the stats that remain.` +
      (MATCHES ? `<br>Match results: <a href="${escapeHtml(MATCHES.source)}" target="_blank" rel="noopener">Live European Football Match Results on Kaggle</a> ` +
        `(Adrian Julius Aluoch, <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a>; ` +
        `filtered to the clubs here and club names adapted) · ` +
        `Football data provided by the <a href="https://www.football-data.org" target="_blank" rel="noopener">Football-Data.org</a> API.` : "") +
      (CUPS ? `<br>Domestic cups (DFB-Pokal, Copa del Rey, FA Cup, Coppa Italia), Champions League and Europa League: ` +
        `<a href="${escapeHtml(CUPS.source)}" target="_blank" rel="noopener">Football Data from Transfermarkt on Kaggle</a> (David Cariboo, CC0), ` +
        `sourced from <a href="https://www.transfermarkt.com" target="_blank" rel="noopener">Transfermarkt</a> · ` +
        `${Object.entries(CUPS.seasons).map(([x, v]) => `${x}: games up to ${Object.values(v).map((g) => g.through).sort().pop()}`).join(", ")}. ` +
        `The source has no Coupe de France, no EFL Cup and no qualifying rounds, and no data after July 2026 (so none for 2026/27); ` +
        `the 2025/26 finals of the DFB-Pokal, FA Cup, Coppa Italia, Champions League and Europa League are missing. ` +
        `With Cups / CL / EL switched on, matches, minutes, goals, assists and cards include those games; all other stats are league games only.` : "") +
      (POSITIONS ? `<br>Detailed positions (Role, position groups for comparisons): Transfermarkt, same dataset – one position per player as of mid-2026, ` +
        `not per season; ${fmt(Object.keys(POSITIONS.players).length)} players matched, the others are compared by their FBref main position.` : "") +
      (PROFILES ? `<br>Market values, height, foot and contracts: Transfermarkt, same dataset – valuations up to ${escapeHtml(PROFILES.asOf)}, ` +
        `so a season's market value is the last one up to its end (for ${escapeHtml(PROFILES.seasons[PROFILES.seasons.length - 1])} the one from before the season); ` +
        `contracts as of then, without those that had run out (no renewals or summer transfers after that). ` +
        `Market values are Transfermarkt's estimates, not actual transfer fees.` : "") +
      `<br>Rating scores, percentiles and similar players are this site's own calculations (explained under “Best players by position”). ` +
      `A private, non-commercial project, not affiliated with FBref / Sports Reference, Opta, Transfermarkt, football-data.org, Kaggle, ` +
      `the leagues or the clubs; club and competition names belong to their owners. No guarantee that the data is complete or correct.` +
      `<br>Privacy: no cookies, no tracking, nothing loaded from other servers – your settings (columns, filters, saved filters, theme) ` +
      `stay in your browser's local storage. The site is hosted on GitHub Pages; GitHub logs visitors' IP addresses ` +
      `(<a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement" target="_blank" rel="noopener">GitHub's privacy statement</a>). ` +
      `Code: <a href="https://github.com/vttoly/football-player-stats" target="_blank" rel="noopener">GitHub</a> (MIT licence; the data keeps the licences named above).`;
    $("dataSource").textContent = `Europe's top 5 leagues · ${state.seasons[0]} to ${state.seasons[state.seasons.length - 1]}`;

    $("playerSearch").addEventListener("change", (e) => {
      const r = findByText(e.target.value, seasonRows());
      if (r) selectPlayer(r.id); else refreshSpotlightControls();
    });
    $("seasonSelect").addEventListener("change", async (e) => {
      const season = e.target.value;
      if (!state.bySeason.has(season)) {
        $("playerMeta").textContent = `Loading ${season} …`;
        try { await loadSeason(season); } catch (err) { $("playerMeta").textContent = err.message; return; }
        if ($("seasonSelect").value !== season) return; // the user picked another season meanwhile
      }
      state.season = season;
      if (!playerRow(state.player)) state.player = defaultPlayer();
      refreshSpotlightControls();
      renderSpotlight();
      renderTable();
    });

    $("themeToggle").addEventListener("click", () => {
      const root = document.documentElement;
      const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
      root.dataset.theme = dark ? "light" : "dark";
      try { localStorage.setItem("theme", root.dataset.theme); } catch (_) { /* ignore */ }
    });
    try {
      const saved = localStorage.getItem("theme");
      if (saved) document.documentElement.dataset.theme = saved;
    } catch (_) { /* ignore */ }

    bindScope(); // before the first render: it decides what the numbers count
    bindRef();
    loadDbState();
    bindDatabase();
    syncFilterInputs();
    renderColumnPicker();

    state.player = defaultPlayer();
    refreshSpotlightControls();
    renderSpotlight();
    renderTable();
    bindBest();
    renderBest();
    bindDashboard();
    bindClub();

    // Older seasons: needed for the database, the change vs. last season and the selected player
    for (const season of state.seasons.slice().reverse()) {
      if (state.bySeason.has(season)) continue;
      try { await loadSeason(season); } catch (err) { console.warn(err); continue; }
      refreshSpotlightControls({ background: true });
      renderSpotlight();
      renderTable();
      renderBest();
      if ($("dash").open) renderDashboard(); // more seasons to switch to, change vs. last season
      if ($("club").open) renderClub();
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
