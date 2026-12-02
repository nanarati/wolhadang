// 붓글씨 쓰기: 글꼴로 글자 모양을 얻고, 덩어리(획)마다 붓이 지나가는 순서와 시간을 계산해서
// 먹이 실제로 그어지듯 드러나게 한다. 덩어리 안에서는 시작점에서 '획을 따라 잰 거리'(측지 거리)로 번져 나간다.
export function makeWriter({ text, font, size = 360, vertical = true, gap = 0.08, speed = 900, lift = 0.16, sylPause = 0.28, fat = 0.028, scale = 0.9 }) {
  const chars = [...text];
  const S = size;
  const cells = chars.map((ch) => glyphPlan(ch, font, S, speed, lift, fat, scale));
  // 전체 판 크기: 세로쓰기면 글자를 아래로 쌓는다
  const step = Math.round(S * (1 + gap));
  const W = vertical ? S : step * chars.length - Math.round(S * gap);
  const H = vertical ? step * chars.length - Math.round(S * gap) : S;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d');
  const img = g.createImageData(W, H);
  // 글자 사이 시작 시각
  let t = 0;
  cells.forEach((c) => { c.t0 = t; t += c.total + sylPause; });
  const total = t - sylPause;
  const rnd = mulberry(5);
  const grain = new Float32Array(W * H).map(() => rnd());
  let lastDrawn = -1;
  function draw(time) {
    if (Math.abs(time - lastDrawn) < 1 / 90) return false;
    lastDrawn = time;
    const d = img.data;
    d.fill(0);
    cells.forEach((c, k) => {
      const ox = vertical ? 0 : k * step, oy = vertical ? k * step : 0;
      const lt = time - c.t0;
      if (lt <= 0) return;
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const i = y * S + x, tr = c.tReveal[i];
        if (tr === Infinity || tr > lt) continue;
        const age = lt - tr;
        const a0 = c.alpha[i] / 255;
        // 붓끝 바로 뒤: 젖은 먹이라 조금 더 진하고 번들, 마르면서 살짝 옅어짐
        const wet = Math.max(0, 1 - age / 0.35);
        const dry = c.dry[i]; // 획 끝 갈필 (0~1)
        const gr = grain[(oy + y) * W + ox + x];
        let a = a0 * (0.86 + 0.14 * wet) * (1 - dry * (gr > 0.55 ? 0.85 : 0.15));
        const edgeIn = Math.min(1, age / 0.05); // 붓끝 가장자리 부드럽게
        a *= edgeIn;
        const j = ((oy + y) * W + ox + x) * 4;
        const tone = 22 + (1 - wet) * 8 + gr * 12;
        a *= 0.9 + gr * 0.1;
        d[j] = tone + 6; d[j + 1] = tone; d[j + 2] = tone - 3; d[j + 3] = Math.round(255 * Math.min(1, a));
      }
    });
    g.putImageData(img, 0, 0);
    return true;
  }
  // 붓끝 위치 (붓을 그려 넣고 싶을 때 쓰는 값)
  function tip(time) {
    for (let k = 0; k < cells.length; k++) {
      const c = cells[k], lt = time - c.t0;
      if (lt < 0 || lt > c.total) continue;
      for (const s of c.strokes) if (lt >= s.t0 && lt <= s.t1) {
        const p = s.path[Math.min(s.path.length - 1, Math.floor(((lt - s.t0) / (s.t1 - s.t0)) * s.path.length))];
        return { x: (vertical ? 0 : k * step) + p[0], y: (vertical ? k * step : 0) + p[1], down: true };
      }
      return null;
    }
    return null;
  }
  return { canvas, draw, total, tip, W, H };
}

function glyphPlan(ch, font, S, speed, lift, fat, scale) {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `${Math.round(S * scale)}px ${font}`;
  g.fillText(ch, S / 2, S / 2 + S * 0.04);
  // 붓은 글꼴보다 획이 굵고 먹이 많다: 테두리를 한 번 더 둘러 살찌운다
  if (fat > 0) { g.lineJoin = 'round'; g.lineWidth = S * fat; g.strokeStyle = '#000'; g.strokeText(ch, S / 2, S / 2 + S * 0.04); }
  const a = g.getImageData(0, 0, S, S).data;
  const N = S * S, alpha = new Uint8Array(N), mask = new Uint8Array(N);
  for (let i = 0; i < N; i++) { alpha[i] = a[i * 4 + 3]; mask[i] = alpha[i] > 40 ? 1 : 0; }
  // 덩어리 나누기
  const comp = new Int32Array(N).fill(-1);
  const comps = [];
  const q = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    if (!mask[i] || comp[i] >= 0) continue;
    let h = 0, tl = 0; q[tl++] = i; comp[i] = comps.length;
    let minx = S, miny = S, maxx = 0, maxy = 0, n = 0;
    while (h < tl) {
      const p = q[h++], x = p % S, y = (p / S) | 0; n++;
      if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= S || ny >= S) continue;
        const j = ny * S + nx;
        if (mask[j] && comp[j] < 0) { comp[j] = comps.length; q[tl++] = j; }
      }
    }
    comps.push({ id: comps.length, minx, miny, maxx, maxy, n });
  }
  const big = comps.filter((c) => c.n > S * S * 0.0006);
  // 쓰는 순서: 받침(아래쪽 덩어리)은 마지막, 나머지는 왼쪽 무리 먼저 → 위에서 아래로
  const top = Math.min(...big.map((c) => c.miny)), bot = Math.max(...big.map((c) => c.maxy));
  const hgt = bot - top || 1;
  big.forEach((c) => {
    c.cx = (c.minx + c.maxx) / 2; c.cy = (c.miny + c.maxy) / 2;
    c.isFinal = big.length > 2 && (c.miny - top) / hgt > 0.55 && (c.maxx - c.minx) > (c.maxy - c.miny) * 0.6;
  });
  const upper = big.filter((c) => !c.isFinal), finals = big.filter((c) => c.isFinal);
  // 왼쪽/오른쪽 무리: 가로 위치에서 가장 큰 빈틈으로 가른다
  const xs = upper.map((c) => [c.minx, c.maxx]).sort((p, q2) => p[0] - q2[0]);
  let split = Infinity, reach = -1, bestGap = S * 0.02;
  for (const [x0, x1] of xs) { if (reach >= 0 && x0 - reach > bestGap) { bestGap = x0 - reach; split = (x0 + reach) / 2; } reach = Math.max(reach, x1); }
  const key = (c) => (c.cx > split ? 1e6 : 0) + c.miny * 1.0 + c.minx * 0.25;
  const order = [...upper.sort((p, q2) => key(p) - key(q2)), ...finals.sort((p, q2) => p.miny - q2.miny || p.minx - q2.minx)];
  // 덩어리마다 시작점에서 측지 거리
  const dist = new Float32Array(N).fill(Infinity);
  const tReveal = new Float32Array(N).fill(Infinity);
  const dry = new Float32Array(N);
  const strokes = [];
  let t = 0;
  for (const c of order) {
    // 시작점: 위쪽 우선, 그다음 왼쪽 (가로획은 왼쪽 끝, 세로획은 위 끝)
    const wide = c.maxx - c.minx > (c.maxy - c.miny) * 1.6;
    let best = -1, bs = Infinity;
    for (let y = c.miny; y <= c.maxy; y++) for (let x = c.minx; x <= c.maxx; x++) {
      const i = y * S + x;
      if (comp[i] !== c.id) continue;
      const sc = wide ? x * 1.0 + y * 0.35 : y * 1.0 + x * 0.45;
      if (sc < bs) { bs = sc; best = i; }
    }
    // 다익스트라(8방향) 대신 두 번 훑는 근사 거리: BFS 층 + 대각 보정
    let h = 0, tl = 0; q[tl++] = best; dist[best] = 0;
    let maxD = 0;
    const path = [];
    while (h < tl) {
      const p = q[h++], x = p % S, y = (p / S) | 0, dp = dist[p];
      if (dp > maxD) { maxD = dp; }
      for (const [dx, dy, w] of [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [-1, 1, 1.414], [1, -1, 1.414], [-1, -1, 1.414]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= S || ny >= S) continue;
        const j = ny * S + nx;
        if (comp[j] !== c.id) continue;
        const nd = dp + w;
        if (nd < dist[j] - 0.01) { dist[j] = nd; q[tl++] = j; }
        if (tl >= N) tl = N - 1;
      }
    }
    // 붓이 굵기 때문에 거리 앞머리를 획 폭만큼 깎아 둥근 붓끝처럼
    const dur = Math.max(0.18, maxD / speed);
    const t0 = t;
    for (let y = c.miny; y <= c.maxy; y++) for (let x = c.minx; x <= c.maxx; x++) {
      const i = y * S + x;
      if (comp[i] !== c.id) continue;
      const u = dist[i] / maxD;
      // 획 처음엔 눌러 천천히, 가운데 빠르게, 끝은 다시 느리게 (붓의 리듬)
      const ease = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      tReveal[i] = t0 + (0.6 * ease + 0.4 * u) * dur;
      dry[i] = Math.max(0, (u - 0.82) / 0.18) * 0.7;
    }
    // 붓끝이 지나간 길 (대략): 거리 순으로 정렬한 점들의 무게중심을 구간별로
    const bins = 24, acc = Array.from({ length: bins }, () => [0, 0, 0]);
    for (let y = c.miny; y <= c.maxy; y++) for (let x = c.minx; x <= c.maxx; x++) {
      const i = y * S + x;
      if (comp[i] !== c.id) continue;
      const b = Math.min(bins - 1, Math.floor((dist[i] / maxD) * bins));
      acc[b][0] += x; acc[b][1] += y; acc[b][2]++;
    }
    acc.forEach((v) => v[2] && path.push([v[0] / v[2], v[1] / v[2]]));
    strokes.push({ t0, t1: t0 + dur, path });
    t += dur + lift;
  }
  // 덩어리에 못 낀 작은 점들: 근처 획과 함께
  for (let i = 0; i < N; i++) if (mask[i] && tReveal[i] === Infinity) tReveal[i] = Math.max(0, t - lift);
  return { tReveal, alpha, dry, total: Math.max(0, t - lift), strokes };
}

function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// 네 꼭짓점으로 캔버스를 사진 속 종이 면에 붙이는 CSS matrix3d
export function quadMatrix(w, h, pts) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = pts; // 왼위, 오위, 오아래, 왼아래
  const src = [[0, 0], [w, 0], [w, h], [0, h]], dst = [[x0, y0], [x1, y1], [x2, y2], [x3, y3]];
  const A = [], B = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v);
  }
  const hm = solve(A, B);
  const [a, b, c, d, e, f, g2, h2] = hm;
  return `matrix3d(${a},${d},0,${g2},${b},${e},0,${h2},0,0,1,0,${c},${f},0,1)`;
}
function solve(A, B) {
  const n = B.length, M = A.map((r, i) => [...r, B[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const k = M[r][c] / M[c][c]; for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}
