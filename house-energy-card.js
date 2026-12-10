// House Energy Card (+ House Power Graph Card)
// Isometric house view of solar, grid, home and the big loads, with live animated flows.
const HEC_VERSION = "1.4.2";
console.info(`%c HOUSE-ENERGY-CARD %c v${HEC_VERSION} `,
  "background:#1f2933;color:#f6c344;font-weight:700", "background:#f6c344;color:#1f2933");

const ISO = 0.866;
const OX = 196;      // horizontal origin: centres the plot in a 420-wide view
const SOLAR_X = 120; // x of the SOLAR callout leader

class HouseEnergyCard extends HTMLElement {
  setConfig(config) {
    if (!config.solar || !config.grid) throw new Error("solar and grid entities are required");
    this._config = {
      title: "Energy",
      panels: [],
      ...config,
    };
    this._built = false;
    this._key = null;
    this._today = null;
    this._todayAt = 0;
    if (this._hass) this.hass = this._hass;
  }

  getCardSize() { return 8; }
  getGridOptions() { return { columns: 12, rows: "auto", min_columns: 6 }; }

  set hass(hass) {
    this._hass = hass;
    const first = !this._built;
    if (first) this._build();
    // only redraw when a watched entity changed
    const c = this._config;
    const ids = [c.solar, c.grid, c.home, c.hot_water, c.pool, c.aircon, c.aircon_climate, ...(c.panels || [])].filter(Boolean);
    const key = ids.map(id => hass.states[id] ? hass.states[id].state : "-").join("|");
    if (first || key !== this._key) { this._key = key; this._update(); }
    if (Date.now() - this._todayAt > 5 * 60 * 1000) this._fetchToday();
  }

  // ---------- helpers ----------
  _watts(entity) {
    const s = entity && this._hass.states[entity];
    if (!s) return null;
    const v = parseFloat(s.state);
    if (!isFinite(v)) return null;
    const u = (s.attributes.unit_of_measurement || "W").toLowerCase();
    return u === "kw" ? v * 1000 : u === "mw" ? v * 1e6 : v;
  }
  _fmt(w) {
    if (w === null) return "—";
    const a = Math.abs(w);
    return a >= 1000 ? `${(a / 1000).toFixed(2)} kW` : `${Math.round(a)} W`;
  }
  _p(x, y, z) { // world → screen
    return [OX + (x - y) * ISO, 152 + (x + y) * 0.5 - z];
  }
  _pts(list) { return list.map(([x, y, z]) => this._p(x, y, z).join(",")).join(" "); }
  _moreInfo(entity) {
    if (!entity) return;
    const ev = new Event("hass-more-info", { bubbles: true, composed: true });
    ev.detail = { entityId: entity };
    this.dispatchEvent(ev);
  }

  async _fetchToday() {
    this._todayAt = Date.now();
    const c = this._config;
    if (!c.production_total) return;
    const get = async (id) => {
      if (!id) return null;
      try {
        const r = await this._hass.callWS({
          type: "recorder/statistic_during_period",
          statistic_id: id,
          calendar: { period: "day" },
          types: ["change"],
          units: { energy: "kWh" },
        });
        return typeof r.change === "number" ? r.change : null;
      } catch (e) { return null; }
    };
    const [prod, imp, exp] = await Promise.all([
      get(c.production_total), get(c.import_total), get(c.export_total)]);
    this._today = { prod, imp, exp };
    this._updateToday();
  }

  // ---------- build ----------
  _build() {
    const L = 200, D = 110, H = 62, R = 50;
    const P = (x, y, z) => this._p(x, y, z);
    const pts = (l) => this._pts(l);

    // roof plane (front slope): eave y=D,z=H  →  ridge y=D/2,z=H+R
    const eave0 = [-8, D + 10, H - 6], eave1 = [L + 8, D + 10, H - 6];
    const ridge0 = [-8, D / 2, H + R], ridge1 = [L + 8, D / 2, H + R];
    const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

    // 11 panels: 6 on the top row, 5 on the bottom row
    const panels = [];
    const rows = [[6, 0.52, 0.92], [5, 0.1, 0.48]];
    let idx = 0;
    rows.forEach(([n, v0, v1]) => {
      const cols = 6, gap = 0.012, startU = 0.06, spanU = 0.88;
      const w = spanU / cols;
      const offset = (cols - n) * w / 2;
      for (let i = 0; i < n; i++) {
        const u0 = startU + offset + i * w + gap, u1 = startU + offset + (i + 1) * w - gap;
        const at = (u, v) => lerp(lerp(eave0, eave1, u), lerp(ridge0, ridge1, u), v);
        const q = [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
        const c = lerp(lerp(q[0], q[1], 0.5), lerp(q[3], q[2], 0.5), 0.5);
        panels.push({ q, c, i: idx++ });
      }
    });
    this._panelGeom = panels;

    // anchor points for flows
    const meter = P(20, D, 30);               // meter box on front wall, left
    const poleBase = P(-14, D + 26, 0);       // grid pole out front-left
    const poleTop = P(-14, D + 26, 46);
    const pole = poleBase;
    const win = P(118, D, 32);                // living area
    const hws = P(L + 14, D - 18, 0);         // hot water tank, beside right wall
    const pool = P(196, D + 22, 0);          // pool corner nearest the side yard
    const AC_Y = 40;                          // unit centre along the gable wall (y)
    const ac = P(L + 12, AC_Y, H + 22);         // outdoor unit, wall-mounted high on the gable end
    const roofDrop = P(3, D + 10, H - 6);
    this._anchors = { meter, roofDrop, pole, win, hws, pool, ac };
    const homePt = P(L, D * 0.55, 34);
    // point on the roof directly below the SOLAR label (x=74 on screen)
    const solarPt = (() => { const y = D * 0.82, z = H + R * 0.35; const x = (SOLAR_X - OX) / ISO + y; return P(x, y, z); })();

    const path = (id, d) => `<path id="${id}" d="${d}" class="wire"/>`;
    const M = (p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;

    const wires = [
      // solar: from the array's left edge, down the roof slope, down the wall corner into the meter
      path("w-solar", `M${M(P(3, D + 10 - 65 * 0.72, H - 6 + 56 * 0.72))} L${M(P(3, D + 10, H - 6))} L${M(P(3, D, H - 12))} L${M(P(3, D, 30))} L${M(P(12, D, 30))}`),
      // grid: out of the meter, along the wall, overhead to the pole
      path("w-grid", `M${M(P(12, D, 24))} L${M(P(0, D, 24))} L${M(poleTop)}`),
      // home: along the wall into the living area
      path("w-home", `M${M(P(28, D, 30))} L${M(P(104, D, 30))}`),
      // hot water: down from the meter, along the base of the wall, round the corner to the tank
      path("w-hws", `M${M(P(20, D, 20))} L${M(P(20, D, 6))} L${M(P(L, D, 6))} L${M(P(L, D - 18, 6))} L${M(P(L + 6, D - 18, 6))}`),
      // pool: tees off the wall run out to the pool
      path("w-pool", `M${M(P(140, D, 6))} L${M(P(140, D + 22, 1))}`),
      // air con: same wall run as the tank, then back along the side wall to the condenser
          ].join("");

    const poolQuad = [[92, D + 26, 0], [192, D + 26, 0], [192, D + 74, 0], [92, D + 74, 0]];
    const bush = (x, y, r, c = "#8fb87b") => { const [sx, sy] = P(x, y, 0);
      return `<g class="bush"><ellipse cx="${sx.toFixed(1)}" cy="${(sy + 1).toFixed(1)}" rx="${(r * 1.3).toFixed(1)}" ry="${(r * 0.55).toFixed(1)}" class="bush-shadow"/>
        <circle cx="${(sx - r * 0.5).toFixed(1)}" cy="${(sy - r * 0.6).toFixed(1)}" r="${(r * 0.8).toFixed(1)}" fill="${c}"/>
        <circle cx="${(sx + r * 0.5).toFixed(1)}" cy="${(sy - r * 0.55).toFixed(1)}" r="${(r * 0.75).toFixed(1)}" fill="${c}"/>
        <circle cx="${sx.toFixed(1)}" cy="${(sy - r).toFixed(1)}" r="${(r * 0.85).toFixed(1)}" fill="${c}" class="bush-top"/></g>`; };
    const hlines = (x0, x1, y, z0, z1, step) => { let o = ""; for (let z = z0 + step; z < z1; z += step) o += `<polyline points="${pts([[x0, y, z], [x1, y, z]])}"/>`; return o; };
    const sidelines = (y0, y1, x, z0, z1, step) => { let o = ""; for (let z = z0 + step; z < z1; z += step) o += `<polyline points="${pts([[x, y0, z], [x, y1, z]])}"/>`; return o; };
    const winFrame = (x0, x1, z0, z1, mull) => {
      const q = [[x0, D, z0], [x1, D, z0], [x1, D, z1], [x0, D, z1]];
      let o = `<polygon class="win-frame" points="${pts(q)}"/>`;
      mull.forEach(t => { const x = x0 + (x1 - x0) * t; o += `<polyline class="mullion" points="${pts([[x, D, z0], [x, D, z1]])}"/>`; });
      o += `<polyline class="mullion" points="${pts([[x0, D, z0 + (z1 - z0) * 0.62], [x1, D, z0 + (z1 - z0) * 0.62]])}"/>`;
      o += `<polygon class="sill" points="${pts([[x0 - 2, D, z0], [x1 + 2, D, z0], [x1 + 2, D + 3, z0 - 1.5], [x0 - 2, D + 3, z0 - 1.5]])}"/>`;
      return o; };

    const svg = `
<svg viewBox="0 0 420 384" xmlns="http://www.w3.org/2000/svg" class="scene">
  <defs>
    <linearGradient id="g-roof" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#8a929c"/><stop offset="1" stop-color="#737b86"/></linearGradient>
    <linearGradient id="g-front" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#fbfbfc"/><stop offset="1" stop-color="#eceef1"/></linearGradient>
    <linearGradient id="g-side" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#dfe3e7"/><stop offset="1" stop-color="#d3d8de"/></linearGradient>
    <linearGradient id="g-panel" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#34558f"/><stop offset="1" stop-color="#1c2f55"/></linearGradient>
    <linearGradient id="g-window" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffd27a"/><stop offset="1" stop-color="#f0a83c"/></linearGradient>
    <linearGradient id="g-water" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#3fb6d9"/><stop offset="1" stop-color="#1d6f8f"/></linearGradient>
    <linearGradient id="hw-tk" x1="0" x2="1"><stop offset="0" stop-color="#c9ced4"/><stop offset=".35" stop-color="#f7f8f9"/><stop offset=".6" stop-color="#e6e9ed"/><stop offset="1" stop-color="#aeb5bd"/></linearGradient>
    <linearGradient id="hw-top" x1="0" x2="1"><stop offset="0" stop-color="#dfe3e7"/><stop offset="1" stop-color="#fbfbfc"/></linearGradient>
    <linearGradient id="hw-pipe" x1="0" x2="1"><stop offset="0" stop-color="#b87333"/><stop offset=".5" stop-color="#e0a26a"/><stop offset="1" stop-color="#a5652b"/></linearGradient>
    <radialGradient id="hw-glow"><stop offset="0" stop-color="#ff7a2f" stop-opacity=".9"/><stop offset="1" stop-color="#ff7a2f" stop-opacity="0"/></radialGradient>
    <filter id="f-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="4"/></filter>
    <filter id="f-glow" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="3"/></filter>
  </defs>

  <!-- lawn, path and shadow -->
  <polygon class="lawn" points="${pts([[-24, -16, 0], [L + 40, -16, 0], [L + 40, D + 90, 0], [-24, D + 90, 0]])}"/>
  <polygon class="lawn-edge" points="${pts([[-24, D + 90, 0], [L + 40, D + 90, 0], [L + 40, D + 90, -4], [-24, D + 90, -4]])}"/>
  <polygon class="lawn-edge2" points="${pts([[L + 40, -16, 0], [L + 40, D + 90, 0], [L + 40, D + 90, -4], [L + 40, -16, -4]])}"/>
  <polygon class="path" points="${pts([[54, D, 0], [72, D, 0], [72, D + 90, 0], [54, D + 90, 0]])}"/>
  <polygon class="house-shadow" filter="url(#f-soft)" points="${pts([[L, -4, 0], [L + 34, 14, 0], [L + 34, D + 8, 0], [L, D + 4, 0]])}"/>
  <polygon class="plinth-shadow" points="${pts([[-2, D, 0], [L + 2, D, 0], [L + 2, D + 4, 0], [-2, D + 4, 0]])}"/>

  <!-- pool -->
  <polygon class="pool-edge" points="${pts([[86, D + 20, 0], [198, D + 20, 0], [198, D + 80, 0], [86, D + 80, 0]])}"/>
  <polygon class="pool-inner" points="${pts([[92, D + 26, 0], [192, D + 26, 0], [192, D + 26, -5], [92, D + 26, -5]])}"/>
  <polygon id="pool-water" fill="url(#g-water)" points="${pts(poolQuad.map(([x, y]) => [x, y, -2]))}"/>
  <g id="pool-ripples" class="ripples">
    <polyline points="${pts([[106, D + 40, -2], [170, D + 40, -2]])}"/>
    <polyline points="${pts([[114, D + 54, -2], [178, D + 54, -2]])}"/>
    <polyline points="${pts([[104, D + 66, -2], [160, D + 66, -2]])}"/>
  </g>

  <!-- tree behind, left -->
  <g class="tree">
    <polyline class="trunk" points="${pts([[L + 26, 4, 0], [L + 26, 4, 34]])}"/>
    ${(() => { const [tx, ty] = P(L + 26, 4, 46); return `<circle cx="${(tx - 9).toFixed(1)}" cy="${(ty + 6).toFixed(1)}" r="15" fill="#7fae6d"/><circle cx="${(tx + 9).toFixed(1)}" cy="${(ty + 4).toFixed(1)}" r="14" fill="#8dba7a"/><circle cx="${tx.toFixed(1)}" cy="${(ty - 8).toFixed(1)}" r="15" fill="#99c486"/>`; })()}
  </g>

  <!-- side wall + gable (x=L) -->
  <polygon fill="url(#g-side)" points="${pts([[L, 0, 0], [L, D, 0], [L, D, H], [L, D / 2, H + R], [L, 0, H]])}"/>
  <g class="boards">${sidelines(0, D, L, 4, H, 5)}</g>
  <polygon class="plinth side" points="${pts([[L, 0, 0], [L, D, 0], [L, D, 4], [L, 0, 4]])}"/>
  <polygon class="win side-win" points="${pts([[L, 22, 18], [L, 52, 18], [L, 52, 44], [L, 22, 44]])}"/>
  <polygon class="win-frame" points="${pts([[L, 22, 18], [L, 52, 18], [L, 52, 44], [L, 22, 44]])}"/>
  <polyline class="mullion" points="${pts([[L, 37, 18], [L, 37, 44]])}"/>
  <polygon class="vent" points="${pts([[L, D / 2 - 5, H + 30], [L, D / 2 + 5, H + 30], [L, D / 2, H + 39]])}"/>
  <!-- front wall (y=D) -->
  <polygon fill="url(#g-front)" points="${pts([[0, D, 0], [L, D, 0], [L, D, H], [0, D, H]])}"/>
  <g class="boards">${hlines(0, L, D, 4, H, 5)}</g>
  <polygon class="plinth" points="${pts([[0, D, 0], [L, D, 0], [L, D, 4], [0, D, 4]])}"/>
  <polyline class="corner" points="${pts([[L, D, 0], [L, D, H]])}"/>
  <!-- windows -->
  <g id="windows">
    <polygon class="win" points="${pts([[96, D, 14], [150, D, 14], [150, D, 50], [96, D, 50]])}"/>
    <polygon class="win" points="${pts([[160, D, 14], [186, D, 14], [186, D, 50], [160, D, 50]])}"/>
    <polygon class="win-glow" filter="url(#f-glow)" points="${pts([[96, D, 14], [186, D, 14], [186, D, 50], [96, D, 50]])}"/>
    ${winFrame(96, 150, 14, 50, [1 / 3, 2 / 3])}
    ${winFrame(160, 186, 14, 50, [0.5])}
  </g>
  <polygon class="door-frame" points="${pts([[50, D, 0], [76, D, 0], [76, D, 46], [50, D, 46]])}"/>
  <polygon class="door" points="${pts([[52, D, 0], [74, D, 0], [74, D, 44], [52, D, 44]])}"/>
  <polygon class="door-glass" points="${pts([[66, D, 6], [71, D, 6], [71, D, 38], [66, D, 38]])}"/>
  ${(() => { const [hx, hy] = P(56, D, 22); return `<circle cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="1.1" class="handle"/>`; })()}
  ${bush(30, D + 8, 6)} ${bush(84, D + 8, 5, "#86b173")}
  <!-- meter box -->
  <polygon class="meter" points="${pts([[12, D, 20], [28, D, 20], [28, D, 40], [12, D, 40]])}"/>
  <polyline class="meter-line" points="${pts([[14, D, 34], [26, D, 34]])}"/>

  <!-- air con feed: drawn before the tank so it runs behind it -->
  <path id="w-ac" class="wire" d="M${M(P(20, D, 20))} L${M(P(20, D, 6))} L${M(P(L, D, 6))} L${M(P(L, AC_Y + 6, 6))} L${M(P(L, AC_Y + 6, H + 4))}"/>
  <g id="dots-ac"></g>

  <!-- hot water tank -->
  <!-- hot water system: steel cylinder, copper pipes, relief valve, element cover (glows when heating) -->
  <g class="hws" id="hws-band" transform="translate(${(hws[0] - 35 * 0.46).toFixed(1)},${(hws[1] - 106 * 0.46).toFixed(1)}) scale(0.46)">
    <ellipse cx="35" cy="106" rx="27" ry="5" fill="#000" opacity=".1"/>
    <path d="M13 100 h44 v4 a22 4 0 0 1 -44 0 z" fill="#8d96a0"/>
    <path d="M27 20 v-12 h-14" fill="none" stroke="url(#hw-pipe)" stroke-width="4" stroke-linecap="round"/>
    <path d="M43 20 v-14 h14" fill="none" stroke="url(#hw-pipe)" stroke-width="4" stroke-linecap="round"/>
    <path d="M12 26 a23 8 0 0 1 46 0 v72 a23 6 0 0 1 -46 0 z" fill="url(#hw-tk)" stroke="#9aa2ab" stroke-width="1"/>
    <ellipse cx="35" cy="26" rx="23" ry="8" fill="url(#hw-top)" stroke="#9aa2ab" stroke-width="1"/>
    <path d="M12 34 a23 6 0 0 0 46 0" fill="none" stroke="#b4bcc5" stroke-width="1"/>
    <path d="M12 92 a23 6 0 0 0 46 0" fill="none" stroke="#b4bcc5" stroke-width="1"/>
    <rect x="56" y="38" width="7" height="5" rx="1.2" fill="url(#hw-pipe)"/>
    <path d="M62 37 l4 -5" stroke="#5f6770" stroke-width="2" stroke-linecap="round"/>
    <rect x="26" y="44" width="18" height="11" rx="1.5" fill="#fff" stroke="#c3c9d0" stroke-width=".8"/>
    <rect class="hw-cover" x="25" y="70" width="20" height="16" rx="4" stroke="#aab3bd" stroke-width=".8"/>
    <ellipse class="hw-glow" cx="35" cy="78" rx="24" ry="19" fill="url(#hw-glow)"/>
  </g>

  <!-- roof -->
  <polygon class="fascia" points="${pts([eave0, eave1, [eave1[0], eave1[1], eave1[2] - 3.5], [eave0[0], eave0[1], eave0[2] - 3.5]])}"/>
  <polygon class="barge" points="${pts([eave1, ridge1, [ridge1[0], ridge1[1], ridge1[2] - 3.5], [eave1[0], eave1[1], eave1[2] - 3.5]])}"/>
  <polygon fill="url(#g-roof)" points="${pts([eave0, eave1, ridge1, ridge0])}"/>
  <g class="courses">${[0.12, 0.24, 0.36, 0.48, 0.6, 0.72, 0.84].map(t => `<polyline points="${pts([lerp(eave0, ridge0, t), lerp(eave1, ridge1, t)])}"/>`).join("")}</g>
  <polyline class="gutter" points="${pts([[eave0[0], eave0[1] + 1, eave0[2] - 3.5], [eave1[0], eave1[1] + 1, eave1[2] - 3.5]])}"/>
  <polygon class="ridge-cap" points="${pts([ridge0, ridge1, [ridge1[0], ridge1[1] + 4, ridge1[2] - 3], [ridge0[0], ridge0[1] + 4, ridge0[2] - 3]])}"/>
  <g id="panels">
    ${panels.map(p => `<polygon class="panel" data-i="${p.i}" fill="url(#g-panel)" points="${pts(p.q)}"/>`).join("")}
    ${panels.map(p => `<polygon class="panel-sun" data-i="${p.i}" points="${pts(p.q)}"/>`).join("")}
    ${panels.map(p => { const m0 = lerp(p.q[0], p.q[3], 0.5), m1 = lerp(p.q[1], p.q[2], 0.5), n0 = lerp(p.q[0], p.q[1], 0.5), n1 = lerp(p.q[3], p.q[2], 0.5);
      return `<polyline class="panel-cell" points="${pts([m0, m1])}"/><polyline class="panel-cell" points="${pts([n0, n1])}"/>`; }).join("")}
  </g>

  <!-- air con outdoor unit: on brackets high on the gable; grille spins while it runs, LED shows the mode -->
  ${(() => { const x0 = L, x1 = L + 12, y0 = AC_Y - 12, y1 = AC_Y + 12, z0 = H + 4, z1 = H + 22, yc = AC_Y, zc = (z0 + z1) / 2;
    const ring = (r) => pts(Array.from({ length: 28 }, (_, k) => { const t = k / 28 * 2 * Math.PI; return [x1, yc + r * Math.cos(t), zc + r * 0.92 * Math.sin(t)]; }));
    const [lx, ly] = P(x1 - 3, y1, z1 - 4);
    const bracket = (y) => `<polyline class="ac-bracket" points="${pts([[x0, y, z0 - 6], [x1 - 1, y, z0], [x0, y, z0]])}"/>`;
    return `<g id="ac-unit" class="ac">
    <polygon class="ac-shadow" points="${pts([[x0, y0 + 2, z0 - 3], [x0, y1 + 3, z0 - 3], [x0, y1 + 3, z1 - 2], [x0, y0 + 2, z1 - 2]])}"/>
    ${bracket(y0 + 4)}${bracket(y1 - 4)}
    <polygon class="ac-top" points="${pts([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]])}"/>
    <polygon class="ac-front" points="${pts([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]])}"/>
    <polygon class="ac-side" points="${pts([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]])}"/>
    <polygon class="ac-grille" points="${ring(7)}"/>
    <polygon class="ac-fan" points="${ring(5)}"/>
    <polygon class="ac-fan2" points="${ring(2.6)}"/>
    <circle class="ac-led" id="ac-led" cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="1.4"/>
  </g>`; })()}

  <!-- grid pole -->
  <g class="pole" transform="translate(${poleBase[0].toFixed(1)},${poleBase[1].toFixed(1)})">
    <line x1="0" y1="0" x2="0" y2="${(poleTop[1] - poleBase[1]).toFixed(1)}"/><line x1="-8" y1="${(poleTop[1] - poleBase[1] + 4).toFixed(1)}" x2="8" y2="${(poleTop[1] - poleBase[1] + 4).toFixed(1)}"/>
  </g>

  <!-- wires and flow dots -->
  <g id="wires">${wires}</g>
  <g id="dots"></g>

  <!-- callouts -->
  <g class="callouts">
    <line class="lead" x1="${SOLAR_X}" y1="58" x2="${SOLAR_X}" y2="${solarPt[1].toFixed(0)}"/>
    <circle class="lead-dot" cx="${SOLAR_X}" cy="${solarPt[1].toFixed(0)}" r="2"/>
    <text x="${SOLAR_X + 6}" y="30" class="val" id="t-solar">—</text>
    <text x="${SOLAR_X + 6}" y="48" class="lbl">SOLAR</text>

    <line class="lead" x1="${homePt[0].toFixed(0)}" y1="58" x2="${homePt[0].toFixed(0)}" y2="${homePt[1].toFixed(0)}"/>
    <circle class="lead-dot" cx="${homePt[0].toFixed(0)}" cy="${homePt[1].toFixed(0)}" r="2"/>
    <text x="${(homePt[0] + 6).toFixed(0)}" y="30" class="val" id="t-home">—</text>
    <text x="${(homePt[0] + 6).toFixed(0)}" y="48" class="lbl">HOME</text>

    <line class="lead" x1="${(poleBase[0] + 8).toFixed(0)}" y1="${(poleBase[1] + 6).toFixed(0)}" x2="${(poleBase[0] + 8).toFixed(0)}" y2="340"/>
    <text x="${(poleBase[0] + 14).toFixed(0)}" y="340" class="val sm" id="t-grid">—</text>
    <text x="${(poleBase[0] + 14).toFixed(0)}" y="354" class="lbl">GRID</text>
    <text x="${(poleBase[0] + 14).toFixed(0)}" y="368" class="pill" id="p-grid">—</text>

    <line class="lead" x1="${(hws[0] + 10).toFixed(0)}" y1="${(hws[1] - 6).toFixed(0)}" x2="${(hws[0] + 30).toFixed(0)}" y2="${(hws[1] + 4).toFixed(0)}"/>
    <text x="${(hws[0] + 34).toFixed(0)}" y="${(hws[1] + 8).toFixed(0)}" class="val sm" id="t-hws">—</text>
    <text x="${(hws[0] + 34).toFixed(0)}" y="${(hws[1] + 22).toFixed(0)}" class="lbl">HOT WATER</text>

    <line class="lead" x1="${(pool[0] + 4).toFixed(0)}" y1="${(pool[1] + 4).toFixed(0)}" x2="${(pool[0] + 4).toFixed(0)}" y2="${(pool[1] + 22).toFixed(0)}"/>
    <text x="${(pool[0] + 10).toFixed(0)}" y="${(pool[1] + 22).toFixed(0)}" class="val sm" id="t-pool">—</text>
    <text x="${(pool[0] + 10).toFixed(0)}" y="${(pool[1] + 36).toFixed(0)}" class="lbl">POOL</text>

    <line class="lead" id="lead-ac" x1="${ac[0].toFixed(0)}" y1="${(ac[1] - 4).toFixed(0)}" x2="${ac[0].toFixed(0)}" y2="${(ac[1] - 50).toFixed(0)}"/>
    <circle class="lead-dot" id="dot-ac" cx="${ac[0].toFixed(0)}" cy="${(ac[1] - 4).toFixed(0)}" r="2"/>
    <text x="${(ac[0] + 6).toFixed(0)}" y="${(ac[1] - 84).toFixed(0)}" class="val sm" id="t-ac">—</text>
    <text x="${(ac[0] + 6).toFixed(0)}" y="${(ac[1] - 70).toFixed(0)}" class="lbl" id="l-ac">AIR CON</text>
    <text x="${(ac[0] + 6).toFixed(0)}" y="${(ac[1] - 56).toFixed(0)}" class="pill" id="p-ac"></text>
  </g>
</svg>`;

    const css = `
:host { display:block; }
ha-card { background:var(--ha-card-background, var(--card-background-color, #fff)); color:var(--primary-text-color, #212121); overflow:hidden; border-radius:var(--ha-card-border-radius,16px); padding:14px 14px 12px; }
.head { display:flex; justify-content:space-between; align-items:baseline; margin:0 4px 4px; }
.head .t { font-size:16px; font-weight:400; color:var(--primary-text-color, #212121); }
.head .s { font-size:12px; color:var(--secondary-text-color, #727272); }
.scene { width:100%; display:block; }
.lawn { fill:#e7efe0; } .lawn-edge { fill:#cfd9c6; } .lawn-edge2 { fill:#dbe4d2; }
.path { fill:#eceef0; }
.house-shadow { fill:#000; opacity:.08; }
.plinth-shadow { fill:#000; opacity:.05; }
.tree .trunk { stroke:#8b7560; stroke-width:3; fill:none; }
.bush-shadow { fill:#000; opacity:.07; } .bush-top { filter:brightness(1.08); }
.boards polyline { stroke:rgba(0,0,0,.045); stroke-width:.6; fill:none; }
.plinth { fill:#c9ced4; } .plinth.side { fill:#bcc2c9; }
.corner { stroke:#d0d5db; stroke-width:1.2; }
.win-frame { fill:none; stroke:#ffffff; stroke-width:1.6; stroke-linejoin:round; }
.mullion { stroke:#ffffff; stroke-width:1.1; fill:none; }
.sill { fill:#d8dce1; }
.vent { fill:#cdd2d8; }
.door-frame { fill:#ffffff; }
.door-glass { fill:#c9d2dc; }
.handle { fill:#e9ecef; }
.meter-line { stroke:#c2c8cf; stroke-width:.8; }
.fascia { fill:#e9ecef; } .barge { fill:#dfe3e7; }
.gutter { stroke:#cfd4da; stroke-width:1.4; fill:none; }
.courses polyline { stroke:rgba(0,0,0,.07); stroke-width:.6; fill:none; }
.ridge-cap { fill:#646c76; }
.pool-inner { fill:#1d6f8f; opacity:.55; }
.pool-edge { fill:#f6f7f8; stroke:#d3d8de; stroke-width:.8; }
.ripples polyline { fill:none; stroke:rgba(255,255,255,.6); stroke-width:1; stroke-dasharray:3 5; }
.ripples.on polyline { animation: ripple 2.4s linear infinite; }
@keyframes ripple { to { stroke-dashoffset:-16; } }
.win { fill:#c9d2dc; transition:fill .6s; }
.win.lit { fill:url(#g-window); }
.win-glow { fill:#ffb347; opacity:0; transition:opacity .6s; }
.door { fill:#7d8792; }
.meter { fill:#8b939d; }
.hw-cover { fill:#dde1e6; transition:fill .4s; }
.hw-glow { opacity:0; transition:opacity .6s; }
.hws.on .hw-cover { fill:#ffd2b8; }
.hws.on .hw-glow { opacity:1; }
.ridge { stroke:#646c76; stroke-width:1.2; fill:none; }
.panel { stroke:#0d1119; stroke-width:.6; cursor:pointer; }
.panel-sun { fill:#9cc4ff; opacity:0; pointer-events:none; transition:opacity 1s; }
.panel-cell { stroke:rgba(150,180,230,.18); stroke-width:.5; fill:none; pointer-events:none; }
.pole line { stroke:#8b939d; stroke-width:2; }
.wire { fill:none; stroke:#cfd4da; stroke-width:1.4; stroke-linejoin:round; stroke-linecap:round; }
.wire.on { stroke:#b4bcc5; }
.dot { r:2.4; }
.dot.solar { fill:#f0a400; } .dot.grid-in { fill:#e5533d; } .dot.grid-out { fill:#2e9d5b; }
.dot.home { fill:#f0a400; } .dot.hws { fill:#f26b2a; } .dot.pool { fill:#1f9fd0; }
.dot.ac, .dot.ac-cool { fill:#3d7fd9; } .dot.ac-heat { fill:#e5533d; } .dot.ac-dry { fill:#16a394; } .dot.ac-fan { fill:#8b939d; }
.ac-shadow { fill:#000; opacity:.07; } .ac-bracket { fill:none; stroke:#8b939d; stroke-width:1; }
.ac-top { fill:#fbfbfc; } .ac-front { fill:#eceef1; } .ac-side { fill:#dfe3e7; }
.ac-grille { fill:#c9ced4; stroke:#aeb5bd; stroke-width:.6; }
.ac-fan { fill:none; stroke:#7d8792; stroke-width:1.6; stroke-dasharray:2.2 2.2; }
.ac-fan2 { fill:#8b939d; }
.ac.on .ac-fan { animation: ac-spin .6s linear infinite; }
@keyframes ac-spin { to { stroke-dashoffset:-8.8; } }
.ac-led { fill:#c3c9d0; transition:fill .4s; }
.ac.cool .ac-led { fill:#3d7fd9; } .ac.heat .ac-led { fill:#e5533d; } .ac.dry .ac-led { fill:#16a394; } .ac.fan .ac-led { fill:#8b939d; }
.lead { stroke:#b4bcc5; stroke-width:.8; }
.lead-dot { fill:#8b939d; }
.val { font: 500 20px/1 var(--paper-font-common-base_-_font-family, system-ui, sans-serif); fill:var(--primary-text-color, #212121); }
.val.sm { font-size:15px; }
.lbl { font: 600 10px/1 system-ui, sans-serif; letter-spacing:1.4px; fill:var(--secondary-text-color, #727272); }
.pill { font: 600 11px/1 system-ui, sans-serif; fill:var(--secondary-text-color, #727272); }
.pill.ac-cool { fill:#3d7fd9; } .pill.ac-heat { fill:#e5533d; } .pill.ac-dry { fill:#16a394; } .pill.ac-fan { fill:#8b939d; }
.pill.import { fill:#e5533d; } .pill.export { fill:#2e9d5b; }
.callouts text { cursor:pointer; }
.tiles { display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:8px; }
.tile { background:var(--secondary-background-color, #f0f0f0); border-radius:14px; padding:12px 14px; cursor:pointer; }
.tile .k { font-size:12px; color:var(--secondary-text-color, #727272); }
.tile .v { font-size:26px; font-weight:400; color:var(--primary-text-color, #212121); margin:4px 0 2px; }
.tile .v small { font-size:13px; font-weight:400; color:var(--secondary-text-color, #727272); margin-left:3px; }
.tile .sub { font-size:12px; color:var(--secondary-text-color, #727272); }
.bar { display:flex; gap:3px; margin-top:8px; }
.bar i { flex:1; height:8px; border-radius:3px; background:rgba(0,0,0,.09); }
.bar i.on { background:#f0a400; }
ha-card { display:block; container-type:inline-size; }
@container (max-width: 380px) {
  .val { font-size:23px; } .val.sm { font-size:17px; } .lbl { font-size:11.5px; letter-spacing:1px; } .pill { font-size:13px; }
  .head .s { display:none; }
  .tiles { gap:8px; } .tile { padding:10px 12px; } .tile .v { font-size:22px; } .tile .sub { font-size:11px; }
}
`;

    this.innerHTML = "";
    const root = this.attachShadow ? (this.shadowRoot || this.attachShadow({ mode: "open" })) : this;
    root.innerHTML = `<style>${css}</style>
<ha-card>
  <div class="head"><span class="t">${this._config.title}</span><span class="s" id="s-mode"></span></div>
  ${svg}
  <div class="tiles">
    <div class="tile" id="tile-self">
      <div class="k">Self-powered today</div>
      <div class="v" id="v-self">—</div>
      <div class="sub" id="s-self">&nbsp;</div>
      <div class="bar" id="bar-self">${"<i></i>".repeat(10)}</div>
    </div>
    <div class="tile" id="tile-solar">
      <div class="k">Solar today</div>
      <div class="v" id="v-prod">—</div>
      <div class="sub" id="s-prod">&nbsp;</div>
      <div class="bar" id="bar-exp">${"<i></i>".repeat(10)}</div>
    </div>
  </div>
</ha-card>`;
    this._root = root;
    const $ = (s) => root.querySelector(s);
    this.$ = $;

    // taps
    const c = this._config;
    root.querySelectorAll(".panel").forEach(el =>
      el.addEventListener("click", () => this._moreInfo(c.panels[+el.dataset.i])));
    const tap = (sel, ent) => { const el = $(sel); if (el) el.addEventListener("click", () => this._moreInfo(ent)); };
    tap("#t-solar", c.solar); tap("#t-home", c.home); tap("#t-grid", c.grid);
    tap("#t-hws", c.hot_water); tap("#t-pool", c.pool);
    tap("#t-ac", c.aircon_climate || c.aircon); tap("#l-ac", c.aircon_climate || c.aircon); tap("#ac-unit", c.aircon_climate || c.aircon);
    tap("#tile-solar", c.solar); tap("#tile-self", c.home);

    if (!c.aircon) ["#ac-unit", "#t-ac", "#l-ac", "#p-ac", "#w-ac", "#lead-ac", "#dot-ac"].forEach(s => { const el = $(s); if (el) el.style.display = "none"; });
    this._dotState = {};
    this._built = true;
  }

  // animated dots along a wire; speed scales with power
  _flow(id, watts, cls, reverse = false) {
    const g = this.$(id === "ac" ? "#dots-ac" : "#dots");
    const wire = this.$(`#w-${id}`);
    const on = watts !== null && watts > 15;
    wire.classList.toggle("on", on);
    const key = on ? `${cls}|${reverse}|${this._band(watts)}` : "off";
    if (this._dotState[id] === key) return;
    this._dotState[id] = key;
    g.querySelectorAll(`[data-w="${id}"]`).forEach(n => n.remove());
    if (!on) return;
    const dur = Math.max(1.2, 6 - Math.log10(Math.max(watts, 20)) * 1.4).toFixed(2);
    const n = 3;
    for (let k = 0; k < n; k++) {
      const c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      c.setAttribute("class", `dot ${cls}`);
      c.setAttribute("r", "2.4");
      c.dataset.w = id;
      const m = document.createElementNS("http://www.w3.org/2000/svg", "animateMotion");
      m.setAttribute("dur", `${dur}s`);
      m.setAttribute("repeatCount", "indefinite");
      m.setAttribute("begin", `${(-k * dur / n).toFixed(2)}s`);
      if (reverse) { m.setAttribute("keyPoints", "1;0"); m.setAttribute("keyTimes", "0;1"); m.setAttribute("calcMode", "linear"); }
      const mp = document.createElementNS("http://www.w3.org/2000/svg", "mpath");
      mp.setAttributeNS("http://www.w3.org/1999/xlink", "href", `#w-${id}`);
      mp.setAttribute("href", `#w-${id}`);
      m.appendChild(mp);
      c.appendChild(m);
      g.appendChild(c);
    }
  }
  _band(w) { return w < 300 ? 0 : w < 1500 ? 1 : w < 4000 ? 2 : 3; }

  _update() {
    if (!this._built) return;
    const c = this._config, $ = this.$;
    const solar = Math.max(0, this._watts(c.solar) ?? 0);
    const grid = this._watts(c.grid);               // + import, − export
    const home = c.home ? this._watts(c.home) : (grid !== null ? solar + grid : null);
    const hws = this._watts(c.hot_water);
    const pool = this._watts(c.pool);
    const ac = this._watts(c.aircon);
    const cl = c.aircon_climate && this._hass.states[c.aircon_climate];
    const acMode = cl ? cl.state : null;                       // cool / heat / dry / fan_only / auto / off
    const acKind = acMode === "fan_only" ? "fan" : ["cool", "heat", "dry"].includes(acMode) ? acMode
      : acMode === "heat_cool" || acMode === "auto" ? ((cl.attributes.hvac_action || "").startsWith("heat") ? "heat" : "cool") : "";

    $("#t-solar").textContent = this._fmt(solar);
    $("#t-home").textContent = this._fmt(home);
    $("#t-grid").textContent = this._fmt(grid);
    const pg = $("#p-grid");
    if (grid === null) { pg.textContent = "Unavailable"; pg.setAttribute("class", "pill"); }
    else if (grid > 15) { pg.textContent = "Importing"; pg.setAttribute("class", "pill import"); }
    else if (grid < -15) { pg.textContent = "Exporting"; pg.setAttribute("class", "pill export"); }
    else { pg.textContent = "Balanced"; pg.setAttribute("class", "pill"); }

    const hwsTxt = hws === null ? "Offline" : hws > 50 ? this._fmt(hws) : "Idle";
    $("#t-hws").textContent = hwsTxt;
    $("#hws-band").classList.toggle("on", hws !== null && hws > 50);
    $("#t-pool").textContent = pool === null ? "—" : pool > 30 ? this._fmt(pool) : "Off";
    $("#pool-ripples").classList.toggle("on", pool !== null && pool > 30);
    if (c.aircon) {
      const running = ac !== null && ac > 100;
      const modeName = { cool: "COOL", heat: "HEAT", dry: "DRY", fan: "FAN" }[acKind];
      $("#t-ac").textContent = ac === null ? "Offline" : running ? this._fmt(ac) : acMode === "off" ? "Off" : "Idle";
      const pa = $("#p-ac");
      pa.textContent = modeName && acMode !== "off" ? modeName[0] + modeName.slice(1).toLowerCase() : "";
      pa.setAttribute("class", `pill ac-${acKind || "fan"}`);
      $("#ac-unit").setAttribute("class", `ac ${running ? "on" : ""} ${acMode && acMode !== "off" ? acKind : ""}`.trim());
    }

    // windows light with household load
    const lit = home !== null && home > 150;
    this._root.querySelectorAll(".win").forEach(w => w.classList.toggle("lit", lit));
    this.$(".win-glow").style.opacity = lit ? Math.min(0.55, 0.15 + home / 8000).toFixed(2) : 0;

    // panels glow by their own output (or share of total)
    const ratings = c.panel_max || 400;
    this._root.querySelectorAll(".panel-sun").forEach(el => {
      const w = this._watts(c.panels[+el.dataset.i]);
      el.style.opacity = w === null ? 0 : Math.min(0.28, (w / ratings) * 0.35).toFixed(2);
    });

    // status line
    let mode = "";
    if (solar < 20) mode = "Night · on grid";
    else if (grid !== null && grid < -15) mode = "Solar surplus · exporting";
    else if (grid !== null && grid > 15) mode = "Solar + grid";
    else mode = "Running on solar";
    $("#s-mode").textContent = mode;

    // flows
    this._flow("solar", solar, "solar");
    this._flow("grid", grid === null ? null : Math.abs(grid), grid > 0 ? "grid-in" : "grid-out", grid > 0);
    this._flow("home", home, "home");
    this._flow("hws", hws, "hws");
    this._flow("pool", pool, "pool");
    if (c.aircon) this._flow("ac", ac !== null && ac > 100 ? ac : 0, acKind ? `ac-${acKind}` : "ac");
  }

  _updateToday() {
    if (!this._built || !this._today) return;
    const { prod, imp, exp } = this._today, $ = this.$;
    if (prod !== null) {
      $("#v-prod").innerHTML = `${prod.toFixed(1)}<small>kWh</small>`;
      const expPct = prod > 0 && exp !== null ? Math.min(1, exp / prod) : 0;
      $("#s-prod").textContent = exp !== null ? `${exp.toFixed(1)} kWh exported (${Math.round(expPct * 100)}%)` : "";
      $("#bar-exp").querySelectorAll("i").forEach((el, i) => el.classList.toggle("on", i < Math.round(expPct * 10)));
    }
    if (prod !== null && imp !== null && exp !== null) {
      const used = prod - exp + imp;
      const self = used > 0 ? Math.max(0, Math.min(1, 1 - imp / used)) : 0;
      $("#v-self").innerHTML = `${Math.round(self * 100)}<small>%</small>`;
      $("#s-self").textContent = `${imp.toFixed(1)} of ${used.toFixed(1)} kWh from grid`;
      $("#bar-self").querySelectorAll("i").forEach((el, i) => el.classList.toggle("on", i < Math.round(self * 10)));
    }
  }

  static getConfigElement() { return document.createElement("house-energy-card-editor"); }

  // Best-guess starting config from what the instance actually has.
  static getStubConfig(hass) {
    const ids = Object.keys((hass && hass.states) || {}).filter(id => id.startsWith("sensor."));
    const dc = (id) => hass.states[id].attributes.device_class;
    const power = ids.filter(id => dc(id) === "power");
    const energy = ids.filter(id => dc(id) === "energy");
    const pick = (list, ...parts) => list.find(id => parts.every(p => id.includes(p)));
    const cfg = {
      title: "Energy",
      solar: pick(power, "production") || pick(power, "solar") || "",
      grid: pick(power, "net", "consumption") || pick(power, "grid") || "",
      home: power.find(id => id.includes("consumption") && !id.includes("net") && !id.includes("balanced")) || "",
      panels: ids.filter(id => id.startsWith("sensor.inverter_") && dc(id) === "power").slice(0, 11),
      production_total: pick(energy, "lifetime", "production") || "",
      import_total: pick(energy, "lifetime", "net", "consumption") || "",
      export_total: pick(energy, "lifetime", "net", "production") || "",
    };
    const hw = power.find(id => id.includes("hot_water"));
    if (hw) cfg.hot_water = hw;
    const pool = power.find(id => id.includes("pool"));
    if (pool) cfg.pool = pool;
    const ac = power.find(id => /air_?con|aircon|hvac/.test(id));
    if (ac) cfg.aircon = ac;
    const clim = Object.keys(hass.states).find(id => id.startsWith("climate."));
    if (ac && clim) cfg.aircon_climate = clim;
    Object.keys(cfg).forEach(k => { if (cfg[k] === "" || (Array.isArray(cfg[k]) && !cfg[k].length)) delete cfg[k]; });
    return cfg;
  }
}

// ---------- visual editor ----------
const HEC_LABELS = {
  title: "Title",
  solar: "Solar production power",
  grid: "Grid net power (+ import, − export)",
  home: "Home consumption power (optional)",
  hot_water: "Hot water power (optional)",
  pool: "Pool power (optional)",
  aircon: "Air con power (optional)",
  aircon_climate: "Air con climate entity, for the mode (optional)",
  panels: "Panel power sensors (top row of 6 first, then 5)",
  panel_max: "Panel rating (W)",
  today: "Today tiles",
  production_total: "Solar energy total",
  import_total: "Grid import energy total",
  export_total: "Grid export energy total",
};
const HEC_SCHEMA = [
  { name: "title", selector: { text: {} } },
  { name: "solar", required: true, selector: { entity: { domain: "sensor", device_class: "power" } } },
  { name: "grid", required: true, selector: { entity: { domain: "sensor", device_class: "power" } } },
  { name: "home", selector: { entity: { domain: "sensor", device_class: "power" } } },
  { name: "hot_water", selector: { entity: { domain: "sensor", device_class: "power" } } },
  { name: "pool", selector: { entity: { domain: "sensor", device_class: "power" } } },
  { name: "aircon", selector: { entity: { domain: "sensor", device_class: "power" } } },
  { name: "aircon_climate", selector: { entity: { domain: "climate" } } },
  { name: "panels", selector: { entity: { domain: "sensor", device_class: "power", multiple: true } } },
  { name: "panel_max", selector: { number: { min: 100, max: 1000, step: 10, mode: "box", unit_of_measurement: "W" } } },
  { name: "today", type: "expandable", flatten: true, title: "Today tiles", schema: [
    { name: "production_total", selector: { entity: { domain: "sensor", device_class: "energy" } } },
    { name: "import_total", selector: { entity: { domain: "sensor", device_class: "energy" } } },
    { name: "export_total", selector: { entity: { domain: "sensor", device_class: "energy" } } },
  ] },
];

class HouseEnergyCardEditor extends HTMLElement {
  setConfig(config) {
    const norm = JSON.stringify({ ...config, type: undefined });
    if (norm === this._norm) return;          // HA echoes our own change back: don't rebuild (keeps focus)
    this._norm = norm;
    this._config = { ...config };
    this._render();
  }
  set hass(hass) {
    this._hass = hass;
    if (this._form) this._form.hass = hass;
  }
  _render() {
    if (!this._form) {
      this._form = document.createElement("ha-form");
      this._form.computeLabel = (s) => HEC_LABELS[s.name] || s.name;
      this._form.addEventListener("value-changed", (e) => {
        const v = { ...e.detail.value, ...(e.detail.value.today || {}) };
        delete v.today;
        const out = { ...this._config, ...v };
        Object.keys(out).forEach(k => {
          if (out[k] === "" || out[k] === undefined || out[k] === null || (Array.isArray(out[k]) && !out[k].length)) delete out[k];
        });
        out.type = this._config.type || "custom:house-energy-card";
        this._config = out;
        this._norm = JSON.stringify({ ...out, type: undefined });
        this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: out }, bubbles: true, composed: true }));
      });
      this.appendChild(this._form);
    }
    this._form.hass = this._hass;
    this._form.schema = HEC_SCHEMA;
    this._form.data = this._config;
  }
}
if (!customElements.get("house-energy-card-editor")) {
  customElements.define("house-energy-card-editor", HouseEnergyCardEditor);
}

if (!customElements.get("house-energy-card")) {
  customElements.define("house-energy-card", HouseEnergyCard);
}
// =====================================================================
// House Power Graph Card — one calendar day of energy, 15-minute bars.
// Above zero: where it came from (solar, grid import).
// Below zero: where it went (home use, export).
// =====================================================================
const HPG_COL = { solar: "#f0a400", imp: "#8d96a0", home: "#3d7fd9", exp: "#9fb0a3" };

class HousePowerGraphCard extends HTMLElement {
  setConfig(config) {
    if (!config.solar || !config.grid) throw new Error("solar and grid entities are required");
    this._config = { ...config };
    this._dayOffset = this._dayOffset || 0;
    this._show = this._show || { solar: true, home: true, grid: true };
    this._bars = null;
    this._built = false;
    if (this._hass) this.hass = this._hass;
  }
  getCardSize() { return 7; }
  getGridOptions() { return { columns: 12, rows: "auto", min_columns: 6 }; }

  set hass(hass) {
    this._hass = hass;
    if (!this._built) this._build();
    // today refreshes every 5 minutes; past days once
    if (!this._bars || (this._dayOffset === 0 && Date.now() - this._fetchedAt > 5 * 60 * 1000)) this._fetch();
  }

  _dayStart(offset) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + offset);
    return d;
  }
  _fmtKwh(v) { return v === null || v === undefined ? "—" : `${v.toFixed(1)}`; }

  async _fetch() {
    this._fetchedAt = Date.now();
    const c = this._config;
    const start = this._dayStart(this._dayOffset);
    const end = this._dayStart(this._dayOffset + 1);
    const token = (this._token = Symbol());
    let r = {};
    try {
      r = await this._hass.callWS({
        type: "recorder/statistics_during_period",
        start_time: start.toISOString(), end_time: end.toISOString(),
        statistic_ids: [c.solar, c.grid], period: "5minute", types: ["mean"], units: { power: "kW" },
      });
    } catch (e) { r = {}; }
    // Daily totals: statistic_during_period includes the part-hour since the last
    // hourly statistic, so today's figures run right up to now (period "day" stops
    // at the last full hour).
    const total = async (id) => {
      if (!id) return null;
      try {
        const v = await this._hass.callWS({
          type: "recorder/statistic_during_period", statistic_id: id,
          fixed_period: { start_time: start.toISOString(), end_time: end.toISOString() },
          types: ["change"], units: { energy: "kWh" },
        });
        return typeof v.change === "number" ? v.change : null;
      } catch (e) { return null; }
    };
    const [tProd, tImp, tExp] = await Promise.all([total(c.production_total), total(c.import_total), total(c.export_total)]);
    if (token !== this._token) return;   // a newer request (day changed) superseded this one

    // 96 quarter-hour buckets of kWh
    const bars = Array.from({ length: 96 }, (_, i) => ({ t: start.getTime() + i * 900000, n: 0, solar: 0, imp: 0, home: 0, exp: 0 }));
    const solar = new Map((r[c.solar] || []).map(p => [+new Date(p.start), p.mean]));
    (r[c.grid] || []).forEach(p => {
      const t = +new Date(p.start);
      const i = Math.floor((t - start.getTime()) / 900000);
      if (i < 0 || i > 95 || typeof p.mean !== "number") return;
      const s = Math.max(0, solar.get(t) ?? 0), g = p.mean;
      const k = 5 / 60;                              // kW over 5 minutes → kWh
      const b = bars[i];
      b.n++;
      b.solar += s * k;
      b.imp += Math.max(0, g) * k;
      b.exp += Math.max(0, -g) * k;
      b.home += Math.max(0, s + g) * k;
    });
    this._bars = bars;

    const sum = (f) => bars.reduce((a, b) => a + f(b), 0);
    const prod = tProd ?? sum(b => b.solar);
    const imp = tImp ?? sum(b => b.imp);
    const exp = tExp ?? sum(b => b.exp);
    // hide the quarter-hour still in progress (it would draw as a short stub)
    if (this._dayOffset === 0) {
      const cur = Math.floor((Date.now() - start.getTime()) / 900000);
      if (bars[cur]) bars[cur].n = 0;
    }
    this._totals = { prod, imp, exp, used: Math.max(0, prod - exp + imp) };
    this._render();
  }

  _build() {
    const css = `
:host { display:block; }
ha-card { padding:14px 16px 12px; }
.head { display:flex; align-items:center; justify-content:space-between; }
.t { font-size:16px; color:var(--primary-text-color, #212121); }
.nav { display:flex; align-items:center; gap:2px; font-size:13px; color:var(--secondary-text-color, #727272); }
.nav button { all:unset; cursor:pointer; width:26px; height:26px; display:grid; place-items:center; border-radius:50%; font-size:18px; line-height:1; color:var(--primary-text-color, #212121); }
.nav button:hover { background:rgba(127,127,127,.12); }
.nav button[disabled] { opacity:.25; pointer-events:none; }
.nav .d { min-width:92px; text-align:center; }
.sum { display:grid; grid-template-columns:1fr auto 1fr; align-items:center; gap:10px; margin:14px 0 8px; }
.col { display:flex; flex-direction:column; gap:12px; }
.col.r { align-items:flex-end; text-align:right; }
.fig .v { font-size:22px; color:var(--primary-text-color, #212121); line-height:1.1; }
.fig .v small { font-size:12px; color:var(--secondary-text-color, #727272); margin-left:2px; }
.fig .k { font-size:12px; color:var(--secondary-text-color, #727272); display:flex; align-items:center; gap:5px; }
.col.r .fig .k { justify-content:flex-end; }
.fig .k i { width:8px; height:8px; border-radius:2px; display:inline-block; }
.net { background:rgba(127,127,127,.1); border-radius:10px; padding:6px 10px; }
.ring { position:relative; width:124px; height:124px; }
.ring svg { width:100%; height:100%; transform:rotate(-90deg); }
.ring .c { position:absolute; inset:16px; display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; }
.ring .c .v { font-size:20px; color:${HPG_COL.home}; line-height:1.1; white-space:nowrap; }
.ring .c .v small { font-size:11px; margin-left:2px; }
.ring .c .k { font-size:11px; color:var(--secondary-text-color, #727272); }
.ring .c .p { font-size:11px; color:var(--secondary-text-color, #727272); margin-top:2px; }
svg.chart { width:100%; display:block; touch-action:pan-y; }
.gl { stroke:var(--divider-color, rgba(0,0,0,.08)); stroke-width:1; }
.zero { stroke:var(--secondary-text-color, #727272); stroke-opacity:.5; stroke-width:1; }
.ax { font:10px system-ui, sans-serif; fill:var(--secondary-text-color, #727272); }
.nowl { stroke:var(--secondary-text-color, #727272); stroke-dasharray:2 3; stroke-width:1; }
.cursor { fill:rgba(127,127,127,.12); }
.tip { font:11px system-ui, sans-serif; fill:var(--primary-text-color, #212121); }
.tip-bg { fill:var(--ha-card-background, var(--card-background-color, #fff)); stroke:var(--divider-color, rgba(0,0,0,.12)); }
.chips { display:flex; justify-content:center; gap:8px; margin-top:8px; flex-wrap:wrap; }
.chip { all:unset; cursor:pointer; display:inline-flex; align-items:center; gap:6px; font-size:12px; padding:5px 10px; border-radius:999px;
  border:1px solid var(--divider-color, rgba(0,0,0,.12)); color:var(--primary-text-color, #212121); }
.chip i { width:9px; height:9px; border-radius:50%; display:inline-block; }
.chip.off { opacity:.4; }
.chip.off i { background:transparent !important; box-shadow:inset 0 0 0 1.5px var(--secondary-text-color, #727272); }
ha-card { display:block; container-type:inline-size; }
.net .k { white-space:nowrap; }
@container (max-width: 380px) {
  .sum { gap:6px; }
  .ring { width:104px; height:104px; }
  .ring .c { inset:13px; }
  .ring .c .v { font-size:16px; } .ring .c .k, .ring .c .p { font-size:10px; }
  .fig .v { font-size:19px; } .fig .k { font-size:11px; }
  .net { padding:5px 8px; }
  .ax { font-size:12.5px; } .tip { font-size:13px; }
  .chip { padding:4px 9px; font-size:11.5px; }
}
`;
    const root = this.shadowRoot || this.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${css}</style>
<ha-card>
  <div class="head">
    <span class="t" id="title"></span>
    <span class="nav"><button id="prev" title="Previous day">‹</button><span class="d" id="day"></span><button id="next" title="Next day">›</button></span>
  </div>
  <div class="sum">
    <div class="col">
      <div class="fig"><div class="v" id="f-imp">—<small>kWh</small></div><div class="k"><i style="background:${HPG_COL.imp}"></i>Imported</div></div>
      <div class="fig"><div class="v" id="f-prod">—<small>kWh</small></div><div class="k"><i style="background:${HPG_COL.solar}"></i>Produced</div></div>
    </div>
    <div class="ring">
      <svg viewBox="0 0 42 42"><circle cx="21" cy="21" r="18.5" fill="none" stroke="${HPG_COL.imp}" stroke-width="3"/>
        <circle id="ring-solar" cx="21" cy="21" r="18.5" fill="none" stroke="${HPG_COL.solar}" stroke-width="3" stroke-dasharray="0 116.2" stroke-linecap="butt"/></svg>
      <div class="c"><div class="v" id="f-used">—<small>kWh</small></div><div class="k">Consumed</div><div class="p" id="f-share"></div></div>
    </div>
    <div class="col r">
      <div class="fig"><div class="v" id="f-exp">—<small>kWh</small></div><div class="k"><i style="background:${HPG_COL.exp}"></i>Exported</div></div>
      <div class="fig net"><div class="v" id="f-net">—<small>kWh</small></div><div class="k" id="f-netk">Net</div></div>
    </div>
  </div>
  <svg class="chart" id="chart" viewBox="0 0 400 206"></svg>
  <div class="chips">
    <button class="chip" data-s="solar"><i style="background:${HPG_COL.solar}"></i>Produced</button>
    <button class="chip" data-s="home"><i style="background:${HPG_COL.home}"></i>Consumed</button>
    <button class="chip" data-s="grid"><i style="background:${HPG_COL.imp}"></i>Grid</button>
  </div>
</ha-card>`;
    this._root = root;
    const $ = (id) => root.getElementById(id);
    $("prev").addEventListener("click", () => this._go(-1));
    $("next").addEventListener("click", () => this._go(1));
    root.querySelectorAll(".chip").forEach(ch => ch.addEventListener("click", () => {
      const s = ch.dataset.s; this._show[s] = !this._show[s]; this._render();
    }));
    const svg = $("chart");
    svg.addEventListener("pointermove", (e) => {
      const r = svg.getBoundingClientRect();
      this._hoverX = ((e.clientX - r.left) / r.width) * 400; this._render();
    });
    svg.addEventListener("pointerleave", () => { this._hoverX = null; this._render(); });
    this._built = true;
  }

  _go(step) {
    const n = this._dayOffset + step;
    if (n > 0) return;
    this._dayOffset = n;
    this._bars = null;
    this._render();
    this._fetch();
  }

  _render() {
    if (!this._built) return;
    const $ = (id) => this._root.getElementById(id);
    const day = this._dayStart(this._dayOffset);
    $("day").textContent = this._dayOffset === 0 ? "Today" : this._dayOffset === -1 ? "Yesterday"
      : day.toLocaleDateString(this._hass?.locale?.language || "en-AU", { weekday: "short", day: "numeric", month: "short" });
    $("next").disabled = this._dayOffset >= 0;
    $("title").textContent = this._config.title || (this._dayOffset === 0 ? "Energy today" : "Energy");
    this._root.querySelectorAll(".chip").forEach(ch => ch.classList.toggle("off", !this._show[ch.dataset.s]));

    const T = this._totals;
    const kwh = (v) => `${this._fmtKwh(v)}<small>kWh</small>`;
    if (T && this._bars) {
      $("f-imp").innerHTML = kwh(T.imp); $("f-prod").innerHTML = kwh(T.prod);
      $("f-used").style.fontSize = T.used >= 100 ? "0.8em" : "";
      $("f-exp").innerHTML = kwh(T.exp); $("f-used").innerHTML = kwh(T.used);
      const net = T.exp - T.imp;
      $("f-net").innerHTML = kwh(Math.abs(net));
      $("f-netk").textContent = net >= 0 ? "Net exported" : "Net imported";
      const share = T.used > 0 ? Math.max(0, Math.min(1, (T.prod - T.exp) / T.used)) : 0;
      $("ring-solar").setAttribute("stroke-dasharray", `${(share * 116.2).toFixed(1)} 116.2`);
      $("f-share").textContent = `${Math.round(share * 100)}% solar`;
    } else {
      ["f-imp", "f-prod", "f-exp", "f-used", "f-net"].forEach(id => $(id).innerHTML = kwh(null));
      $("f-share").textContent = "";
    }
    this._drawChart();
  }

  _drawChart() {
    const svg = this._root.getElementById("chart");
    const W = 400, H = 206, L = 34, R = 4, T = 18, B = 20;
    const bars = this._bars;
    if (!bars) { svg.innerHTML = `<text class="ax" x="${W / 2}" y="${H / 2}" text-anchor="middle">Loading…</text>`; return; }
    const sh = this._show;
    const up = (b) => (sh.solar ? b.solar : 0) + (sh.grid ? b.imp : 0);
    const dn = (b) => (sh.home ? b.home : 0) + (sh.grid ? b.exp : 0);
    const peak = Math.max(0.1, ...bars.map(b => Math.max(up(b), dn(b))));
    const steps = [0.1, 0.25, 0.5, 1, 2];
    const step = steps.find(s => peak / s <= 3) || 2;
    const m = Math.ceil(peak / step) * step;
    const Y = (v) => T + ((m - v) / (2 * m)) * (H - T - B);
    const bw = (W - L - R) / 96;
    const X = (i) => L + i * bw;

    let o = "";
    for (let v = -m; v <= m + 1e-9; v += step) {
      o += `<line class="gl" x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/>`;
      o += `<text class="ax" x="${L - 5}" y="${(Y(v) + 3).toFixed(1)}" text-anchor="end">${Math.abs(v) < 1e-9 ? "0" : Math.abs(v).toFixed(step < 0.5 ? 2 : step < 1 ? 1 : 0)}</text>`;
    }
    o += `<text class="ax" x="${L - 5}" y="8" text-anchor="end">kWh</text>`;

    const rect = (i, y0, y1, col) => {
      if (Math.abs(y1 - y0) < 0.05) return "";
      const top = Math.min(y0, y1);
      return `<rect x="${(X(i) + bw * 0.15).toFixed(2)}" y="${top.toFixed(1)}" width="${(bw * 0.7).toFixed(2)}" height="${Math.abs(y1 - y0).toFixed(1)}" fill="${col}"/>`;
    };
    bars.forEach((b, i) => {
      if (!b.n) return;
      let a = 0;                                       // stack above zero: solar, then import
      if (sh.solar) { o += rect(i, Y(a), Y(a + b.solar), HPG_COL.solar); a += b.solar; }
      if (sh.grid) { o += rect(i, Y(a), Y(a + b.imp), HPG_COL.imp); }
      let z = 0;                                       // stack below zero: home use, then export
      if (sh.home) { o += rect(i, Y(-z), Y(-(z + b.home)), HPG_COL.home); z += b.home; }
      if (sh.grid) { o += rect(i, Y(-z), Y(-(z + b.exp)), HPG_COL.exp); }
    });
    o += `<line class="zero" x1="${L}" x2="${W - R}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}"/>`;

    // hour labels from Date objects (12am, 3, 6, 9, 12pm …)
    const d0 = this._dayStart(this._dayOffset);
    for (let h = 0; h < 24; h += 3) {
      const d = new Date(d0); d.setHours(h);
      const i = Math.round((d.getTime() - d0.getTime()) / 900000);
      const lbl = h === 0 ? "12am" : h === 12 ? "12pm" : String(h % 12);
      o += `<text class="ax" x="${X(i).toFixed(1)}" y="${H - 5}" text-anchor="${h === 0 ? "start" : "middle"}">${lbl}</text>`;
    }
    if (this._dayOffset === 0) {
      const x = L + ((Date.now() - d0.getTime()) / 86400000) * (W - L - R);
      o += `<line class="nowl" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${T}" y2="${H - B}"/>`;
    }

    if (this._hoverX !== null && this._hoverX !== undefined) {
      const i = Math.max(0, Math.min(95, Math.floor((this._hoverX - L) / bw)));
      const b = bars[i];
      if (b && b.n) {
        const tm = new Date(b.t), hh = tm.getHours(), mm = String(tm.getMinutes()).padStart(2, "0");
        const rows = [`${hh % 12 || 12}:${mm}${hh < 12 ? "am" : "pm"}`,
          `Produced ${b.solar.toFixed(2)} kWh`, `Consumed ${b.home.toFixed(2)} kWh`,
          b.imp >= b.exp ? `Imported ${b.imp.toFixed(2)} kWh` : `Exported ${b.exp.toFixed(2)} kWh`];
        const tw = 124, th = rows.length * 14 + 8;
        const tx = X(i) + tw + 10 > W ? X(i) - tw - 4 : X(i) + bw + 4;
        o = `<rect class="cursor" x="${X(i).toFixed(1)}" y="${T}" width="${bw.toFixed(2)}" height="${H - T - B}"/>` + o +
          `<rect class="tip-bg" x="${tx.toFixed(1)}" y="${T}" width="${tw}" height="${th}" rx="6"/>` +
          rows.map((r, k) => `<text class="tip" x="${(tx + 8).toFixed(1)}" y="${T + 17 + k * 14}" ${k === 0 ? 'style="font-weight:600"' : ""}>${r}</text>`).join("");
      }
    }
    svg.innerHTML = o;
  }

  static getConfigElement() { return document.createElement("house-power-graph-card-editor"); }
  static getStubConfig(hass) {
    const s = HouseEnergyCard.getStubConfig(hass);
    const out = {};
    ["solar", "grid", "production_total", "import_total", "export_total"].forEach(k => { if (s[k]) out[k] = s[k]; });
    return out;
  }
}

const HPG_SCHEMA = [
  { name: "title", selector: { text: {} } },
  { name: "solar", required: true, selector: { entity: { domain: "sensor", device_class: "power" } } },
  { name: "grid", required: true, selector: { entity: { domain: "sensor", device_class: "power" } } },
  { name: "today", type: "expandable", flatten: true, title: "Daily totals (optional, more exact)", schema: [
    { name: "production_total", selector: { entity: { domain: "sensor", device_class: "energy" } } },
    { name: "import_total", selector: { entity: { domain: "sensor", device_class: "energy" } } },
    { name: "export_total", selector: { entity: { domain: "sensor", device_class: "energy" } } },
  ] },
];
const HPG_LABELS = {
  title: "Title", solar: "Solar production power", grid: "Grid net power (+ import, − export)",
  production_total: "Solar energy total", import_total: "Grid import energy total", export_total: "Grid export energy total",
};
class HousePowerGraphCardEditor extends HouseEnergyCardEditor {
  _render() {
    if (!this._form) {
      super._render();
      this._form.computeLabel = (s) => HPG_LABELS[s.name] || s.name;
    }
    this._form.hass = this._hass;
    this._form.schema = HPG_SCHEMA;
    this._form.data = this._config;
  }
}
if (!customElements.get("house-power-graph-card")) {
  customElements.define("house-power-graph-card", HousePowerGraphCard);
}
if (!customElements.get("house-power-graph-card-editor")) {
  customElements.define("house-power-graph-card-editor", HousePowerGraphCardEditor);
}

// =====================================================================
// House Solar Card — every panel (microinverter) drawn on the roof.
// Fill = live output against the panel's rating. Outline + note = panels
// that have made noticeably less energy than the rest today.
// =====================================================================
class HouseSolarCard extends HTMLElement {
  static getConfigElement() { return document.createElement("house-solar-card-editor"); }
  static getStubConfig(hass) {
    const panels = Object.keys((hass && hass.states) || {}).filter(id => /^sensor\.inverter_\d+$/.test(id));
    return { type: "custom:house-solar-card", title: "Solar panels", panels, columns: 6, panel_max: 300 };
  }

  setConfig(config) {
    if (!Array.isArray(config.panels) || !config.panels.length) throw new Error("house-solar-card: add at least one panel entity");
    const norm = JSON.stringify({ ...config, type: undefined });
    if (norm === this._norm) return;
    this._norm = norm;
    this._config = { columns: 6, panel_max: 300, low_threshold: 12, ...config };
    this._built = false;
    this._today = null;
    this._lastKey = null;
    if (this._hass) this.hass = this._hass;
  }
  getCardSize() { return 6; }
  getGridOptions() { return { columns: 12, rows: "auto", min_columns: 6 }; }

  _panels() {
    return this._config.panels.map(p => (typeof p === "string" ? { entity: p } : p)).filter(p => p && p.entity);
  }
  _label(p) {
    if (p.name) return p.name;
    const st = this._hass.states[p.entity];
    const fn = st && st.attributes.friendly_name ? st.attributes.friendly_name : p.entity.split(".")[1];
    return fn.replace(/^(solar\s*)?(panel|inverter)\s*/i, "").trim() || fn;
  }
  _watts(id) {
    const st = this._hass.states[id];
    if (!st || ["unavailable", "unknown", ""].includes(st.state)) return null;
    let v = parseFloat(st.state);
    if (isNaN(v)) return null;
    if (String(st.attributes.unit_of_measurement || "").toLowerCase() === "kw") v *= 1000;
    return Math.max(0, v);
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    if (!this._built) { this._build(); this._built = true; }
    const ps = this._panels();
    const key = JSON.stringify(ps.map(p => this._watts(p.entity)));
    if (key !== this._lastKey) { this._lastKey = key; this._render(); }
    if (Date.now() - (this._fetchedAt || 0) > 10 * 60 * 1000) this._fetch();
  }

  async _fetch() {
    this._fetchedAt = Date.now();
    const c = this._config, ids = this._panels().map(p => p.entity);
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const out = { panels: {} };
    try {
      const r = await this._hass.callWS({
        type: "recorder/statistics_during_period", start_time: start.toISOString(),
        statistic_ids: ids, period: "5minute", types: ["mean"], units: { power: "W" },
      });
      ids.forEach(id => { out.panels[id] = (r[id] || []).reduce((s, p) => s + (typeof p.mean === "number" ? p.mean / 12000 : 0), 0); });
    } catch (e) { /* no stats: note stays hidden */ }
    this._today = out;
    this._render();
  }

  _build() {
    const root = this.shadowRoot || this.attachShadow({ mode: "open" });
    root.innerHTML = `<style>
      :host{display:block}
      ha-card{display:block;container-type:inline-size;padding:14px 16px 16px;color:var(--primary-text-color,#212121)}
      .head{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
      .t{font-size:16px}.sub{font-size:12px;color:var(--secondary-text-color,#727272)}
      .head{margin-bottom:12px}
      .roof{display:grid;gap:6px;padding:10px;border-radius:12px;background:linear-gradient(180deg,#e9ecef,#dfe3e7)}
      .p{all:unset;position:relative;aspect-ratio:1/var(--hsc-aspect,1.55);border-radius:5px;overflow:hidden;cursor:pointer;background:#1d2735;
        box-shadow:inset 0 0 0 1.5px #c9ced4,0 1px 2px rgba(0,0,0,.15);-webkit-tap-highlight-color:transparent}
      .cells{position:absolute;inset:3px;background:
        linear-gradient(90deg,transparent 0 calc(33.3% - .5px),rgba(255,255,255,.13) calc(33.3% - .5px) calc(33.3% + .5px),transparent 0 calc(66.6% - .5px),rgba(255,255,255,.13) calc(66.6% - .5px) calc(66.6% + .5px),transparent 0),
        repeating-linear-gradient(180deg,transparent 0 calc(16.66% - 1px),rgba(255,255,255,.13) calc(16.66% - 1px) 16.66%),
        linear-gradient(160deg,#34465f 0%,#1d2735 55%,#18202b 100%)}
      .glow{position:absolute;left:0;right:0;bottom:0;height:0;background:linear-gradient(0deg,rgba(255,176,20,.95),rgba(255,176,20,.45) 75%,rgba(255,176,20,0));transition:height .8s,opacity .8s}
      .sheen{position:absolute;inset:0;background:linear-gradient(125deg,rgba(255,255,255,.22),transparent 40%)}
      .n{position:absolute;top:4px;left:6px;font-size:10px;color:rgba(255,255,255,.7)}
      .w{position:absolute;left:0;right:0;bottom:6px;text-align:center;color:#fff;font-size:14px;font-weight:600;text-shadow:0 1px 2px rgba(0,0,0,.5)}
      .w small{font-size:10px;font-weight:400;opacity:.85;margin-left:1px}
      .p.low{box-shadow:inset 0 0 0 2px #f26b2a,0 1px 2px rgba(0,0,0,.15)}
      .p.low::after{content:"";position:absolute;top:5px;right:5px;width:8px;height:8px;border-radius:50%;background:#f26b2a;box-shadow:0 0 0 2px rgba(255,255,255,.8)}
      .p.off .w{color:rgba(255,255,255,.55)}
      .legend{display:flex;justify-content:space-between;align-items:center;margin-top:10px;font-size:11.5px;color:var(--secondary-text-color,#727272);gap:10px}
      .legend span{white-space:nowrap}
      .scale{display:flex;align-items:center;gap:6px}.scale i{width:60px;height:6px;border-radius:3px;background:linear-gradient(90deg,#1d2735,#f0a400)}
      .note{display:flex;gap:7px;margin-top:10px;font-size:12.5px;line-height:1.35;color:#a5480f;background:rgba(242,107,42,.08);border-radius:10px;padding:8px 10px}
      .note[hidden]{display:none}
      .note svg{flex:none;width:16px;height:16px;margin-top:1px}
      @container (max-width:340px){.roof{gap:4px;padding:7px}.w{font-size:11.5px;bottom:4px}.w small,.n,.md{display:none}.scale i{width:40px}}
    </style>
    <ha-card>
      <div class="head"><span class="t" id="title"></span><span class="sub" id="count"></span></div>
      <div class="roof" id="roof"></div>
      <div class="legend"><span class="scale">0<i></i><span id="max"></span></span><span id="range"></span></div>
      <div class="note" id="note" hidden><svg viewBox="0 0 24 24"><path fill="#f26b2a" d="M13 14h-2V9h2m0 9h-2v-2h2M1 21h22L12 2 1 21z"/></svg><span id="note-t"></span></div>
    </ha-card>`;
    this._root = root;
    const $ = (id) => root.getElementById(id);
    this._$ = $;
    $("title").textContent = this._config.title || "Solar panels";
    const roof = $("roof");
    roof.style.gridTemplateColumns = `repeat(${Math.max(1, this._config.columns || 6)},1fr)`;
    roof.style.setProperty("--hsc-aspect", String(this._config.panel_aspect || 1.55));
    this._els = this._panels().map(p => {
      const b = document.createElement("button");
      b.className = "p";
      b.innerHTML = `<div class="cells"></div><div class="glow"></div><div class="sheen"></div><span class="n"></span><div class="w"></div>`;
      b.addEventListener("click", () => {
        const ev = new Event("hass-more-info", { bubbles: true, composed: true });
        ev.detail = { entityId: p.entity };
        this.dispatchEvent(ev);
      });
      roof.appendChild(b);
      return b;
    });
  }

  _render() {
    if (!this._root) return;
    const $ = this._$, c = this._config, ps = this._panels();
    const max = c.panel_max || 300;
    const w = ps.map(p => this._watts(p.entity));
    const live = w.filter(v => v !== null);
    const total = live.reduce((a, b) => a + b, 0);
    const today = this._today;

    // panels that made noticeably less energy than the median today
    let low = [];
    if (today && Object.keys(today.panels).length) {
      const e = ps.map(p => today.panels[p.entity] || 0);
      const sorted = [...e].sort((a, b) => a - b), med = sorted[Math.floor(sorted.length / 2)];
      if (med > 0.15) low = e.map((v, i) => ({ i, v, pct: Math.round((1 - v / med) * 100) })).filter(x => x.pct >= (c.low_threshold || 12));
    }
    const lowSet = new Set(low.map(x => x.i));

    ps.forEach((p, i) => {
      const el = this._els[i], v = w[i];
      el.title = `${this._label(p)}: ${v === null ? "unavailable" : Math.round(v) + " W"}`;
      el.querySelector(".n").textContent = this._label(p);
      el.querySelector(".w").innerHTML = v === null ? "—" : `${Math.round(v)}<small>W</small>`;
      const g = el.querySelector(".glow");
      g.style.height = `${v === null ? 0 : Math.min(100, (v / max) * 100).toFixed(0)}%`;
      g.style.opacity = v ? (0.45 + 0.55 * Math.min(1, v / max)).toFixed(2) : 0;
      el.classList.toggle("low", lowSet.has(i));
      el.classList.toggle("off", !v);
    });

    $("count").textContent = `${ps.length} × microinverters`;
    $("max").textContent = `${max} W`;
    $("range").innerHTML = live.length && total > 0
      ? `Range ${Math.round(Math.min(...live))}–${Math.round(Math.max(...live))} W<span class="md"> · ${live.length < ps.length ? `${ps.length - live.length} offline` : "all reporting"}</span>`
      : live.length ? "Not producing" : "Panels offline";

    const note = $("note");
    if (low.length) {
      const names = low.map(x => this._label(ps[x.i]));
      const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
      const pcts = low.map(x => x.pct), lo = Math.min(...pcts), hi = Math.max(...pcts);
      $("note-t").textContent = `${names.length > 1 ? "Panels" : "Panel"} ${list} ${names.length > 1 ? "have" : "has"} made ${lo === hi ? lo : `${lo}–${hi}`}% less than the others today. If it repeats, check for shading or dirt.`;
      note.hidden = false;
    } else note.hidden = true;
  }
}

const HSC_SCHEMA = [
  { name: "title", selector: { text: {} } },
  { name: "panels", required: true, selector: { entity: { multiple: true, domain: "sensor", device_class: "power" } } },
  { name: "columns", selector: { number: { mode: "box", min: 1, max: 12 } } },
  { name: "panel_aspect", selector: { number: { mode: "box", min: 0.5, max: 3, step: 0.05 } } },
  { name: "panel_max", selector: { number: { mode: "box", min: 50, max: 1000, step: 5, unit_of_measurement: "W" } } },
  { name: "low_threshold", selector: { number: { mode: "box", min: 3, max: 50, unit_of_measurement: "%" } } },
];
const HSC_LABELS = {
  title: "Title", panels: "Panel power sensors (roof order, left to right)", columns: "Panels per row", panel_aspect: "Panel shape (height ÷ width, default 1.55)", panel_max: "Panel maximum output", low_threshold: "Flag panels this far below the others today",
};

class HouseSolarCardEditor extends HTMLElement {
  setConfig(config) {
    const norm = JSON.stringify({ ...config, type: undefined });
    if (norm === this._norm) return;
    this._norm = norm;
    this._config = { ...config };
    this._render();
  }
  set hass(hass) { this._hass = hass; if (this._form) this._form.hass = hass; }
  _render() {
    if (!this._form) {
      this._form = document.createElement("ha-form");
      this._form.computeLabel = (s) => HSC_LABELS[s.name] || s.name;
      this._form.addEventListener("value-changed", (e) => {
        const out = { ...this._config, ...e.detail.value };
        Object.keys(out).forEach(k => { if (out[k] === "" || out[k] == null) delete out[k]; });
        out.type = this._config.type || "custom:house-solar-card";
        this._config = out;
        this._norm = JSON.stringify({ ...out, type: undefined });
        this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: out }, bubbles: true, composed: true }));
      });
      this.appendChild(this._form);
    }
    this._form.hass = this._hass;
    this._form.schema = HSC_SCHEMA;
    // object-form panels ({entity, name}) are kept as-is; the picker edits plain lists
    const d = { columns: 6, panel_max: 300, low_threshold: 12, ...this._config };
    if (Array.isArray(d.panels)) d.panels = d.panels.map(p => (typeof p === "string" ? p : p.entity));
    this._form.data = d;
  }
}
if (!customElements.get("house-solar-card")) customElements.define("house-solar-card", HouseSolarCard);
if (!customElements.get("house-solar-card-editor")) customElements.define("house-solar-card-editor", HouseSolarCardEditor);

window.customCards = window.customCards || [];
if (!window.customCards.find(c => c.type === "house-energy-card")) {
  window.customCards.push({
    type: "house-energy-card",
    name: "House Energy Card",
    description: "Isometric house view of solar, grid, home and big loads with live flows.",
    preview: true,
    documentationURL: "https://github.com/mycrouch/house-energy-card",
  });
}
if (!window.customCards.find(c => c.type === "house-power-graph-card")) {
  window.customCards.push({
    type: "house-power-graph-card",
    name: "House Power Graph Card",
    description: "A day of energy in 15-minute bars: where it came from above the line, where it went below, with daily totals.",
    preview: true,
    documentationURL: "https://github.com/mycrouch/house-energy-card",
  });
}
if (!window.customCards.find(c => c.type === "house-solar-card")) {
  window.customCards.push({
    type: "house-solar-card",
    name: "House Solar Card",
    description: "Every solar panel on the roof, filled by live output, with panels that lag the rest today flagged.",
    preview: true,
    documentationURL: "https://github.com/mycrouch/house-energy-card",
  });
}
