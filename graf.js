// Teorie grafů – výpočetní jádro. Funguje v prohlížeči (window.Graf) i v Node.js:
//   node graf.js soubor.tg [příkaz ...]     (node graf.js napoveda)
(function (root) {
  'use strict';

  const INF = Infinity;

  function parseNumber(s) {
    if (s == null) return null;
    const t = String(s).replace(',', '.');
    if (!/^[-+−]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(t)) return null;
    return parseFloat(t.replace('−', '-'));
  }

  function fmtNum(x) {
    if (x === INF) return '∞';
    if (x === -INF) return '-∞';
    if (typeof x === 'number' && !Number.isInteger(x)) {
      if (x !== 0 && Math.abs(x) < 1e-3) return String(Number(x.toPrecision(6)));
      return String(Math.round(x * 1e6) / 1e6);
    }
    return String(x);
  }

  // ---------------------------------------------------------------- parser

  function parse(text, opts) {
    opts = opts || {};
    const g = { nodes: [], edges: [], index: new Map(), tree: null, warnings: [] };
    const slots = [];
    const warn = (ln, msg) => g.warnings.push('řádek ' + ln + ': ' + msg);
    // binární strom (výraz) smí mít stejné popisky víckrát (and, not, A ...)
    const treeHint = opts.tree === true || (opts.tree !== false && /(^|[;\n])\s*u\s+\*\s*(;|$)/m.test(String(text)));

    function addNode(id, w, label) {
      const node = { i: g.nodes.length, id: id, w: w, label: label === undefined ? id : label };
      g.nodes.push(node);
      g.index.set(id, node.i);
      return node.i;
    }

    function nodeRef(id, ln) {
      if (g.index.has(id)) return g.index.get(id);
      warn(ln, 'hrana používá neexistující uzel "' + id + '" – uzel byl doplněn');
      return addNode(id, null);
    }

    function addEdge(from, to, directed, w, label) {
      const i = g.edges.length;
      g.edges.push({ i: i, from: from, to: to, directed: directed, w: w,
        label: label, name: label || ('h' + (i + 1)) });
    }

    function parseNodeStmt(rest, ln) {
      const tokens = rest.split(/\s+/).filter(Boolean);
      if (!tokens.length) { warn(ln, 'uzel bez identifikátoru'); return; }
      let w = null;
      if (tokens.length > 1 && parseNumber(tokens[tokens.length - 1]) !== null) w = parseNumber(tokens.pop());
      const id = tokens.join(' ');
      if (id === '*') { slots.push(null); return; }
      if (g.index.has(id) && treeHint) {
        let key = id;
        while (g.index.has(key)) key += "'";
        slots.push(addNode(key, w, id));
        return;
      }
      if (g.index.has(id)) { warn(ln, 'uzel "' + id + '" je zadán podruhé – ignorováno'); slots.push(g.index.get(id)); return; }
      slots.push(addNode(id, w));
    }

    function parseEdgeStmt(rest, ln) {
      let label = null;
      const colon = rest.indexOf(':');
      if (colon >= 0) { label = rest.slice(colon + 1).trim() || null; rest = rest.slice(0, colon); }
      let tokens = rest.split(/\s+/).filter(Boolean);
      let opPos = tokens.findIndex((t, k) => k > 0 && (t === '<' || t === '>' || t === '-'));
      if (opPos < 0) {
        // zápis bez mezer kolem operátoru, např. "A>B 3"
        const m = /^(\S+?)([<>-])(\S+)(.*)$/.exec(tokens.join(' '));
        if (!m) { warn(ln, 'nerozpoznaná hrana "h ' + rest.trim() + '"'); return; }
        tokens = [m[1], m[2], m[3]].concat(m[4].split(/\s+/).filter(Boolean));
        opPos = 1;
      }
      const op = tokens[opPos];
      const left = tokens.slice(0, opPos).join(' ');
      const after = tokens.slice(opPos + 1);
      let w = null;
      if (after.length > 1 && parseNumber(after[after.length - 1]) !== null) w = parseNumber(after.pop());
      const right = after.join(' ');
      if (!right) { warn(ln, 'hrana bez koncového uzlu'); return; }
      const a = nodeRef(left, ln), b = nodeRef(right, ln);
      if (op === '>') addEdge(a, b, true, w, label);
      else if (op === '<') addEdge(b, a, true, w, label);
      else addEdge(a, b, false, w, label);
    }

    String(text).split(/\r?\n/).forEach((line, k) => {
      const ln = k + 1;
      line.split(';').forEach(raw => {
        const s = raw.trim();
        if (!s || s.startsWith('#') || s.startsWith('//')) return;
        const kind = s[0].toLowerCase();
        const rest = s.slice(1);
        if (kind === 'u' && /^\s/.test(rest)) parseNodeStmt(rest.trim(), ln);
        else if (kind === 'h' && /^\s/.test(rest)) parseEdgeStmt(rest.trim(), ln);
        else warn(ln, 'nerozpoznaný příkaz "' + s + '"');
      });
    });

    const hasStar = slots.some(x => x === null);
    const asTree = opts.tree === true || (opts.tree !== false && hasStar && g.edges.length === 0);
    if (hasStar && g.edges.length > 0 && opts.tree !== true)
      g.warnings.push('soubor obsahuje uzly "*" i hrany – nečte se jako binární strom (lze vynutit volbou strom)');
    if (asTree) {
      if (g.edges.length) g.warnings.push('binární strom: hrany ze souboru byly ponechány a doplněny hrany stromu');
      for (let k = 1; k < slots.length; k++) {
        if (slots[k] === null) continue;
        const p = slots[Math.floor((k - 1) / 2)];
        if (p === null || p === undefined) {
          g.warnings.push('binární strom: uzel "' + g.nodes[slots[k]].id + '" nemá rodiče (rodič je "*")');
          continue;
        }
        addEdge(p, slots[k], false, null, null);
      }
      g.tree = { slots: slots };
    }
    return g;
  }

  // ---------------------------------------------------------------- základní struktury

  function makeOrder(g, mode) {
    const order = g.nodes.map(n => n.i);
    if (mode === 'abc') order.sort((a, b) => g.nodes[a].id.localeCompare(g.nodes[b].id, 'cs', { numeric: true }));
    order.mode = mode || 'file';
    return order;
  }

  // out[x]/inn[x]: seznam {e, v}; neorientovaná hrana je v obou směrech (smyčka jen jednou)
  function incidence(g) {
    const n = g.nodes.length;
    const out = Array.from({ length: n }, () => []);
    const inn = Array.from({ length: n }, () => []);
    for (const e of g.edges) {
      out[e.from].push({ e: e, v: e.to });
      inn[e.to].push({ e: e, v: e.from });
      if (!e.directed && e.from !== e.to) {
        out[e.to].push({ e: e, v: e.from });
        inn[e.from].push({ e: e, v: e.to });
      }
    }
    return { out: out, inn: inn };
  }

  function rankOf(order) {
    const r = new Array(order.length);
    order.forEach((v, k) => { r[v] = k; });
    return r;
  }

  function uniqSorted(list, rank) {
    return Array.from(new Set(list)).sort((a, b) => rank[a] - rank[b]);
  }

  function nodeInfo(g, x, order) {
    order = order || makeOrder(g);
    const rank = rankOf(order);
    const inc = incidence(g);
    const byEdge = (a, b) => a.i - b.i;
    const succ = uniqSorted(inc.out[x].map(o => o.v), rank);
    const pred = uniqSorted(inc.inn[x].map(o => o.v), rank);
    const neigh = uniqSorted(succ.concat(pred), rank);
    const hOut = Array.from(new Set(inc.out[x].map(o => o.e))).sort(byEdge);
    const hIn = Array.from(new Set(inc.inn[x].map(o => o.e))).sort(byEdge);
    const h = Array.from(new Set(hOut.concat(hIn))).sort(byEdge);
    let deg = 0;
    for (const e of g.edges) deg += (e.from === x ? 1 : 0) + (e.to === x ? 1 : 0);
    return { x: x, succ: succ, pred: pred, neigh: neigh, hOut: hOut, hIn: hIn, h: h,
      dOut: hOut.length, dIn: hIn.length, d: deg };
  }

  // stupeň = počet konců hran v uzlu (smyčka 2×); u orientovaných hran = d+ + d-
  function degrees(g) {
    const d = new Array(g.nodes.length).fill(0), dOut = d.slice(), dIn = d.slice();
    for (const e of g.edges) {
      d[e.from]++; d[e.to]++;
      if (e.directed) { dOut[e.from]++; dIn[e.to]++; }
      else if (e.from === e.to) { dOut[e.from]++; dIn[e.from]++; }
      else { dOut[e.from]++; dIn[e.from]++; dOut[e.to]++; dIn[e.to]++; }
    }
    return { d: d, dOut: dOut, dIn: dIn };
  }

  // jednoduchý neorientovaný podkladový graf (bez smyček a násobností)
  function simpleUndirected(g) {
    const adj = Array.from({ length: g.nodes.length }, () => new Set());
    for (const e of g.edges) if (e.from !== e.to) { adj[e.from].add(e.to); adj[e.to].add(e.from); }
    return adj;
  }

  // ---------------------------------------------------------------- vlastnosti

  function components(g) {
    const n = g.nodes.length, parent = Array.from({ length: n }, (_, k) => k);
    const find = a => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
    for (const e of g.edges) parent[find(e.from)] = find(e.to);
    const groups = new Map();
    for (let v = 0; v < n; v++) { const r = find(v); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(v); }
    return Array.from(groups.values());
  }

  function strongComponents(g) {
    const n = g.nodes.length, inc = incidence(g);
    const index = new Array(n).fill(-1), low = new Array(n).fill(0), onStack = new Array(n).fill(false);
    const stack = [], result = [];
    let counter = 0;
    for (let s = 0; s < n; s++) {
      if (index[s] !== -1) continue;
      const work = [[s, 0]];
      index[s] = low[s] = counter++; stack.push(s); onStack[s] = true;
      while (work.length) {
        const top = work[work.length - 1], v = top[0];
        if (top[1] < inc.out[v].length) {
          const w = inc.out[v][top[1]++].v;
          if (index[w] === -1) {
            index[w] = low[w] = counter++; stack.push(w); onStack[w] = true;
            work.push([w, 0]);
          } else if (onStack[w]) low[v] = Math.min(low[v], index[w]);
        } else {
          work.pop();
          if (work.length) { const u = work[work.length - 1][0]; low[u] = Math.min(low[u], low[v]); }
          if (low[v] === index[v]) {
            const comp = [];
            let w;
            do { w = stack.pop(); onStack[w] = false; comp.push(w); } while (w !== v);
            result.push(comp);
          }
        }
      }
    }
    return result;
  }

  function multiEdges(g) {
    const seen = new Map(), groups = new Map();
    const push = (key, e) => { if (!seen.has(key)) seen.set(key, []); seen.get(key).push(e); };
    // neorientovaná hrana koliduje s jakoukoli hranou mezi stejnými uzly,
    // orientované hrany jen se stejně orientovanými
    for (const e of g.edges) {
      const lo = Math.min(e.from, e.to), hi = Math.max(e.from, e.to);
      push(e.directed ? 'd' + e.from + '>' + e.to : 'u' + lo + '-' + hi, e);
      push('p' + lo + '-' + hi, e);
    }
    for (const [key, list] of seen) {
      if (list.length < 2) continue;
      if (key[0] === 'p' && !list.some(e => !e.directed)) continue;
      const k = list.map(e => e.i).sort((a, b) => a - b).join(',');
      groups.set(k, list.slice().sort((a, b) => a.i - b.i));
    }
    return Array.from(groups.values());
  }

  function bipartite(g) {
    const n = g.nodes.length, adj = simpleUndirected(g), color = new Array(n).fill(-1);
    const loop = g.edges.find(e => e.from === e.to);
    if (loop) return { ok: false, reason: 'smyčka ' + loop.name };
    for (let s = 0; s < n; s++) {
      if (color[s] !== -1) continue;
      color[s] = 0;
      const queue = [s];
      while (queue.length) {
        const v = queue.shift();
        for (const w of adj[v]) {
          if (color[w] === -1) { color[w] = 1 - color[v]; queue.push(w); }
          else if (color[w] === color[v])
            return { ok: false, reason: 'uzly ' + g.nodes[v].id + ' a ' + g.nodes[w].id + ' jsou sousední a musely by být ve stejné třídě (lichá kružnice)' };
        }
      }
    }
    const U1 = [], U2 = [];
    color.forEach((c, v) => (c === 0 ? U1 : U2).push(v));
    return { ok: true, U1: U1, U2: U2 };
  }

  function planarity(g) {
    const n0 = g.nodes.length;
    const adj = simpleUndirected(g);
    let m0 = 0;
    adj.forEach(s => { m0 += s.size; }); m0 /= 2;
    if (n0 >= 3 && m0 > 3 * n0 - 6)
      return { verdict: 'ne', reason: 'm = ' + m0 + ' > 3n − 6 = ' + (3 * n0 - 6) };
    const bip = bipartite(g);
    if (bip.ok && n0 >= 3 && m0 > 2 * n0 - 4)
      return { verdict: 'ne', reason: 'bipartitní a m = ' + m0 + ' > 2n − 4 = ' + (2 * n0 - 4) };
    // redukce: odebrat uzly stupně ≤ 1, vyhladit uzly stupně 2 – rovinnost se nemění
    const alive = new Array(n0).fill(true);
    let changed = true;
    while (changed) {
      changed = false;
      for (let v = 0; v < n0; v++) {
        if (!alive[v]) continue;
        if (adj[v].size <= 1) {
          for (const w of adj[v]) adj[w].delete(v);
          adj[v].clear(); alive[v] = false; changed = true;
        } else if (adj[v].size === 2) {
          const [a, b] = Array.from(adj[v]);
          adj[a].delete(v); adj[b].delete(v);
          adj[a].add(b); adj[b].add(a);
          adj[v].clear(); alive[v] = false; changed = true;
        }
      }
    }
    let n = 0, m = 0;
    for (let v = 0; v < n0; v++) if (alive[v]) { n++; m += adj[v].size; }
    m /= 2;
    if (n <= 4) return { verdict: 'ano', reason: 'po odebrání uzlů stupně ≤ 1 a vyhlazení uzlů stupně 2 zbude ' + n + ' uzlů' };
    if (m > 3 * n - 6) return { verdict: 'ne', reason: 'po redukci n = ' + n + ', m = ' + m + ' > 3n − 6' };
    if (n === 5 && m === 10) return { verdict: 'ne', reason: 'po redukci zbude K5' };
    return { verdict: '?', reason: 'nutné podmínky splněny (po redukci n = ' + n + ', m = ' + m + '), rozhodni ručně – hledej podrozdělení K5 nebo K3,3' };
  }

  function bridgesAndArticulations(g) {
    const n = g.nodes.length;
    const adj = Array.from({ length: n }, () => []);
    for (const e of g.edges) if (e.from !== e.to) { adj[e.from].push({ v: e.to, e: e }); adj[e.to].push({ v: e.from, e: e }); }
    const tin = new Array(n).fill(-1), low = new Array(n).fill(0);
    const bridges = [], arts = new Set();
    let timer = 0;
    for (let s = 0; s < n; s++) {
      if (tin[s] !== -1) continue;
      tin[s] = low[s] = timer++;
      const work = [{ v: s, parentEdge: null, k: 0, children: 0 }];
      while (work.length) {
        const top = work[work.length - 1], v = top.v;
        if (top.k < adj[v].length) {
          const { v: w, e } = adj[v][top.k++];
          if (e === top.parentEdge) continue;
          if (tin[w] === -1) {
            tin[w] = low[w] = timer++;
            top.children++;
            work.push({ v: w, parentEdge: e, k: 0, children: 0 });
          } else low[v] = Math.min(low[v], tin[w]);
        } else {
          work.pop();
          if (!work.length) { if (top.children > 1) arts.add(v); continue; }
          const p = work[work.length - 1];
          low[p.v] = Math.min(low[p.v], low[v]);
          if (low[v] > tin[p.v]) bridges.push(top.parentEdge);
          if (work.length > 1 && low[v] >= tin[p.v]) arts.add(p.v);
        }
      }
    }
    return { bridges: bridges.sort((a, b) => a.i - b.i), articulations: Array.from(arts) };
  }

  function maxClique(adj, limit) {
    let best = [], steps = 0, complete = true;
    function bk(R, P, X) {
      if (++steps > limit) { complete = false; return; }
      if (!P.length && !X.length) { if (R.length > best.length) best = R.slice(); return; }
      if (R.length + P.length <= best.length) return;
      let pivot = -1, pivotDeg = -1;
      for (const u of P.concat(X)) { let c = 0; for (const v of P) if (adj[u].has(v)) c++; if (c > pivotDeg) { pivotDeg = c; pivot = u; } }
      for (const v of P.filter(v => !adj[pivot].has(v))) {
        bk(R.concat([v]), P.filter(w => adj[v].has(w)), X.filter(w => adj[v].has(w)));
        if (!complete) return;
        P = P.filter(w => w !== v); X = X.concat([v]);
      }
    }
    bk([], Array.from({ length: adj.length }, (_, k) => k), []);
    return { set: best, exact: complete };
  }

  function maxIndependent(adj, limit) {
    let best = [], steps = 0, complete = true;
    function rec(cand, chosen) {
      if (!complete) return;
      if (++steps > limit) { complete = false; return; }
      if (chosen.length + cand.size <= best.length) return;
      if (!cand.size) { best = chosen.slice(); return; }
      let minV = -1, minD = INF, maxV = -1, maxD = -1;
      for (const v of cand) {
        let d = 0; for (const w of adj[v]) if (cand.has(w)) d++;
        if (d < minD) { minD = d; minV = v; }
        if (d > maxD) { maxD = d; maxV = v; }
      }
      const without = (set, v, alsoNeighbours) => {
        const s = new Set(set); s.delete(v);
        if (alsoNeighbours) for (const w of adj[v]) s.delete(w);
        return s;
      };
      if (minD <= 1) { rec(without(cand, minV, true), chosen.concat([minV])); return; }
      rec(without(cand, maxV, true), chosen.concat([maxV]));
      rec(without(cand, maxV, false), chosen);
    }
    rec(new Set(adj.map((_, k) => k)), []);
    return { set: best, exact: complete };
  }

  function properties(g) {
    const n = g.nodes.length, m = g.edges.length;
    const deg = degrees(g);
    const directedCount = g.edges.filter(e => e.directed).length;
    const loops = g.edges.filter(e => e.from === e.to);
    const multi = multiEdges(g);
    const comps = components(g);
    const scc = directedCount ? strongComponents(g) : null;
    const adj = simpleUndirected(g);
    let pairs = 0;
    adj.forEach(s => { pairs += s.size; }); pairs /= 2;
    const needPairs = n * (n - 1) / 2;
    const bothWays = g.edges.every(e => !e.directed) ? null : (() => {
      const has = new Set();
      for (const e of g.edges) { has.add(e.from + '>' + e.to); if (!e.directed) has.add(e.to + '>' + e.from); }
      for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) if (a !== b && !has.has(a + '>' + b)) return false;
      return true;
    })();
    const dSet = Array.from(new Set(deg.d));
    const dOutSet = Array.from(new Set(deg.dOut)), dInSet = Array.from(new Set(deg.dIn));
    const weightedEdges = g.edges.filter(e => e.w !== null).length;
    const weightedNodes = g.nodes.filter(x => x.w !== null).length;
    const cut = bridgesAndArticulations(g);
    const clique = maxClique(adj, 200000);
    const indep = maxIndependent(adj, 2000000);
    return {
      n: n, m: m, directedCount: directedCount, undirectedCount: m - directedCount,
      weightedEdges: weightedEdges, weightedNodes: weightedNodes,
      loops: loops, multi: multi,
      simple: multi.length === 0, plain: multi.length === 0 && loops.length === 0,
      components: comps, connected: comps.length <= 1,
      strong: scc, stronglyConnected: scc ? scc.length <= 1 : null,
      // „každé dva uzly jsou spojeny právě jednou hranou“
      complete: n > 0 && pairs === needPairs && loops.length === 0 && m === needPairs,
      allPairsJoined: pairs === needPairs, pairs: pairs, needPairs: needPairs, bothWays: bothWays,
      regular: dSet.length <= 1 ? (dSet[0] || 0) : null, degreeSet: dSet,
      regularOut: dOutSet.length <= 1, regularIn: dInSet.length <= 1,
      degrees: deg,
      isolated: deg.d.map((d, v) => (d === 0 ? v : -1)).filter(v => v >= 0),
      sources: directedCount ? deg.dIn.map((d, v) => (d === 0 && deg.d[v] > 0 ? v : -1)).filter(v => v >= 0) : [],
      sinks: directedCount ? deg.dOut.map((d, v) => (d === 0 && deg.d[v] > 0 ? v : -1)).filter(v => v >= 0) : [],
      bipartite: bipartite(g), planar: planarity(g),
      bridges: cut.bridges, articulations: cut.articulations,
      clique: clique, independent: indep
    };
  }

  // ---------------------------------------------------------------- matice

  function adjacencyMatrix(g) {
    const n = g.nodes.length, A = Array.from({ length: n }, () => new Array(n).fill(0));
    for (const e of g.edges) {
      A[e.from][e.to]++;
      if (!e.directed && e.from !== e.to) A[e.to][e.from]++;
    }
    return A;
  }

  function multiply(X, Y) {
    const n = X.length, Z = Array.from({ length: n }, () => new Array(n).fill(0));
    for (let i = 0; i < n; i++) {
      const Xi = X[i], Zi = Z[i];
      for (let k = 0; k < n; k++) {
        const a = Xi[k];
        if (!a) continue;
        const Yk = Y[k];
        for (let j = 0; j < n; j++) if (Yk[j]) Zi[j] += a * Yk[j];
      }
    }
    return Z;
  }

  function matrixPower(g, k) {
    const A = adjacencyMatrix(g), n = A.length;
    let P = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
    for (let s = 0; s < k; s++) P = multiply(P, A);
    return P;
  }

  function signMatrix(g) {
    const A = adjacencyMatrix(g), n = A.length;
    return A.map((row, i) => row.map((_, j) => {
      const a = A[i][j] > 0, b = A[j][i] > 0;
      return a && b ? '±' : a ? '+' : b ? '−' : '0';
    }));
  }

  function incidenceMatrix(g) {
    return g.nodes.map(x => g.edges.map(e => {
      if (e.from === e.to) return e.from === x.i ? '2' : '0'; // přednáška: smyčka = 2 (i orientovaná)
      if (e.from === x.i) return '1';
      if (e.to === x.i) return e.directed ? '-1' : '1';
      return '0';
    }));
  }

  const edgeLen = e => (e.w === null ? 1 : e.w);

  function lengthMatrix(g) {
    const n = g.nodes.length, L = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : INF)));
    for (const e of g.edges) {
      if (e.from === e.to) continue; // podle cvičení: diagonála vždy 0, i se smyčkou
      L[e.from][e.to] = Math.min(L[e.from][e.to], edgeLen(e));
      if (!e.directed) L[e.to][e.from] = Math.min(L[e.to][e.from], edgeLen(e));
    }
    return L;
  }

  function predecessorMatrix(g) {
    const L = lengthMatrix(g);
    return L.map((row, i) => row.map((d, j) => (i !== j && d !== INF ? i : null)));
  }

  // kOrder/kMax: jen pro mezikroky D(k) – prostředníky jsou prvních kMax uzlů v pořadí kOrder
  function floyd(g, kOrder, kMax) {
    const D = lengthMatrix(g).map(r => r.slice());
    const P = predecessorMatrix(g);
    const n = D.length;
    const ks = (kOrder || D.map((_, i) => i)).slice(0, kMax === undefined ? n : kMax);
    for (const k of ks) {
      const Dk = D[k], Pk = P[k];
      for (let i = 0; i < n; i++) {
        const dik = D[i][k];
        if (dik === INF) continue;
        const Di = D[i], Pi = P[i];
        for (let j = 0; j < n; j++) {
          const via = dik + Dk[j];
          if (via < Di[j]) { Di[j] = via; Pi[j] = Pk[j]; }
        }
      }
    }
    // matice délek má smyčky 0, záporná smyčka je ale sama záporný cyklus
    const negativeCycle = D.some((row, i) => row[i] < 0) || g.edges.some(e => e.from === e.to && edgeLen(e) < 0);
    return { D: D, P: P, negativeCycle: negativeCycle };
  }

  function floydPath(fl, i, j) {
    if (fl.D[i][j] === INF) return null;
    if (i === j) return [i];
    const path = [j];
    let cur = j, guard = 0;
    while (cur !== i) {
      cur = fl.P[i][cur];
      if (cur === null || ++guard > fl.D.length + 1) return null;
      path.push(cur);
    }
    return path.reverse();
  }

  // ---------------------------------------------------------------- prohledávání

  function traverse(g, start, kind, order, symmetric) {
    const rank = rankOf(order || makeOrder(g)), inc = incidence(g), n = g.nodes.length;
    const nb = v => {
      let list = inc.out[v].map(o => o.v);
      if (symmetric) list = list.concat(inc.inn[v].map(o => o.v));
      return uniqSorted(list, rank);
    };
    const seen = new Array(n).fill(false), visit = [], treeEdges = [];
    if (kind === 'bfs') {
      const queue = [start]; seen[start] = true;
      while (queue.length) {
        const v = queue.shift(); visit.push(v);
        for (const w of nb(v)) if (!seen[w]) { seen[w] = true; treeEdges.push([v, w]); queue.push(w); }
      }
    } else if (kind === 'dfs-zasobnik') {
      // přednáška TGR04: označit všechny neoznačené sousedy a vložit je do zásobníku, zpracovat vrchol zásobníku
      const stack = [start]; seen[start] = true;
      while (stack.length) {
        const v = stack.pop(); visit.push(v);
        for (const w of nb(v)) if (!seen[w]) { seen[w] = true; treeEdges.push([v, w]); stack.push(w); }
      }
    } else {
      const dfs = v => {
        seen[v] = true; visit.push(v);
        for (const w of nb(v)) if (!seen[w]) { treeEdges.push([v, w]); dfs(w); }
      };
      dfs(start);
    }
    return { visit: visit, treeEdges: treeEdges };
  }

  function treeTraversals(g) {
    if (!g.tree) return null;
    const s = g.tree.slots;
    const at = k => (k < s.length && s[k] !== null && s[k] !== undefined ? s[k] : null);
    const pre = [], ino = [], post = [];
    const walk = k => {
      const v = at(k);
      if (v === null) return;
      pre.push(v); walk(2 * k + 1); ino.push(v); walk(2 * k + 2); post.push(v);
    };
    walk(0);
    const level = [];
    let height = -1, leaves = [];
    for (let k = 0; k < s.length; k++) {
      if (at(k) === null) continue;
      level.push(at(k));
      height = Math.max(height, Math.floor(Math.log2(k + 1)));
      if (at(2 * k + 1) === null && at(2 * k + 2) === null) leaves.push(at(k));
    }
    return { pre: pre, ino: ino, post: post, level: level, height: height, leaves: leaves };
  }

  // ---------------------------------------------------------------- Havel–Hakimi

  function havelHakimi(seq) {
    let cur = seq.slice().sort((a, b) => b - a);
    const steps = [cur.slice()];
    if (cur.some(x => x < 0 || !Number.isInteger(x))) return { ok: false, steps: steps, reason: 'záporné nebo neceločíselné hodnoty' };
    if (cur.reduce((a, b) => a + b, 0) % 2) return { ok: false, steps: steps, reason: 'součet stupňů je lichý' };
    while (cur.length && cur[0] > 0) {
      const d = cur.shift();
      if (d > cur.length) { steps.push(cur.slice()); return { ok: false, steps: steps, reason: 'nejvyšší hodnota ' + d + ' je větší než počet zbylých uzlů' }; }
      for (let k = 0; k < d; k++) cur[k]--;
      if (cur.some(x => x < 0)) { steps.push(cur.slice()); return { ok: false, steps: steps, reason: 'vznikla záporná hodnota' }; }
      cur.sort((a, b) => b - a);
      steps.push(cur.slice());
    }
    return { ok: true, steps: steps };
  }

  // ---------------------------------------------------------------- textový výstup (CLI)

  function edgeText(g, e) {
    const a = g.nodes[e.from].id, b = g.nodes[e.to].id;
    return e.name + ' (' + a + (e.directed ? ' → ' : ' — ') + b + (e.w !== null ? ', ' + fmtNum(e.w) : '') + ')';
  }

  const ids = (g, list) => '{' + list.map(v => g.nodes[v].id).join(', ') + '}';
  const edgeNames = (g, list) => '{' + list.map(e => e.name).join(', ') + '}';

  function propertiesText(g, order) {
    const p = properties(g), out = [];
    const yes = b => (b ? 'ANO' : 'NE');
    order = order || makeOrder(g);
    const rank = rankOf(order), set = list => ids(g, uniqSorted(list, rank));
    out.push('Uzlů n = ' + p.n + ', hran m = ' + p.m + ' (orientovaných ' + p.directedCount + ', neorientovaných ' + p.undirectedCount + ')');
    out.push('a) ohodnocený:  hranově ' + yes(p.weightedEdges > 0) + ' (' + p.weightedEdges + '/' + p.m + '), uzlově ' + yes(p.weightedNodes > 0) + ' (' + p.weightedNodes + '/' + p.n + ')');
    out.push('b) orientovaný: ' + (p.directedCount === 0 ? 'NE' : p.undirectedCount === 0 ? 'ANO' : 'SMÍŠENÝ (obsahuje oba typy hran)'));
    out.push('c) souvislý:    ' + yes(p.connected) + ' – komponent: ' + p.components.length +
      (p.strong ? '; silně souvislý: ' + yes(p.stronglyConnected) + ' (silných komponent: ' + p.strong.length + ')' : ''));
    out.push('d) prostý:      ' + yes(p.simple) + (p.multi.length ? ' – násobné hrany: ' + p.multi.map(l => l.map(e => edgeText(g, e)).join(' + ')).join('; ') : ''));
    out.push('e) jednoduchý:  ' + yes(p.plain) + (p.loops.length ? ' – smyčky: ' + p.loops.map(e => edgeText(g, e)).join(', ') : ''));
    out.push('f) rovinný:     ' + (p.planar.verdict === 'ano' ? 'ANO' : p.planar.verdict === 'ne' ? 'NE' : '?') + ' – ' + p.planar.reason);
    out.push('g) konečný:     ANO');
    out.push('h) úplný:       ' + yes(p.complete) + ' – spojených dvojic uzlů ' + p.pairs + ' z ' + p.needPairs +
      (p.bothWays !== null ? '; každá dvojice oběma směry: ' + yes(p.bothWays) : ''));
    out.push('i) regulární:   ' + (p.regular !== null ? 'ANO (' + p.regular + '-regulární)' : 'NE – stupně ' + p.degreeSet.sort((a, b) => a - b).join(', ')) +
      (p.directedCount ? '; d+ konstantní: ' + yes(p.regularOut) + ', d- konstantní: ' + yes(p.regularIn) : ''));
    out.push('j) bipartitní:  ' + (p.bipartite.ok ? 'ANO – U1 = ' + set(p.bipartite.U1) + ', U2 = ' + set(p.bipartite.U2) : 'NE – ' + p.bipartite.reason));
    const forest = p.plain && p.m === p.n - p.components.length;
    out.push('k) strom:       ' + yes(forest && p.connected) + ' (les: ' + yes(forest) + '; strom = souvislý prostý graf bez kružnic, m = n − 1)');
    out.push('l) eulerovský:  ' + eulerText(g, p));
    out.push('');
    out.push('Izolované uzly: ' + set(p.isolated));
    if (p.directedCount) {
      out.push('Zdroje (d- = 0): ' + set(p.sources));
      out.push('Stoky (d+ = 0):  ' + set(p.sinks));
    }
    out.push('Mosty: ' + edgeNames(g, p.bridges));
    out.push('Artikulace: ' + set(p.articulations));
    out.push('Klikovost ω(G) = ' + p.clique.set.length + (p.clique.exact ? '' : ' (alespoň, nedopočteno)') + ', např. ' + set(p.clique.set));
    out.push('Nezávislost α(G) = ' + p.independent.set.length + (p.independent.exact ? '' : ' (alespoň, nedopočteno)') + ', např. ' + set(p.independent.set));
    const seq = order.map(v => p.degrees.d[v]).sort((a, b) => b - a);
    out.push('Stupňová posloupnost: ' + seq.join(', ') + '  (součet ' + seq.reduce((a, b) => a + b, 0) + ' = 2m)');
    if (p.components.length > 1)
      p.components.forEach((c, k) => out.push('  komponenta ' + (k + 1) + ': ' + set(c)));
    return out.join('\n');
  }

  // podle přednášky: G = (U, H, f), f: H → U²; neorientovaná hrana zapsána jako neuspořádaná dvojice {x, y}
  function formalText(g, order) {
    order = order || makeOrder(g);
    const edges = g.edges.slice().sort((a, b) => a.name.localeCompare(b.name, 'cs', { numeric: true }));
    const id = v => g.nodes[v].id;
    const pair = e => (e.directed ? '(' + id(e.from) + ', ' + id(e.to) + ')' : '{' + id(e.from) + ', ' + id(e.to) + '}');
    const out = [
      'G = (U, H, f)',
      'U = {' + order.map(id).join(', ') + '}',
      'H = {' + edges.map(e => e.name).join(', ') + '}',
      'f: H → U²',
      edges.map(e => 'f(' + e.name + ') = ' + pair(e)).join(', ')
    ];
    if (edges.some(e => e.w !== null)) {
      out.push('', 'hranové ohodnocení d: H → R');
      out.push(edges.filter(e => e.w !== null).map(e => 'd(' + e.name + ') = ' + fmtNum(e.w)).join(', '));
    }
    if (g.nodes.some(x => x.w !== null)) {
      out.push('', 'uzlové ohodnocení k: U → R');
      out.push(order.filter(v => g.nodes[v].w !== null).map(v => 'k(' + id(v) + ') = ' + fmtNum(g.nodes[v].w)).join(', '));
    }
    if (!multiEdges(g).length) {
      out.push('', 'alternativně (graf je prostý): G = (U, H), H ⊆ U²');
      const ordered = e => '(' + id(e.from) + ', ' + id(e.to) + ')';
      const reversed = e => '(' + id(e.to) + ', ' + id(e.from) + ')';
      out.push('H = {' + edges.map(e => (e.directed || e.from === e.to ? ordered(e) : ordered(e) + ', ' + reversed(e))).join(', ') + '}');
      if (edges.some(e => !e.directed)) out.push('(neorientovaná hrana = symetrická relace, proto obě dvojice)');
    }
    if (edges.some(e => !e.directed)) out.push('', '(x, y) = orientovaná hrana z x do y, {x, y} = neorientovaná hrana');
    return out.join('\n');
  }

  function nodeText(g, x, order) {
    const r = nodeInfo(g, x, order), id = g.nodes[x].id;
    return [
      'Uzel ' + id + (g.nodes[x].w !== null ? ' (ohodnocení ' + fmtNum(g.nodes[x].w) + ')' : ''),
      'a) následníci  U+(' + id + ') = ' + ids(g, r.succ),
      'b) předchůdci  U-(' + id + ') = ' + ids(g, r.pred),
      'c) sousedé     U(' + id + ')  = ' + ids(g, r.neigh),
      'd) výstupní okolí H+(' + id + ') = ' + edgeNames(g, r.hOut),
      'e) vstupní okolí  H-(' + id + ') = ' + edgeNames(g, r.hIn),
      'f) okolí          H(' + id + ')  = ' + edgeNames(g, r.h),
      'g) výstupní stupeň d+(' + id + ') = ' + r.dOut,
      'h) vstupní stupeň  d-(' + id + ') = ' + r.dIn,
      'i) stupeň          d(' + id + ')  = ' + r.d,
      '   hrany: ' + r.h.map(e => edgeText(g, e)).join(', ')
    ].join('\n');
  }

  const MATRICES = {
    sousednosti: { title: 'Matice sousednosti A', cols: 'nodes' },
    mocnina: { title: 'Mocnina matice sousednosti A^k', cols: 'nodes' },
    znamenkova: { title: 'Znaménková matice', cols: 'nodes' },
    incidence: { title: 'Matice incidence', cols: 'edges' },
    delek: { title: 'Matice délek (přímé hrany)', cols: 'nodes' },
    predchudcu: { title: 'Matice předchůdců (počáteční)', cols: 'nodes' },
    vzdalenosti: { title: 'Matice vzdáleností (Floyd)', cols: 'nodes' },
    floyd: { title: 'Matice předchůdců po Floydovi', cols: 'nodes' },
    floydk: { title: 'Floyd – mezikrok D(k)', cols: 'nodes' },
    floydpk: { title: 'Floyd – mezikrok předchůdců P(k)', cols: 'nodes' },
    laplace: { title: 'Laplaceova matice (kostry)', cols: 'nodes' }
  };

  // vrací {title, rows, cols, cell(i,j) -> text}; rows/cols v pořadí zobrazení
  function matrix(g, type, order, k) {
    const def = MATRICES[type];
    if (!def) throw new Error('neznámá matice "' + type + '" (možnosti: ' + Object.keys(MATRICES).join(', ') + ')');
    let M, note = '';
    if (type === 'sousednosti') M = adjacencyMatrix(g);
    else if (type === 'mocnina') { k = k || 2; M = matrixPower(g, k); note = 'prvek [i, j] = počet sledů délky ' + k + ' z i do j'; }
    else if (type === 'znamenkova') { M = signMatrix(g); note = '+ hrana i→j, − hrana j→i, ± oběma směry, 0 žádná'; }
    else if (type === 'incidence') { M = incidenceMatrix(g); note = '1 počáteční uzel, -1 koncový uzel (neorientovaná hrana 1 u obou), smyčka 2'; }
    else if (type === 'delek') { M = lengthMatrix(g); note = 'diagonála vždy 0 (i smyčka), bez hrany ∞, hrana bez ohodnocení má délku 1; u násobných hran nejkratší'; }
    else if (type === 'predchudcu') { M = predecessorMatrix(g); note = 'prvek [i, j] = předchůdce j na cestě z i (zatím jen přímé hrany)'; }
    else if (type === 'laplace') { M = laplacian(g); note = 'diagonála = stupeň (bez smyček), mimo = −počet hran mezi uzly; počet koster = det po vyškrtnutí i-tého řádku a sloupce = ' + spanningTreeCount(g).toString(); }
    else if (type === 'floydk' || type === 'floydpk') {
      k = Math.max(0, Math.min(k || 0, order.length));
      const fl = floyd(g, order, k);
      M = type === 'floydk' ? fl.D : fl.P;
      note = 'po ' + k + '. kroku: prostředníky jen {' + order.slice(0, k).map(v => g.nodes[v].id).join(', ') + '} (pořadí uzlů jako v tabulce; k = 0 = počáteční matice)';
    } else {
      const fl = floyd(g);
      M = type === 'vzdalenosti' ? fl.D : fl.P;
      note = fl.negativeCycle ? 'POZOR: graf obsahuje záporný cyklus, výsledky nejsou nejkratší cesty' : (type === 'floyd' ? 'prvek [i, j] = předchůdce j na nejkratší cestě z i' : '');
    }
    const nodeName = v => (v === null || v === undefined ? '-' : g.nodes[v].id);
    const cell = (type === 'predchudcu' || type === 'floyd' || type === 'floydpk') ? (i, j) => nodeName(M[i][j]) : (i, j) => fmtNum(M[i][j]);
    const rows = order.slice();
    const edgeCols = g.edges.map(e => e.i);
    if (order.mode === 'abc') edgeCols.sort((a, b) => g.edges[a].name.localeCompare(g.edges[b].name, 'cs', { numeric: true }));
    const cols = def.cols === 'edges' ? edgeCols : order.slice();
    return {
      title: def.title + (type === 'mocnina' || type === 'floydk' || type === 'floydpk' ? ' (k = ' + k + ')' : ''), note: note,
      rows: rows, cols: cols, colsAre: def.cols,
      rowLabel: v => g.nodes[v].id,
      colLabel: def.cols === 'edges' ? e => g.edges[e].name : v => g.nodes[v].id,
      cell: cell
    };
  }

  function matrixText(mx, rowFilter, colFilter) {
    const rows = rowFilter ? mx.rows.filter(rowFilter) : mx.rows;
    const cols = colFilter ? mx.cols.filter(colFilter) : mx.cols;
    const table = [[''].concat(cols.map(mx.colLabel))].concat(rows.map(r => [mx.rowLabel(r)].concat(cols.map(c => mx.cell(r, c)))));
    const widths = table[0].map((_, k) => Math.max.apply(null, table.map(row => row[k].length)));
    const lines = table.map(row => row.map((t, k) => t.padStart(widths[k])).join(' '));
    return mx.title + (mx.note ? '\n(' + mx.note + ')' : '') + '\n' + lines.join('\n');
  }

  // počty v matici: hodnoty, nezáporné, nulové řádky/sloupce, diagonála; '-' = prázdný prvek, jména uzlů nejsou čísla
  function matrixStats(mx) {
    const val = t => (t === '∞' ? INF : t === '-∞' ? -INF : t === '-' ? null : parseNumber(t));
    const s = { cells: 0, numeric: 0, empty: 0, zero: 0, nonzero: 0, positive: 0, negative: 0, inf: 0, sum: 0,
      values: new Map(), zeroRows: [], zeroCols: [], diag: null };
    const zeroCol = new Map(mx.cols.map(c => [c, true]));
    for (const r of mx.rows) {
      let zeroRow = true;
      for (const c of mx.cols) {
        const t = mx.cell(r, c), v = val(t);
        s.cells++;
        s.values.set(t, (s.values.get(t) || 0) + 1);
        if (v !== 0) { zeroRow = false; zeroCol.set(c, false); }
        if (v === null) { if (t === '-') s.empty++; continue; }
        s.numeric++;
        if (v === 0) s.zero++; else s.nonzero++;
        if (v > 0) s.positive++;
        if (v < 0) s.negative++;
        if (Math.abs(v) === INF) s.inf++; else s.sum += v;
      }
      if (zeroRow) s.zeroRows.push(r);
    }
    s.zeroCols = mx.cols.filter(c => zeroCol.get(c));
    if (mx.colsAre === 'nodes') {
      const d = mx.rows.map(r => mx.cell(r, r));
      const values = new Map();
      let sum = 0, nonzero = 0;
      d.forEach(t => {
        values.set(t, (values.get(t) || 0) + 1);
        const v = val(t);
        if (v !== null && v !== 0) nonzero++;
        if (v !== null && Math.abs(v) !== INF) sum += v;
      });
      s.diag = { cells: d, values: values, sum: sum, nonzero: nonzero };
    }
    return s;
  }

  function matrixStatsText(mx) {
    const s = matrixStats(mx);
    const byValue = m => Array.from(m.entries())
      .sort((a, b) => { const x = parseNumber(a[0]), y = parseNumber(b[0]); return x !== null && y !== null ? x - y : a[0].localeCompare(b[0]); })
      .map(([t, k]) => '"' + t + '" ×' + k).join(', ');
    const out = ['Počty – ' + mx.title + ' (' + mx.rows.length + ' řádků × ' + mx.cols.length + ' sloupců = ' + s.cells + ' prvků)'];
    out.push('  podle hodnoty: ' + byValue(s.values));
    if (s.numeric) {
      out.push('  nulové ' + s.zero + ', nenulové ' + s.nonzero + ', kladné ' + s.positive + ', záporné ' + s.negative);
      out.push('  nezáporné (≥ 0, vč. nul) ' + (s.zero + s.positive) + ', nekladné (≤ 0) ' + (s.zero + s.negative) +
        ', nezáporné nenulové (> 0) ' + s.positive);
      out.push('  součet všech prvků ' + fmtNum(s.sum) + (s.inf ? ' (bez ∞, těch je ' + s.inf + ')' : ''));
    }
    if (s.empty) out.push('  prázdné "-" ' + s.empty);
    out.push('  nulové řádky: ' + s.zeroRows.length + (s.zeroRows.length ? ' – ' + s.zeroRows.map(mx.rowLabel).join(', ') : ''));
    out.push('  nulové sloupce: ' + s.zeroCols.length + (s.zeroCols.length ? ' – ' + s.zeroCols.map(mx.colLabel).join(', ') : ''));
    if (s.diag) {
      out.push('  diagonála: ' + s.diag.cells.join(' '));
      out.push('    podle hodnoty: ' + byValue(s.diag.values) + '; nenulových ' + s.diag.nonzero + ', součet (stopa) ' + fmtNum(s.diag.sum));
    }
    return out.join('\n');
  }

  // sledy délky k z x do y; počet = A^k[x][y], výpis po hranách (násobné hrany = různé sledy)
  function walks(g, x, y, k, limit) {
    limit = limit || 100;
    const inc = incidence(g), found = [];
    const path = [x], edges = [];
    let steps = 0;
    const rec = v => {
      if (found.length >= limit || ++steps > 2000000) return;
      if (edges.length === k) { if (v === y) found.push({ nodes: path.slice(), edges: edges.slice() }); return; }
      for (const o of inc.out[v]) {
        path.push(o.v); edges.push(o.e);
        rec(o.v);
        path.pop(); edges.pop();
      }
    };
    rec(x);
    return { count: matrixPower(g, k)[x][y], list: found, limit: limit };
  }

  function walksText(g, x, y, k) {
    const r = walks(g, x, y, k, 100), id = v => g.nodes[v].id;
    const multi = multiEdges(g).length > 0;
    const out = ['Počet sledů délky ' + k + ' z ' + id(x) + ' do ' + id(y) + ' = ' + r.count + '   (= prvek [' + id(x) + ', ' + id(y) + '] matice A^' + k + ')'];
    if (g.edges.some(e => e.directed) && x !== y) {
      const back = matrixPower(g, k)[y][x];
      if (back !== r.count) out.push('opačným směrem z ' + id(y) + ' do ' + id(x) + ' = ' + back);
    }
    r.list.forEach((w, i) => out.push((i + 1) + '. ' + w.nodes.map(id).join(' → ') + (multi ? '   [' + w.edges.map(e => e.name).join(', ') + ']' : '')));
    if (r.count > r.list.length) out.push('… vypsáno jen prvních ' + r.list.length);
    return out.join('\n');
  }

  const LISTS = {
    incidentni: 'Tabulka incidentních hran',
    sousede: 'Seznam sousedů (následníků)',
    'uzly-hrany': 'Seznam uzlů a hran'
  };

  // vrací {title, pre, head, rows}; rows = pole řádků (texty buněk)
  function list(g, type, order) {
    const inc = incidence(g), rank = rankOf(order), names = es => es.map(e => e.name).join(', ') || '–';
    if (type === 'incidentni') {
      // podle cvičení: vstupující | vystupující | incidentní (všechny)
      return { title: LISTS[type], head: ['uzel', 'vstupující', 'vystupující', 'incidentní'],
        rows: order.map(v => {
          const info = nodeInfo(g, v, order);
          return [g.nodes[v].id, names(info.hIn), names(info.hOut), names(info.h)];
        }) };
    }
    if (type === 'sousede') {
      return { title: LISTS[type], head: ['uzel', 'seznam sousedů (následníků)'],
        rows: order.map(v => {
          const seen = new Set();
          const items = inc.out[v].slice().sort((a, b) => rank[a.v] - rank[b.v])
            .filter(o => !seen.has(o.v) && seen.add(o.v)).map(o => g.nodes[o.v].id);
          return [g.nodes[v].id, (items.join(' → ') + ' ⊣').trim()];
        }) };
    }
    if (type === 'uzly-hrany') {
      const edges = g.edges.slice();
      const mixed = edges.some(e => e.directed) && edges.some(e => !e.directed);
      if (order.mode === 'abc') edges.sort((a, b) => a.name.localeCompare(b.name, 'cs', { numeric: true }));
      return { title: LISTS[type],
        pre: 'Seznam uzlů: ' + order.map(v => g.nodes[v].id).join(' → ') + ' ⊣' +
          '\nSeznam hran: ' + edges.map(e => e.name).join(' → ') + ' ⊣',
        head: ['hrana', 'počáteční uzel', 'koncový uzel', 'délka'].concat(mixed ? ['orientace'] : []),
        rows: edges.map(e => [e.name, g.nodes[e.from].id, g.nodes[e.to].id, e.w === null ? '–' : fmtNum(e.w)]
          .concat(mixed ? [e.directed ? 'orient.' : 'neorient.'] : [])) };
    }
    throw new Error('neznámý seznam "' + type + '" (možnosti: ' + Object.keys(LISTS).join(', ') + ')');
  }

  function listText(g, l) {
    const table = [l.head].concat(l.rows);
    const widths = l.head.map((_, k) => Math.max.apply(null, table.map(row => row[k].length)));
    return l.title + '\n' + (l.pre ? l.pre + '\n' : '') + table.map(row => row.map((t, k) => t.padEnd(widths[k])).join('  ').trimEnd()).join('\n');
  }

  const HELP = [
    'Použití: node graf.js SOUBOR.tg [příkaz] [volby]',
    '  (bez příkazu)                  přehled vlastností grafu',
    '  formalne                       formální zápis G = (U, H, f)',
    '  uzel X                         charakteristiky uzlu X',
    '  matice TYP [K]                 TYP: ' + Object.keys(MATRICES).join(', ') + '  (mocnina K)',
    '  radek TYP X [K]                jen řádek uzlu X',
    '  sloupec TYP X [K]              jen sloupec uzlu X',
    '  prvek TYP X Y [K]              jeden prvek [X, Y]',
    '  pocty TYP [K]                  počty v matici: nezáporné, nulové řádky/sloupce, diagonála ...',
    '  sledy X Y K                    počet (a výpis) sledů délky K z X do Y',
    '  seznam TYP                     TYP: ' + Object.keys(LISTS).join(', '),
    '  bfs X | dfs X                  prohledávání z X (volba --sym ignoruje orientaci)',
    '  cesta X Y                      nejkratší cesta (Floyd)',
    '  strom                          průchody binárním stromem, výška, listy, výraz, pravdivostní tabulka',
    '  cesty X Y                      nejkratší/Moore/nejdelší/nejbezpečnější/nejširší z X do Y + tabulka z X',
    '  vzdalenosti                    excentricity, poloměr, průměr, centrum',
    '  kostry [X]                     počet koster, min. a max. kostra (Kruskal, Prim z X, Borůvka)',
    '  tok [S T]                      maximální tok, minimální řez (Edmonds–Karp)',
    '  cpm                            kritická cesta, T^m, T^p, rezervy',
    'Bez souboru: node graf.js bvs "50,25,41" "25" [--pred|--splice]   (BVS, vložení a odebrání)',
    '             node graf.js cpmtab cinnosti.txt [--nasl]             (CPM z tabulky činností; --nasl = sloupec následujících)',
    '             node graf.js halda 5 3 8 1                           (max/min halda)',
    '  hrany                          seznam všech hran',
    'Bez souboru: node graf.js hh 3 3 2 2 2   (Havel–Hakimi)',
    'Volby: --abc (uzly abecedně), --strom (vynutit binární strom), --nestrom'
  ].join('\n');

  function cli(argv, readFile, print) {
    const flags = new Set(argv.filter(a => a.startsWith('--')));
    const args = argv.filter(a => !a.startsWith('--'));
    if (!args.length || args[0] === 'napoveda' || args[0] === 'help') { print(HELP); return; }
    if (args[0] === 'bvs') { print(bstText(args[1], args[2], flags.has('--pred') ? 'pred' : flags.has('--splice') ? 'splice' : 'succ')); return; }
    if (args[0] === 'halda') { print(heapText(args.slice(1).join(' '))); return; }
    if (args[0] === 'cpmtab') { print(cpmTableText(readFile(args[1]), flags.has('--nasl') ? 'succ' : 'pred')); return; }
    if (args[0] === 'hh') {
      const seq = args.slice(1).join(' ').split(/[\s,]+/).filter(Boolean).map(Number);
      const r = havelHakimi(seq);
      print(r.steps.map(s => '(' + s.join(', ') + ')').join('\n') + '\n' + (r.ok ? 'ANO – je to stupňová posloupnost grafu' : 'NE – ' + r.reason));
      return;
    }
    const g = parse(readFile(args[0]), { tree: flags.has('--strom') ? true : flags.has('--nestrom') ? false : undefined });
    g.warnings.forEach(w => print('Varování: ' + w));
    const order = makeOrder(g, flags.has('--abc') ? 'abc' : 'file');
    const node = id => {
      if (!g.index.has(id)) throw new Error('uzel "' + id + '" neexistuje');
      return g.index.get(id);
    };
    const cmd = args[1], a = args.slice(2);
    const num = s => (s === undefined ? undefined : parseInt(s, 10));
    const edge = name => {
      const e = g.edges.find(h => h.name === name);
      if (!e) throw new Error('hrana "' + name + '" neexistuje');
      return e.i;
    };
    if (!cmd) print(propertiesText(g, order));
    else if (cmd === 'formalne') print(formalText(g, order));
    else if (cmd === 'uzel') print(nodeText(g, node(a[0]), order));
    else if (cmd === 'matice') print(matrixText(matrix(g, a[0], order, num(a[1]))));
    else if (cmd === 'radek' || cmd === 'sloupec') {
      const mx = matrix(g, a[0], order, num(a[2]));
      const x = cmd === 'sloupec' && mx.colsAre === 'edges' ? edge(a[1]) : node(a[1]);
      const blank = new Set(['0', '∞', '-']);
      if (cmd === 'radek') {
        print(matrixText(mx, r => r === x));
        print('nenulové: ' + mx.cols.filter(c => !blank.has(mx.cell(x, c))).map(c => mx.colLabel(c) + '=' + mx.cell(x, c)).join(', '));
      } else {
        print(matrixText(mx, null, c => c === x));
        print('nenulové: ' + mx.rows.filter(r => !blank.has(mx.cell(r, x))).map(r => mx.rowLabel(r) + '=' + mx.cell(r, x)).join(', '));
      }
    }
    else if (cmd === 'prvek') {
      const mx = matrix(g, a[0], order, num(a[3])), x = node(a[1]);
      const y = mx.colsAre === 'edges' ? edge(a[2]) : node(a[2]);
      print(mx.title + ' [' + a[1] + ', ' + a[2] + '] = ' + mx.cell(x, y));
    } else if (cmd === 'pocty') print(matrixStatsText(matrix(g, a[0], order, num(a[1]))));
    else if (cmd === 'sledy') print(walksText(g, node(a[0]), node(a[1]), num(a[2]) || 0));
    else if (cmd === 'seznam') print(listText(g, list(g, a[0], order)));
    else if (cmd === 'bfs' || cmd === 'dfs') {
      const r = traverse(g, node(a[0]), cmd, order, flags.has('--sym'));
      print(cmd.toUpperCase() + ' z ' + a[0] + ': ' + r.visit.map(v => g.nodes[v].id).join(', ') +
        '\nhrany stromu: ' + r.treeEdges.map(([u, v]) => g.nodes[u].id + '-' + g.nodes[v].id).join(', '));
    } else if (cmd === 'cesta') {
      const fl = floyd(g), x = node(a[0]), y = node(a[1]), p = floydPath(fl, x, y);
      print(fl.negativeCycle ? 'Nejkratší cestu nelze určit – graf má záporný cyklus' : p ? 'Délka ' + fmtNum(fl.D[x][y]) + ': ' + p.map(v => g.nodes[v].id).join(' → ') : 'Cesta z ' + a[0] + ' do ' + a[1] + ' neexistuje');
    } else if (cmd === 'strom') {
      print(treeText(g) || 'Graf není zadán jako binární strom (uzly "*" nebo volba --strom)');
    } else if (cmd === 'cesty') {
      print(optimalText(g, node(a[0]), node(a[1]), order));
      const tb = optimalTable(g, node(a[0]), order);
      print('\n' + listText(g, { title: tb.title, pre: tb.pre, head: tb.head, rows: tb.rows }));
    } else if (cmd === 'vzdalenosti') print(metricsText(g, order));
    else if (cmd === 'kostry') print(kostryText(g, a[0] ? node(a[0]) : order[0], order));
    else if (cmd === 'tok') {
      const d = defaultST(g, order);
      print(flowText(g, a[0] ? node(a[0]) : d.s, a[1] ? node(a[1]) : d.t, order));
    } else if (cmd === 'cpm') print(cpmText(g, order));
    else if (cmd === 'hrany') print(g.edges.map(e => edgeText(g, e)).join('\n'));
    else print('Neznámý příkaz "' + cmd + '"\n' + HELP);
  }

  // ================================================================ TEST 2
  // optimální cesty, kostry, toky, CPM, stromy (výrazy), BVS, halda

  const near = (a, b) => a === b || Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
  const nid = (g, v) => g.nodes[v].id;
  const lbl = (g, v) => g.nodes[v].label;

  function eulerText(g, p) {
    if (!g.edges.length) return 'NE – graf nemá hrany';
    const used = g.nodes.filter((_, v) => p.degrees.d[v] > 0).map(x => x.i);
    const comps = components(g).filter(c => c.length > 1 || p.degrees.d[c[0]] > 0);
    if (comps.length > 1) return 'NE – hrany nejsou v jedné komponentě';
    if (p.directedCount === 0) {
      const odd = used.filter(v => p.degrees.d[v] % 2);
      if (!odd.length) return 'ANO – všechny stupně sudé → uzavřený eulerovský tah';
      if (odd.length === 2) return 'NE (uzavřený), ale existuje OTEVŘENÝ eulerovský tah z ' + nid(g, odd[0]) + ' do ' + nid(g, odd[1]) + ' (právě 2 uzly lichého stupně)';
      return 'NE – uzlů lichého stupně: ' + odd.length + ' (' + odd.map(v => nid(g, v)).join(', ') + ')';
    }
    if (p.undirectedCount === 0) {
      const diff = used.map(v => p.degrees.dOut[v] - p.degrees.dIn[v]);
      if (diff.every(x => x === 0)) return 'ANO – všude d+ = d- → uzavřený eulerovský tah';
      const plus = used.filter((v, k) => diff[k] === 1), minus = used.filter((v, k) => diff[k] === -1);
      if (plus.length === 1 && minus.length === 1 && diff.every(x => Math.abs(x) <= 1))
        return 'NE (uzavřený), ale existuje OTEVŘENÝ tah z ' + nid(g, plus[0]) + ' do ' + nid(g, minus[0]);
      return 'NE – uzly s d+ ≠ d-: ' + used.filter((v, k) => diff[k] !== 0).map(v => nid(g, v)).join(', ');
    }
    return '? – smíšený graf, rozhodni ručně';
  }

  // výstupní oblouky; neorientovaná hrana oběma směry; sousedé v pořadí uzlů
  function arcList(g, order) {
    const rank = rankOf(order || makeOrder(g));
    const out = Array.from({ length: g.nodes.length }, () => []);
    for (const e of g.edges) {
      out[e.from].push({ v: e.to, w: edgeLen(e), e: e });
      if (!e.directed && e.from !== e.to) out[e.to].push({ v: e.from, w: edgeLen(e), e: e });
    }
    out.forEach(l => l.sort((a, b) => rank[a.v] - rank[b.v] || a.e.i - b.e.i));
    return out;
  }

  const CRIT = {
    min: { start: 0, join: (d, w) => d + w, better: (a, b) => a < b },
    hops: { start: 0, join: d => d + 1, better: (a, b) => a < b },
    safe: { start: 1, join: (d, w) => d * w, better: (a, b) => a > b },
    wide: { start: INF, join: (d, w) => Math.min(d, w), better: (a, b) => a > b }
  };

  // Dijkstra (min), Moore (hops), nejbezpečnější (safe, součin), nejširší (wide, max-min); cnt = počet optimálních cest
  function labelSetting(g, s, kind, order) {
    order = order || makeOrder(g);
    const crit = CRIT[kind], n = g.nodes.length, rank = rankOf(order), adj = arcList(g, order);
    const d = new Array(n).fill(null), p = new Array(n).fill(null), pe = new Array(n).fill(null);
    const cnt = new Array(n).fill(0), done = new Array(n).fill(false), seq = [];
    d[s] = crit.start; cnt[s] = 1;
    for (;;) {
      let k = -1;
      for (let v = 0; v < n; v++) {
        if (done[v] || d[v] === null) continue;
        if (k < 0 || (!near(d[v], d[k]) && crit.better(d[v], d[k])) || (near(d[v], d[k]) && rank[v] < rank[k])) k = v;
      }
      if (k < 0) break;
      done[k] = true; seq.push(k);
      for (const a of adj[k]) {
        if (done[a.v]) continue;
        const nd = crit.join(d[k], a.w);
        if (d[a.v] === null || (!near(nd, d[a.v]) && crit.better(nd, d[a.v]))) { d[a.v] = nd; p[a.v] = k; pe[a.v] = a.e; cnt[a.v] = cnt[k]; }
        else if (near(nd, d[a.v])) cnt[a.v] += cnt[k];
      }
    }
    return { d: d, p: p, pe: pe, cnt: cnt, seq: seq };
  }

  function bellmanFord(g, s, order) {
    const n = g.nodes.length, adj = arcList(g, order);
    const d = new Array(n).fill(null), p = new Array(n).fill(null), pe = new Array(n).fill(null);
    d[s] = 0;
    for (let it = 0; it < n; it++) {
      let changed = false;
      for (let u = 0; u < n; u++) {
        if (d[u] === null) continue;
        for (const a of adj[u]) {
          const nd = d[u] + a.w;
          if (d[a.v] === null || nd < d[a.v] - 1e-12) { d[a.v] = nd; p[a.v] = u; pe[a.v] = a.e; changed = true; }
        }
      }
      if (!changed) return { d: d, p: p, pe: pe, cnt: null, negativeCycle: false };
    }
    return { d: d, p: p, pe: pe, cnt: null, negativeCycle: true };
  }

  // topologické uspořádání (Kahn); null = graf má cyklus (i neorientovaná hrana = cyklus délky 2)
  function topoOrder(g, order) {
    const n = g.nodes.length, adj = arcList(g, order), rank = rankOf(order || makeOrder(g));
    const indeg = new Array(n).fill(0);
    adj.forEach(l => l.forEach(a => { indeg[a.v]++; }));
    const ready = [], res = [];
    for (let v = 0; v < n; v++) if (!indeg[v]) ready.push(v);
    while (ready.length) {
      ready.sort((a, b) => rank[a] - rank[b]);
      const u = ready.shift(); res.push(u);
      for (const a of adj[u]) if (--indeg[a.v] === 0) ready.push(a.v);
    }
    return res.length === n ? res : null;
  }

  function longestDag(g, s, order) {
    const topo = topoOrder(g, order);
    if (!topo) return null;
    const n = g.nodes.length, adj = arcList(g, order);
    const d = new Array(n).fill(null), p = new Array(n).fill(null), pe = new Array(n).fill(null), cnt = new Array(n).fill(0);
    d[s] = 0; cnt[s] = 1;
    for (const u of topo) {
      if (d[u] === null) continue;
      for (const a of adj[u]) {
        const nd = d[u] + a.w;
        if (d[a.v] === null || (!near(nd, d[a.v]) && nd > d[a.v])) { d[a.v] = nd; p[a.v] = u; pe[a.v] = a.e; cnt[a.v] = cnt[u]; }
        else if (near(nd, d[a.v])) cnt[a.v] += cnt[u];
      }
    }
    return { d: d, p: p, pe: pe, cnt: cnt };
  }

  // nejdelší CESTA (bez opakování uzlů) hrubou silou – pro grafy s cykly
  function longestSimple(g, s, t, order, limit) {
    limit = limit || 3000000;
    const adj = arcList(g, order), used = new Array(g.nodes.length).fill(false);
    let best = null, bestPath = null, count = 0, steps = 0, complete = true;
    const path = [s];
    const rec = (u, len) => {
      if (++steps > limit) { complete = false; return; }
      if (u === t) {
        if (best === null || (!near(len, best) && len > best)) { best = len; bestPath = path.slice(); count = 1; }
        else if (near(len, best)) count++;
        return;
      }
      used[u] = true;
      for (const a of adj[u]) {
        if (used[a.v] || !complete) continue;
        path.push(a.v); rec(a.v, len + a.w); path.pop();
      }
      used[u] = false;
    };
    if (s === t) return { best: 0, path: [s], count: 1, complete: true };
    rec(s, 0);
    return { best: best, path: bestPath, count: count, complete: complete };
  }

  // všechny cesty z hran s šířkou ≥ W mají úzké místo přesně W (W je maximum) → stačí je spočítat
  function countWidest(g, s, t, W, order, limit) {
    limit = limit || 3000000;
    const adj = arcList(g, order), used = new Array(g.nodes.length).fill(false);
    let count = 0, steps = 0, complete = true;
    const rec = u => {
      if (++steps > limit) { complete = false; return; }
      if (u === t) { count++; return; }
      used[u] = true;
      for (const a of adj[u]) if (!used[a.v] && complete && (a.w > W || near(a.w, W))) rec(a.v);
      used[u] = false;
    };
    if (s === t) return { count: 1, complete: true };
    rec(s);
    return { count: count, complete: complete };
  }

  function pathFrom(p, s, t) {
    if (s === t) return [s];
    if (p[t] === null) return null;
    const path = [t];
    let cur = t, guard = 0;
    while (cur !== s) { cur = p[cur]; if (cur === null || ++guard > p.length + 1) return null; path.push(cur); }
    return path.reverse();
  }

  function weightInfo(g) {
    const w = g.edges.map(edgeLen);
    return {
      unweighted: g.edges.every(e => e.w === null),
      negative: w.some(x => x < 0),
      prob: g.edges.length > 0 && w.every(x => x >= 0 && x <= 1),
      directed: g.edges.some(e => e.directed), undirected: g.edges.some(e => !e.directed)
    };
  }

  function optimalText(g, s, t, order) {
    order = order || makeOrder(g);
    const wi = weightInfo(g), id = v => nid(g, v), out = [];
    const route = path => path ? path.map(id).join(' → ') + '   [hran ' + (path.length - 1) + ', uzlů ' + path.length + ']' : 'cesta neexistuje';
    const count = c => (c > 1 ? '   POZOR: optimálních cest je ' + c + ' (vypsána jedna)' : '   (optimální cesta je jediná)');
    out.push('Z ' + id(s) + ' do ' + id(t) + (wi.undirected ? '; neorientovaná hrana jde oběma směry' : '') + (wi.directed ? '; orientovaná jen po směru šipky' : '') +
      (wi.unweighted ? '; graf NEMÁ ohodnocení → každá hrana má délku 1' : ''));
    out.push('délka sledu/cesty = počet hran; v ohodnoceném grafu = součet ohodnocení');
    out.push('');
    if (wi.negative) {
      const bf = bellmanFord(g, s, order);
      if (bf.negativeCycle) out.push('NEJKRATŠÍ: graf má ZÁPORNÝ cyklus dosažitelný z ' + id(s) + ' → nejkratší sled neexistuje' + (wi.undirected ? ' (neorientovaná záporná hrana = záporný cyklus)' : ''));
      else out.push('NEJKRATŠÍ (součet, Bellman–Ford, jsou záporné hrany): ' + (bf.d[t] === null ? '∞' : fmtNum(bf.d[t])) + '\n   ' + route(pathFrom(bf.p, s, t)));
    } else {
      const r = labelSetting(g, s, 'min', order);
      out.push('NEJKRATŠÍ (součet ohodnocení, Dijkstra): ' + (r.d[t] === null ? '∞ (nedosažitelný)' : fmtNum(r.d[t])) + '\n   ' + route(pathFrom(r.p, s, t)) + (r.d[t] !== null ? count(r.cnt[t]) : ''));
    }
    const h = labelSetting(g, s, 'hops', order);
    out.push('NEJMENŠÍ POČET HRAN (Moore / BFS, ohodnocení ignoruje): ' + (h.d[t] === null ? '∞' : h.d[t]) + '\n   ' + route(pathFrom(h.p, s, t)) + (h.d[t] !== null ? count(h.cnt[t]) : ''));
    const dag = longestDag(g, s, order);
    if (dag) out.push('NEJDELŠÍ (součet, graf je acyklický): ' + (dag.d[t] === null ? 'nedosažitelný' : fmtNum(dag.d[t])) + '\n   ' + route(pathFrom(dag.p, s, t)) + (dag.d[t] !== null ? count(dag.cnt[t]) : ''));
    else {
      const ls = longestSimple(g, s, t, order);
      out.push('NEJDELŠÍ: graf má cyklus (' + (wi.undirected ? 'neorientovaná hrana = cyklus' : 'orientovaný cyklus') + ') → podle přednášky nejdelší SLED není definován.' +
        '\n   nejdelší CESTA bez opakování uzlů (hrubou silou' + (ls.complete ? '' : ', NEDOPOČTENO') + '): ' + (ls.best === null ? 'neexistuje' : fmtNum(ls.best)) +
        '\n   ' + route(ls.path) + (ls.best !== null && ls.count > 1 ? '   (takových cest ' + ls.count + ')' : ''));
    }
    const sf = labelSetting(g, s, 'safe', order);
    out.push('NEJBEZPEČNĚJŠÍ (součin ohodnocení, max): ' + (sf.d[t] === null ? 'nedosažitelný' : fmtNum(sf.d[t]) + ' = ' + fmtNum(sf.d[t] * 100) + ' %') +
      (wi.prob ? '' : '   POZOR: ohodnocení nejsou pravděpodobnosti z ⟨0, 1⟩, výsledek je jen formální') +
      '\n   ' + route(pathFrom(sf.p, s, t)) + (sf.d[t] !== null && wi.prob && !g.edges.some(e => edgeLen(e) === 0 || edgeLen(e) === 1) ? count(sf.cnt[t]) : ''));
    const wd = labelSetting(g, s, 'wide', order);
    out.push('NEJŠIRŠÍ (max. z nejmenší hrany na cestě): ' + (wd.d[t] === null ? 'nedosažitelný' : fmtNum(wd.d[t])) + '\n   ' + route(pathFrom(wd.p, s, t)) +
      (wd.d[t] !== null && s !== t ? (() => {
        const cw = countWidest(g, s, t, wd.d[t], order);
        return cw.count > 1 ? '   POZOR: nejširších cest je ' + cw.count + (cw.complete ? '' : '+ (NEDOPOČTENO)') + ' (vypsána jedna; počítají se cesty bez opakování uzlů)' : '   (nejširší cesta je jediná)';
      })() : ''));
    return out.join('\n');
  }

  // tabulka z uzlu s do všech uzlů
  function optimalTable(g, s, order) {
    order = order || makeOrder(g);
    const wi = weightInfo(g), id = v => nid(g, v);
    const mn = wi.negative ? bellmanFord(g, s, order) : labelSetting(g, s, 'min', order);
    const h = labelSetting(g, s, 'hops', order), dag = longestDag(g, s, order);
    const sf = labelSetting(g, s, 'safe', order), wd = labelSetting(g, s, 'wide', order);
    const val = (r, v) => (r.d[v] === null ? '∞' : fmtNum(r.d[v]));
    const pre = (r, v) => (r.p[v] === null ? '-' : id(r.p[v]));
    const head = ['uzel', 'nejkratší', 'předch.', 'hran', 'počet nejkr.', 'Moore (hran)', 'nejdelší' + (dag ? '' : ' (cyklus)'), 'nejbezpečnější', 'předch.', 'nejširší', 'předch.'];
    const rows = order.map(v => {
      const path = pathFrom(mn.p, s, v);
      return [id(v), mn.negativeCycle ? '-∞?' : val(mn, v), pre(mn, v), path ? String(path.length - 1) : '-', mn.cnt ? String(mn.cnt[v]) : '-',
        h.d[v] === null ? '∞' : String(h.d[v]), dag ? (dag.d[v] === null ? '-' : fmtNum(dag.d[v])) : '-',
        sf.d[v] === null ? '0' : fmtNum(sf.d[v]), pre(sf, v), wd.d[v] === null ? '0' : fmtNum(wd.d[v]), pre(wd, v)];
    });
    const parts = [];
    let k = 0;
    while (true) { const lev = order.filter(v => h.d[v] === k); if (!lev.length) break; parts.push('V' + k + ' = {' + lev.map(id).join(', ') + '}'); k++; }
    return { title: 'Z uzlu ' + id(s) + ' do všech uzlů', head: head, rows: rows,
      pre: 'Distanční rozklad (Moore): ' + parts.join(', ') + (order.some(v => h.d[v] === null) ? ', nedosažitelné: {' + order.filter(v => h.d[v] === null).map(id).join(', ') + '}' : '') +
        '\nPořadí, v jakém Dijkstra uzly uzavírá: ' + (mn.seq ? mn.seq.map(id).join(', ') : '(Bellman–Ford)') };
  }

  function metricsText(g, order) {
    order = order || makeOrder(g);
    const n = g.nodes.length, id = v => nid(g, v), out = [];
    const block = (title, dist) => {
      const ecc = order.map(v => Math.max.apply(null, order.filter(u => u !== v).map(u => dist(v, u)).concat([0])));
      const finite = ecc.filter(x => x !== INF);
      const r = Math.min.apply(null, ecc), dmax = Math.max.apply(null, ecc);
      out.push(title);
      out.push('  excentricity: ' + order.map((v, k) => id(v) + '=' + fmtNum(ecc[k])).join(', '));
      out.push('  poloměr = ' + fmtNum(r) + ', průměr = ' + fmtNum(dmax) + (finite.length < ecc.length ? ' (některé uzly nejsou dosažitelné → ∞)' : '') +
        ', centrum = {' + order.filter((v, k) => near(ecc[k], r)).map(id).join(', ') + '}');
    };
    if (n < 2) return 'Graf má méně než 2 uzly.';
    const fl = floyd(g);
    if (fl.negativeCycle) out.push('Vážené vzdálenosti: záporný cyklus – nelze');
    else if (!g.edges.every(e => e.w === null)) block('Podle ohodnocení (Floyd):', (v, u) => fl.D[v][u]);
    const hops = order.map(v => labelSetting(g, v, 'hops', order).d);
    block('Podle počtu hran:', (v, u) => (hops[order.indexOf(v)][u] === null ? INF : hops[order.indexOf(v)][u]));
    out.push('(excentricita e(u) = největší vzdálenost z u; poloměr = min e, průměr = max e, centrum = uzly s e = poloměr; u orientovaných grafů po směru šipek)');
    return out.join('\n');
  }

  // ---------------------------------------------------------------- kostry

  function dsu(n) {
    const parent = Array.from({ length: n }, (_, k) => k);
    const find = a => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
    return { find: find, union: (a, b) => { a = find(a); b = find(b); if (a === b) return false; parent[a] = b; return true; } };
  }

  const cmpEdge = max => (a, b) => (max ? edgeLen(b) - edgeLen(a) : edgeLen(a) - edgeLen(b)) || a.i - b.i;

  function kruskal(g, max) {
    const u = dsu(g.nodes.length), chosen = [];
    let total = 0;
    for (const e of g.edges.filter(e => e.from !== e.to).sort(cmpEdge(max)))
      if (u.union(e.from, e.to)) { chosen.push(e); total += edgeLen(e); }
    return { edges: chosen, total: total, components: g.nodes.length - chosen.length };
  }

  function prim(g, start, max) {
    const inTree = new Array(g.nodes.length).fill(false), chosen = [];
    let total = 0;
    inTree[start] = true;
    const cmp = cmpEdge(max);
    for (;;) {
      let best = null;
      for (const e of g.edges) if (e.from !== e.to && inTree[e.from] !== inTree[e.to] && (!best || cmp(e, best) < 0)) best = e;
      if (!best) break;
      inTree[best.from] = inTree[best.to] = true;
      chosen.push(best); total += edgeLen(best);
    }
    return { edges: chosen, total: total, complete: inTree.every(Boolean) };
  }

  function boruvka(g, max) {
    const n = g.nodes.length, u = dsu(n), rounds = [], cmp = cmpEdge(max);
    let total = 0;
    for (;;) {
      const best = new Map();
      for (const e of g.edges) {
        if (e.from === e.to) continue;
        const a = u.find(e.from), b = u.find(e.to);
        if (a === b) continue;
        for (const c of [a, b]) if (!best.has(c) || cmp(e, best.get(c)) < 0) best.set(c, e);
      }
      if (!best.size) break;
      const added = [];
      for (const e of Array.from(new Set(best.values())).sort((a, b) => a.i - b.i))
        if (u.union(e.from, e.to)) { added.push(e); total += edgeLen(e); }
      rounds.push(added);
    }
    return { rounds: rounds, total: total };
  }

  // determinant celočíselné matice (Bareiss, BigInt – přesně)
  function detBig(M) {
    const n = M.length;
    if (!n) return 1n;
    const A = M.map(r => r.slice());
    let sign = 1n, prev = 1n;
    for (let k = 0; k < n - 1; k++) {
      if (A[k][k] === 0n) {
        let r = k + 1;
        while (r < n && A[r][k] === 0n) r++;
        if (r === n) return 0n;
        [A[k], A[r]] = [A[r], A[k]]; sign = -sign;
      }
      for (let i = k + 1; i < n; i++)
        for (let j = k + 1; j < n; j++) A[i][j] = (A[i][j] * A[k][k] - A[i][k] * A[k][j]) / prev;
      prev = A[k][k];
    }
    return sign * A[n - 1][n - 1];
  }

  // počet koster multigrafu na uzlech 0..n-1 (Laplaceova matice, smyčky se ignorují)
  function treeCountPairs(n, pairs) {
    if (n <= 1) return 1n;
    const L = Array.from({ length: n }, () => new Array(n).fill(0n));
    for (const [a, b] of pairs) {
      if (a === b) continue;
      L[a][a] += 1n; L[b][b] += 1n; L[a][b] -= 1n; L[b][a] -= 1n;
    }
    return detBig(L.slice(1).map(r => r.slice(1)));
  }

  function laplacian(g) {
    const n = g.nodes.length, L = Array.from({ length: n }, () => new Array(n).fill(0));
    for (const e of g.edges) {
      if (e.from === e.to) continue;
      L[e.from][e.from]++; L[e.to][e.to]++; L[e.from][e.to]--; L[e.to][e.from]--;
    }
    return L;
  }

  function spanningTreeCount(g) {
    return treeCountPairs(g.nodes.length, g.edges.map(e => [e.from, e.to]));
  }

  // počet minimálních (maximálních) koster: po skupinách stejné váhy se počítají kostry kontrahovaného multigrafu
  function optimalTreeCount(g, max) {
    const n = g.nodes.length, u = dsu(n);
    const edges = g.edges.filter(e => e.from !== e.to).sort(cmpEdge(max));
    let total = 1n, k = 0;
    while (k < edges.length) {
      let j = k;
      while (j < edges.length && near(edgeLen(edges[j]), edgeLen(edges[k]))) j++;
      const group = edges.slice(k, j).map(e => [u.find(e.from), u.find(e.to)]).filter(([a, b]) => a !== b);
      const local = dsu(n);
      group.forEach(([a, b]) => local.union(a, b));
      const pieces = new Map();
      group.forEach(([a, b]) => { const r = local.find(a); if (!pieces.has(r)) pieces.set(r, []); pieces.get(r).push([a, b]); });
      for (const list of pieces.values()) {
        const ids = Array.from(new Set(list.flat())), map = new Map(ids.map((x, q) => [x, q]));
        total *= treeCountPairs(ids.length, list.map(([a, b]) => [map.get(a), map.get(b)]));
      }
      group.forEach(([a, b]) => u.union(a, b));
      k = j;
    }
    return total;
  }

  function kostryText(g, start, order) {
    order = order || makeOrder(g);
    const id = v => nid(g, v), out = [];
    const et = e => e.name + ' ' + id(e.from) + '–' + id(e.to) + ' (' + fmtNum(edgeLen(e)) + ')';
    const comps = components(g).length;
    const loops = g.edges.filter(e => e.from === e.to).length;
    out.push('Kostra = faktor (všechny uzly), který je stromem → má n − 1 = ' + (g.nodes.length - 1) + ' hran. Orientace hran se ignoruje' + (loops ? ', smyčky (' + loops + ') do kostry nepatří' : '') + '.');
    if (g.edges.every(e => e.w === null)) out.push('Graf nemá ohodnocení → každá hrana váhu 1, každá kostra má cenu n − 1.');
    if (comps > 1) {
      out.push('POZOR: graf NENÍ souvislý (' + comps + ' komponent) → kostra NEEXISTUJE, počet koster = 0. Níže je jen kostrový les (hran n − k = ' + (g.nodes.length - comps) + ').');
      let prod = 1n;
      const per = components(g).map(c => {
        const map = new Map(c.map((v, q) => [v, q]));
        const cnt = treeCountPairs(c.length, g.edges.filter(e => map.has(e.from)).map(e => [map.get(e.from), map.get(e.to)]));
        prod *= cnt;
        return '{' + c.map(id).join(', ') + '}: ' + cnt.toString();
      });
      out.push('Počty koster jednotlivých komponent: ' + per.join('; ') + ' → počet kostrových lesů (součin) = ' + prod.toString());
    }
    out.push('POČET KOSTER (Laplaceova matice, det po vyškrtnutí řádku a sloupce): ' + spanningTreeCount(g).toString());
    for (const max of [false, true]) {
      const k = kruskal(g, max), name = max ? 'MAXIMÁLNÍ' : 'MINIMÁLNÍ';
      out.push('');
      out.push(name + ' kostra' + (comps > 1 ? ' (les)' : '') + ': cena = ' + fmtNum(k.total) + ', hran ' + k.edges.length +
        (comps === 1 ? ', počet ' + (max ? 'maximálních' : 'minimálních') + ' koster = ' + optimalTreeCount(g, max).toString() : ''));
      out.push('  hrany kostry: ' + k.edges.slice().sort((a, b) => a.i - b.i).map(et).join(', '));
      out.push('  Kruskal (pořadí přidání): ' + k.edges.map(et).join(', '));
      const p = prim(g, start, max);
      out.push('  Jarník–Prim ze ' + id(start) + ': ' + p.edges.map(et).join(', ') + (p.complete ? '' : '  (nedosáhl všech uzlů)'));
      const b = boruvka(g, max);
      out.push('  Borůvka: ' + b.rounds.map((r, q) => 'kolo ' + (q + 1) + ': ' + r.map(et).join(', ')).join(' | '));
      const ws = k.edges.map(edgeLen);
      if (ws.length) out.push('  nejlehčí hrana v kostře ' + fmtNum(Math.min.apply(null, ws)) + ', nejtěžší ' + fmtNum(Math.max.apply(null, ws)));
    }
    const ws = g.edges.map(edgeLen), dup = ws.length !== new Set(ws).size;
    if (dup) out.push('\n(některé hrany mají stejné ohodnocení → při shodě rozhoduje pořadí hran v souboru; cena kostry je přesto jednoznačná)');
    return out.join('\n');
  }

  // ---------------------------------------------------------------- toky

  function defaultST(g, order) {
    order = order || makeOrder(g);
    const deg = degrees(g), allDirected = g.edges.length && g.edges.every(e => e.directed);
    let s = null, t = null;
    if (allDirected) {
      const src = order.filter(v => deg.dIn[v] === 0 && deg.dOut[v] > 0), snk = order.filter(v => deg.dOut[v] === 0 && deg.dIn[v] > 0);
      if (src.length === 1) s = src[0];
      if (snk.length === 1) t = snk[0];
    }
    const named = names => { for (const nm of names) if (g.index.has(nm)) return g.index.get(nm); return null; };
    if (s === null) s = named(['s', 'S', 'zdroj']);
    if (t === null) t = named(['t', 'T', 'stok']);
    if (s === null) s = order[0];
    if (t === null) t = order[order.length - 1];
    return { s: s, t: t };
  }

  function maxFlow(g, s, t, order) {
    order = order || makeOrder(g);
    const n = g.nodes.length, rank = rankOf(order);
    const arcs = [], adj = Array.from({ length: n }, () => []);
    const add = (u, v, c, e) => {
      adj[u].push(arcs.length); arcs.push({ u: u, v: v, cap: c, flow: 0, e: e, back: false });
      adj[v].push(arcs.length); arcs.push({ u: v, v: u, cap: 0, flow: 0, e: e, back: true });
    };
    const fwd = new Map(), rev = new Map();
    for (const e of g.edges) {
      if (e.from === e.to) continue;
      fwd.set(e, arcs.length); add(e.from, e.to, edgeLen(e), e);
      if (!e.directed) { rev.set(e, arcs.length); add(e.to, e.from, edgeLen(e), e); }
    }
    adj.forEach(l => l.sort((a, b) => rank[arcs[a].v] - rank[arcs[b].v] || (arcs[a].back - arcs[b].back) || a - b));
    const res = i => arcs[i].cap - arcs[i].flow;
    const paths = [];
    if (s === t) return null;
    for (let guard = 0; guard < 100000; guard++) {
      const prevArc = new Array(n).fill(-1), seen = new Array(n).fill(false), queue = [s];
      seen[s] = true;
      while (queue.length && !seen[t]) {
        const u = queue.shift();
        for (const i of adj[u]) if (res(i) > 1e-12 && !seen[arcs[i].v]) { seen[arcs[i].v] = true; prevArc[arcs[i].v] = i; queue.push(arcs[i].v); }
      }
      if (!seen[t]) break;
      const chain = [];
      for (let v = t; v !== s; v = arcs[prevArc[v]].u) chain.push(prevArc[v]);
      chain.reverse();
      const delta = Math.min.apply(null, chain.map(res));
      chain.forEach(i => { arcs[i].flow += delta; arcs[i ^ 1].flow -= delta; });
      paths.push({ nodes: [s].concat(chain.map(i => arcs[i].v)), back: chain.map(i => arcs[i].back), delta: delta });
    }
    let value = 0;
    for (const i of adj[s]) value += arcs[i].flow;
    const edgeFlow = new Map();
    for (const e of g.edges) {
      if (e.from === e.to) { edgeFlow.set(e, 0); continue; }
      let f = arcs[fwd.get(e)].flow;
      if (!e.directed) f -= arcs[rev.get(e)].flow;
      edgeFlow.set(e, f);
    }
    const reachFrom = (start, forward) => {
      const seen = new Array(n).fill(false), queue = [start];
      seen[start] = true;
      while (queue.length) {
        const u = queue.shift();
        arcs.forEach((a, i) => {
          if (res(i) <= 1e-12) return;
          if (forward && a.u === u && !seen[a.v]) { seen[a.v] = true; queue.push(a.v); }
          if (!forward && a.v === u && !seen[a.u]) { seen[a.u] = true; queue.push(a.u); }
        });
      }
      return seen;
    };
    const S = reachFrom(s, true), toT = reachFrom(t, false);
    const Smax = toT.map(x => !x);
    return { s: s, t: t, value: value, paths: paths, edgeFlow: edgeFlow, S: S, Smax: Smax };
  }

  function cutCapacity(g, inA) {
    let c = 0;
    const edges = [];
    for (const e of g.edges) {
      if (e.from === e.to) continue;
      const a = inA[e.from], b = inA[e.to];
      if ((a && !b) || (!e.directed && !a && b)) { c += edgeLen(e); edges.push(e); }
    }
    return { cap: c, edges: edges };
  }

  function countMinCuts(g, s, t, value) {
    const others = g.nodes.map(x => x.i).filter(v => v !== s && v !== t);
    if (others.length > 20) return null;
    const inA = new Array(g.nodes.length).fill(false);
    inA[s] = true;
    let count = 0;
    for (let mask = 0; mask < (1 << others.length); mask++) {
      others.forEach((v, k) => { inA[v] = !!(mask & (1 << k)); });
      if (near(cutCapacity(g, inA).cap, value)) count++;
    }
    return count;
  }

  function flowText(g, s, t, order) {
    order = order || makeOrder(g);
    const id = v => nid(g, v), out = [];
    if (s === t) return 'Zdroj a stok musí být různé uzly.';
    const r = maxFlow(g, s, t, order), set = mask => '{' + order.filter(v => mask[v]).map(id).join(', ') + '}';
    out.push('Síť: zdroj ' + id(s) + ', stok ' + id(t) + '; kapacita = ohodnocení hrany' + (g.edges.some(e => e.w === null) ? ' (bez ohodnocení = 1)' : '') +
      (g.edges.some(e => !e.directed) ? '; neorientovaná hrana = 2 opačné hrany s plnou kapacitou' : ''));
    const into = g.edges.filter(e => e.directed && e.to === s).length + g.edges.filter(e => e.directed && e.from === t).length;
    if (into) out.push('POZOR: do zdroje vstupují nebo ze stoku vystupují hrany – podle definice sítě by neměly; tok je počítán jako čistý.');
    out.push('');
    out.push('MAXIMÁLNÍ TOK = ' + fmtNum(r.value));
    out.push('');
    out.push('Zlepšující (polo)cesty – Edmonds–Karp (vždy nejkratší podle počtu hran, BFS, sousedé v pořadí uzlů):');
    r.paths.forEach((p, k) => out.push('  ' + (k + 1) + '. ' + p.nodes.map((v, q) => (q ? (p.back[q - 1] ? ' ⇠ ' : ' → ') : '') + id(v)).join('') + '   rezerva δ = ' + fmtNum(p.delta)));
    if (r.paths.some(p => p.back.some(Boolean))) out.push('  (⇠ = hrana použitá proti směru, tok se na ní snižuje)');
    out.push('');
    const rows = g.edges.filter(e => e.from !== e.to);
    const flow = e => r.edgeFlow.get(e);
    const sat = rows.filter(e => near(Math.abs(flow(e)), edgeLen(e))), zero = rows.filter(e => near(flow(e), 0));
    out.push('Tok po hranách (tok / kapacita):');
    rows.forEach(e => {
      const f = flow(e), dirTxt = e.directed ? id(e.from) + '→' + id(e.to) : (f < 0 ? id(e.to) + '→' + id(e.from) : id(e.from) + '→' + id(e.to)) + ' (neorient.)';
      out.push('  ' + e.name + ' ' + dirTxt + '  ' + fmtNum(Math.abs(f)) + ' / ' + fmtNum(edgeLen(e)) + (near(Math.abs(f), edgeLen(e)) ? '  nasycená' : near(f, 0) ? '  nulový tok' : '  rezerva ' + fmtNum(edgeLen(e) - Math.abs(f))));
    });
    out.push('  nasycených hran: ' + sat.length + ', s nulovým tokem: ' + zero.length + ', s kladným tokem: ' + (rows.length - zero.length) + ', nenasycených: ' + (rows.length - sat.length));
    out.push('  POZOR: rozdělení toku po hranách NENÍ jednoznačné (jiný algoritmus/pořadí cest dá jiná čísla). Jednoznačná je jen velikost toku a min. řez.');
    out.push('');
    const cut = cutCapacity(g, r.S);
    out.push('MINIMÁLNÍ ŘEZ: kapacita = ' + fmtNum(cut.cap) + ' (= max. tok, věta o max. toku a min. řezu)');
    out.push('  strana zdroje = ' + set(r.S) + ' (uzly dosažitelné ze zdroje po hranách s rezervou), uzlů ' + r.S.filter(Boolean).length);
    out.push('  strana stoku  = ' + set(r.S.map(x => !x)) + ', uzlů ' + r.S.filter(x => !x).length);
    out.push('  hrany řezu (ze strany zdroje na stranu stoku, počítají se jen tyto): ' + cut.edges.map(e => e.name + ' ' + id(e.from) + (e.directed ? '→' : '–') + id(e.to) + ' (' + fmtNum(edgeLen(e)) + ')').join(', ') + '  → počet hran řezu: ' + cut.edges.length);
    const back = g.edges.filter(e => e.directed && !r.S[e.from] && r.S[e.to]);
    if (back.length) out.push('  hrany ze strany stoku zpět na stranu zdroje (do kapacity řezu se NEPOČÍTAJÍ): ' + back.map(e => e.name).join(', '));
    const same = r.S.every((x, v) => x === r.Smax[v]);
    if (same) out.push('  minimální řez je JEDNOZNAČNÝ');
    else {
      const c2 = cutCapacity(g, r.Smax);
      out.push('  minimální řez NENÍ jednoznačný – jiný: strana zdroje = ' + set(r.Smax) + ', hrany ' + c2.edges.map(e => e.name + ' ' + id(e.from) + (e.directed ? '→' : '–') + id(e.to)).join(', '));
    }
    const mc = countMinCuts(g, s, t, r.value);
    out.push('  počet minimálních řezů (rozkladů uzlů se zdrojem a stokem na různých stranách): ' + (mc === null ? 'nepočítáno (moc uzlů)' : mc));
    out.push('Počet VŠECH řezů (rozkladů uzlů, zdroj a stok na různých stranách) = 2^(n−2) = ' + (2n ** BigInt(Math.max(0, g.nodes.length - 2))).toString());
    const outS = g.edges.filter(e => e.from === s || (!e.directed && e.to === s)).reduce((a, e) => a + edgeLen(e), 0);
    const inT = g.edges.filter(e => e.to === t || (!e.directed && e.from === t)).reduce((a, e) => a + edgeLen(e), 0);
    out.push('Kontrola: součet kapacit ze zdroje ' + fmtNum(outS) + ', do stoku ' + fmtNum(inT) + ' (horní odhady toku)');
    return out.join('\n');
  }

  // ---------------------------------------------------------------- CPM

  function cpm(g, order) {
    order = order || makeOrder(g);
    if (g.edges.some(e => !e.directed)) return { error: 'CPM vyžaduje orientovaný graf (hrany = činnosti), tento má neorientované hrany.' };
    const topo = topoOrder(g, order);
    if (!topo) return { error: 'graf obsahuje cyklus – síťový graf musí být acyklický.' };
    const n = g.nodes.length, Tm = new Array(n).fill(0), Tp = new Array(n).fill(INF);
    const outE = Array.from({ length: n }, () => []), inE = Array.from({ length: n }, () => []);
    g.edges.forEach(e => { outE[e.from].push(e); inE[e.to].push(e); });
    for (const v of topo) for (const e of inE[v]) Tm[v] = Math.max(Tm[v], Tm[e.from] + edgeLen(e));
    const L = Math.max.apply(null, Tm.concat([0]));
    for (const v of topo.slice().reverse()) {
      if (!outE[v].length) Tp[v] = L;
      for (const e of outE[v]) Tp[v] = Math.min(Tp[v], Tp[e.to] - edgeLen(e));
    }
    const R = new Map();
    g.edges.forEach(e => {
      const t = edgeLen(e);
      R.set(e, { rc: Tp[e.to] - Tm[e.from] - t, rv: Tm[e.to] - Tm[e.from] - t, rn: Math.max(0, Tm[e.to] - Tp[e.from] - t) });
    });
    const crit = g.edges.filter(e => near(R.get(e).rc, 0));
    const starts = order.filter(v => !inE[v].length && outE[v].length), ends = order.filter(v => !outE[v].length && inE[v].length);
    const paths = [];
    let pathCount = 0;
    const walk = (v, path) => {
      if (!outE[v].length) { if (near(Tm[v], L)) { pathCount++; if (paths.length < 50) paths.push(path.slice()); } return; }
      for (const e of outE[v]) if (near(R.get(e).rc, 0)) { path.push(e.to); walk(e.to, path); path.pop(); }
    };
    starts.filter(v => near(Tp[v], 0)).forEach(v => walk(v, [v]));
    return { Tm: Tm, Tp: Tp, L: L, R: R, crit: crit, paths: paths, pathCount: pathCount, starts: starts, ends: ends, topo: topo };
  }

  function cpmText(g, order) {
    order = order || makeOrder(g);
    const c = cpm(g, order), id = v => nid(g, v);
    if (c.error) return 'CPM: ' + c.error;
    const out = [];
    out.push('Síťový graf: hrany = činnosti (doba = ohodnocení), uzly = události. Začátky: {' + c.starts.map(id).join(', ') + '}, konce: {' + c.ends.map(id).join(', ') + '}' +
      (c.starts.length > 1 || c.ends.length > 1 ? '  POZOR: víc začátků/konců (přednáška: právě jeden, doplnit fiktivní činnosti)' : ''));
    out.push('DÉLKA PROJEKTU (T^m konce = nejdelší cesta) = ' + fmtNum(c.L));
    out.push('KRITICKÁ CESTA' + (c.pathCount > 1 ? ' (je jich ' + c.pathCount + '!)' : '') + ': ' + c.paths.map(p => p.map(id).join(' → ')).join('  |  '));
    out.push('kritické činnosti (Rc = 0): ' + c.crit.map(e => e.name + ' ' + id(e.from) + '→' + id(e.to)).join(', ') + '  → počet ' + c.crit.length);
    const cn = order.filter(v => near(c.Tm[v], c.Tp[v]));
    out.push('kritické uzly (T^m = T^p): {' + cn.map(id).join(', ') + '} → počet ' + cn.length);
    out.push('');
    out.push('Uzly: T^m = nejdříve možný termín (max), T^p = nejpozději přípustný termín (min)');
    order.forEach(v => out.push('  ' + id(v) + ': T^m = ' + fmtNum(c.Tm[v]) + ', T^p = ' + fmtNum(c.Tp[v]) + ', rezerva uzlu ' + fmtNum(c.Tp[v] - c.Tm[v])));
    out.push('');
    out.push('Činnosti: Rc = Tj^p − Ti^m − t (celková), Rv = Tj^m − Ti^m − t (volná), Rn = max(0, Tj^m − Ti^p − t) (nezávislá)');
    g.edges.forEach(e => {
      const r = c.R.get(e);
      out.push('  ' + e.name + ' ' + id(e.from) + '→' + id(e.to) + ' t = ' + fmtNum(edgeLen(e)) + ':  Rc = ' + fmtNum(r.rc) + ', Rv = ' + fmtNum(r.rv) + ', Rn = ' + fmtNum(r.rn) +
        '   (ZM ' + fmtNum(c.Tm[e.from]) + ', KM ' + fmtNum(c.Tm[e.from] + edgeLen(e)) + ', ZP ' + fmtNum(c.Tp[e.to] - edgeLen(e)) + ', KP ' + fmtNum(c.Tp[e.to]) + ')' + (near(r.rc, 0) ? '  KRITICKÁ' : ''));
    });
    const sum = k => g.edges.reduce((a, e) => a + c.R.get(e)[k], 0);
    out.push('  součty rezerv: Rc ' + fmtNum(sum('rc')) + ', Rv ' + fmtNum(sum('rv')) + ', Rn ' + fmtNum(sum('rn')) +
      '; činností s Rc > 0: ' + g.edges.filter(e => !near(c.R.get(e).rc, 0)).length + ', s Rv > 0: ' + g.edges.filter(e => c.R.get(e).rv > 1e-9).length);
    out.push('  (ZM/KM = začátek/konec nejdříve možný, ZP/KP = nejpozději přípustný – jen pomocné)');
    return out.join('\n');
  }

  // CPM z tabulky činností (cv. 4, úlohy 2 a 3). Řádek: název, [popis], vazby, trvání (poslední číslo).
  // Vazby = tokeny, které jsou názvem jiné činnosti; popis bez takových tokenů se ignoruje.
  function cpmTableText(text, mode) {
    const rows = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(l => l && !/^(činnost|cinnost)\b/i.test(l))
      .map(l => l.split(/[\s,;|\t]+/).filter(Boolean)).filter(t => t.length >= 2);
    if (!rows.length) return 'Vlož tabulku: na řádek  název  [popis]  předchůdci/následníci  trvání   (např. "46 14, 24 1")';
    const names = rows.map(t => t[0]), idx = new Map(names.map((n, i) => [n, i]));
    if (idx.size !== names.length) return 'CPM: názvy činností se opakují';
    const n = names.length, dur = [], rel = [], warn = [];
    rows.forEach((t, i) => {
      const d = Number(t[t.length - 1].replace(',', '.'));
      if (!isFinite(d)) warn.push('řádek "' + t.join(' ') + '": poslední hodnota není trvání');
      dur.push(isFinite(d) ? d : 0);
      rel.push(t.slice(1, -1).filter(x => idx.has(x) && x !== t[0]).map(x => idx.get(x)));
    });
    const pred = Array.from({ length: n }, () => []), succ = Array.from({ length: n }, () => []);
    rel.forEach((r, i) => r.forEach(j => {
      const [a, b] = mode === 'succ' ? [i, j] : [j, i];
      if (!succ[a].includes(b)) { succ[a].push(b); pred[b].push(a); }
    }));
    const indeg = pred.map(p => p.length), topo = [], q = names.map((_, i) => i).filter(i => !indeg[i]);
    while (q.length) { const v = q.shift(); topo.push(v); succ[v].forEach(w => { if (!--indeg[w]) q.push(w); }); }
    if (topo.length < n) return 'CPM: vazby tvoří cyklus – zkontroluj, jestli je sloupec předchůdci nebo následníci';
    const ES = new Array(n).fill(0), EF = new Array(n).fill(0), LS = new Array(n), LF = new Array(n);
    topo.forEach(v => { ES[v] = Math.max(0, ...pred[v].map(p => EF[p])); EF[v] = ES[v] + dur[v]; });
    const L = Math.max(0, ...EF);
    topo.slice().reverse().forEach(v => { LF[v] = succ[v].length ? Math.min(...succ[v].map(s => LS[s])) : L; LS[v] = LF[v] - dur[v]; });
    const Rc = i => LS[i] - ES[i];
    const nextES = i => (succ[i].length ? Math.min(...succ[i].map(s => ES[s])) : L);
    const prevLF = i => (pred[i].length ? Math.max(...pred[i].map(p => LF[p])) : 0);
    const Rv = i => nextES(i) - EF[i];
    const Rn = i => Math.max(0, nextES(i) - prevLF(i) - dur[i]);
    const paths = [];
    let pathCount = 0;
    const walk = (v, path) => {
      if (!succ[v].length) { if (near(EF[v], L)) { pathCount++; if (paths.length < 50) paths.push(path.slice()); } return; }
      succ[v].filter(s => near(Rc(s), 0) && near(ES[s], EF[v])).forEach(s => { path.push(s); walk(s, path); path.pop(); });
    };
    names.forEach((_, i) => { if (!pred[i].length && near(Rc(i), 0)) walk(i, [i]); });
    const crit = names.map((_, i) => i).filter(i => near(Rc(i), 0));
    const out = warn.map(w => 'Varování: ' + w);
    out.push('Načteno ' + n + ' činností (sloupec vazeb = ' + (mode === 'succ' ? 'NÁSLEDUJÍCÍ' : 'PŘEDCHÁZEJÍCÍ') + '). Zkontroluj vazby:');
    names.forEach((nm, i) => out.push('  ' + nm + ' (t = ' + fmtNum(dur[i]) + ')   předchůdci: ' + (pred[i].map(j => names[j]).join(', ') || '—') +
      '   následníci: ' + (succ[i].map(j => names[j]).join(', ') || '—')));
    out.push('');
    out.push('DÉLKA PROJEKTU = ' + fmtNum(L));
    out.push('KRITICKÁ CESTA' + (pathCount > 1 ? ' (je jich ' + pathCount + '!)' : '') + ': ' + paths.map(p => p.map(i => names[i]).join(' → ')).join('  |  '));
    out.push('kritické činnosti (Rc = 0): ' + crit.map(i => names[i]).join(', ') + '  → počet ' + crit.length);
    out.push('začínají hned (bez předchůdců): ' + names.filter((_, i) => !pred[i].length).join(', ') +
      ';  končí projekt (bez následníků): ' + names.filter((_, i) => !succ[i].length).join(', '));
    out.push('');
    out.push('Činnost: ZM = T^m začátku, KM, ZP, KP = T^p konce;  Rc = KP − ZM − t,  Rv = min ZM následníků − KM,  Rn = max(0, min ZM násl. − max KP předch. − t)');
    names.forEach((nm, i) => out.push('  ' + nm + ' t = ' + fmtNum(dur[i]) + ':  ZM ' + fmtNum(ES[i]) + ', KM ' + fmtNum(EF[i]) + ', ZP ' + fmtNum(LS[i]) + ', KP ' + fmtNum(LF[i]) +
      '   Rc = ' + fmtNum(Rc(i)) + ', Rv = ' + fmtNum(Rv(i)) + ', Rn = ' + fmtNum(Rn(i)) + (near(Rc(i), 0) ? '  KRITICKÁ' : '')));
    const all = names.map((_, i) => i), sum = f => all.reduce((a, i) => a + f(i), 0);
    out.push('  součty rezerv: Rc ' + fmtNum(sum(Rc)) + ', Rv ' + fmtNum(sum(Rv)) + ', Rn ' + fmtNum(sum(Rn)) +
      '; činností s Rc > 0: ' + all.filter(i => !near(Rc(i), 0)).length + ', s Rv > 0: ' + all.filter(i => Rv(i) > 1e-9).length);
    out.push('  (Počítáno na činnostech = uzlový graf. Rc a Rv odpovídají hranovému síťovému grafu; Rn se může lišit,');
    out.push('   pokud cvičící v hranovém grafu použije fiktivní činnosti – pak zadej hranový graf jako .tg a použij CPM nahoře.)');
    return out.join('\n');
  }

  // ---------------------------------------------------------------- binární strom, výraz

  const LOGIC2 = {
    'and': (a, b) => a && b, '&': (a, b) => a && b, '&&': (a, b) => a && b, '∧': (a, b) => a && b,
    'or': (a, b) => a || b, '|': (a, b) => a || b, '||': (a, b) => a || b, '∨': (a, b) => a || b,
    '=>': (a, b) => !a || b, '->': (a, b) => !a || b, '→': (a, b) => !a || b, 'implies': (a, b) => !a || b,
    '<=>': (a, b) => a === b, '<->': (a, b) => a === b, '↔': (a, b) => a === b, '⇔': (a, b) => a === b, 'eq': (a, b) => a === b,
    'xor': (a, b) => a !== b, '⊕': (a, b) => a !== b, 'nand': (a, b) => !(a && b), 'nor': (a, b) => !(a || b)
  };
  const LOGIC1 = { 'not': a => !a, '!': a => !a, '¬': a => !a, '~': a => !a, 'neg': a => !a };
  const ARITH2 = { '+': (a, b) => a + b, '-': (a, b) => a - b, '−': (a, b) => a - b, 'x': (a, b) => a * b, '×': (a, b) => a * b, '·': (a, b) => a * b,
    '/': (a, b) => a / b, ':': (a, b) => a / b, '^': (a, b) => Math.pow(a, b), 'mod': (a, b) => a % b };
  const CONST = { '0': false, '1': true, 'true': true, 'false': false, 'T': true, 'F': false };

  function treeText(g) {
    const t = treeTraversals(g);
    if (!t) return null;
    const s = g.tree.slots, at = k => (k < s.length && s[k] !== null && s[k] !== undefined ? s[k] : null);
    const L = v => lbl(g, v), out = [];
    const list = l => l.map(L).join(', ');
    out.push('preorder (kořen, L, P):  ' + list(t.pre));
    out.push('inorder (L, kořen, P):   ' + list(t.ino));
    out.push('postorder (L, P, kořen): ' + list(t.post));
    out.push('level-order (po patrech): ' + list(t.level));
    const kids = k => [at(2 * k + 1), at(2 * k + 2)].filter(x => x !== null).length;
    const real = []; for (let k = 0; k < s.length; k++) if (at(k) !== null) real.push(k);
    const perLevel = [];
    real.forEach(k => { const h = Math.floor(Math.log2(k + 1)); perLevel[h] = (perLevel[h] || 0) + 1; });
    const one = real.filter(k => kids(k) === 1).length, two = real.filter(k => kids(k) === 2).length;
    out.push('');
    out.push('uzlů ' + real.length + ', listů ' + t.leaves.length + ' (' + list(t.leaves) + '), vnitřních uzlů ' + (real.length - t.leaves.length) +
      ', hran ' + (real.length - 1));
    out.push('výška stromu = ' + t.height + ' (kořen má výšku 0; přednáška) → počet úrovní/pater = ' + (t.height + 1));
    out.push('uzlů na patrech: ' + perLevel.map((c, h) => h + ': ' + (c || 0)).join(', '));
    out.push('uzly s 1 potomkem: ' + one + ', se 2 potomky: ' + two + ', bez potomků (listy): ' + t.leaves.length);
    const counts = new Map();
    real.forEach(k => { const x = L(at(k)); counts.set(x, (counts.get(x) || 0) + 1); });
    out.push('výskyty popisků: ' + Array.from(counts.entries()).map(([x, c]) => x + ' ×' + c).join(', '));
    const leafOnly = real.filter(k => !kids(k)).map(k => L(at(k)));
    const ops = real.filter(k => kids(k)).map(k => L(at(k)));
    const isLogic = ops.length && ops.every(o => LOGIC2[o.toLowerCase()] || LOGIC1[o.toLowerCase()]);
    const isArith = ops.length && ops.every(o => ARITH2[o]) && leafOnly.every(x => parseNumber(x) !== null);
    const known = o => LOGIC2[o.toLowerCase()] || LOGIC1[o.toLowerCase()] || ARITH2[o];
    if (ops.length && ops.every(known)) {
      out.push('');
      out.push('VÝRAZ (vnitřní uzly = operátory, listy = operandy; uzel s jedním potomkem = unární operátor):');
      const infix = k => {
        const v = at(k), l = at(2 * k + 1), r = at(2 * k + 2);
        if (l === null && r === null) return L(v);
        if (l === null || r === null) return L(v) + ' ' + wrap(l === null ? 2 * k + 2 : 2 * k + 1);
        return wrap(2 * k + 1) + ' ' + L(v) + ' ' + wrap(2 * k + 2);
      };
      const wrap = k => (kids(k) === 2 ? '(' + infix(k) + ')' : infix(k));
      out.push('  prefixový zápis (= preorder):   ' + t.pre.map(L).join(' '));
      out.push('  infixový zápis (se závorkami):  ' + infix(0));
      out.push('  postfixový zápis (= postorder): ' + t.post.map(L).join(' '));
      out.push('  operátorů ' + ops.length + ', operandů (listů) ' + leafOnly.length + ', různých proměnných ' + new Set(leafOnly.filter(x => parseNumber(x) === null && !(x in CONST))).size);
      if (isLogic) {
        const vars = Array.from(new Set(leafOnly.filter(x => !(x in CONST)))).sort();
        const ev = (k, env) => {
          const v = at(k), l = at(2 * k + 1), r = at(2 * k + 2), op = L(v).toLowerCase();
          if (l === null && r === null) return L(v) in CONST ? CONST[L(v)] : env[L(v)];
          if (l === null || r === null) return LOGIC1[op](ev(l === null ? 2 * k + 2 : 2 * k + 1, env));
          return LOGIC2[op](ev(2 * k + 1, env), ev(2 * k + 2, env));
        };
        if (vars.length <= 12) {
          const rows = [];
          let ones = 0;
          for (let m = 0; m < (1 << vars.length); m++) {
            const env = {};
            vars.forEach((x, q) => { env[x] = !!(m & (1 << (vars.length - 1 - q))); });
            const val = ev(0, env);
            if (val) ones++;
            rows.push(vars.map(x => (env[x] ? 1 : 0)).join(' ') + ' | ' + (val ? 1 : 0));
          }
          out.push('  pravdivostní tabulka (' + vars.join(' ') + ' | výsledek):');
          rows.forEach(r => out.push('    ' + r));
          out.push('  pravdivých řádků: ' + ones + ' z ' + rows.length + ', nepravdivých ' + (rows.length - ones) + ' → ' +
            (ones === rows.length ? 'TAUTOLOGIE' : ones === 0 ? 'KONTRADIKCE (nesplnitelná)' : 'splnitelná, není tautologie'));
        }
      } else if (isArith) {
        const ev = k => {
          const v = at(k), l = at(2 * k + 1), r = at(2 * k + 2);
          if (l === null && r === null) return parseNumber(L(v));
          if (l === null || r === null) return -ev(l === null ? 2 * k + 2 : 2 * k + 1);
          return ARITH2[L(v)](ev(2 * k + 1), ev(2 * k + 2));
        };
        out.push('  hodnota výrazu = ' + fmtNum(ev(0)));
      }
    }
    return out.join('\n');
  }

  // ---------------------------------------------------------------- binární vyhledávací strom, halda

  function bstBuild(values, removals, mode) {
    let root = null;
    const notes = [];
    const insert = k => {
      if (!root) { root = { k: k, l: null, r: null }; return; }
      let c = root;
      for (;;) {
        if (k === c.k) { notes.push(k + ' už ve stromu je – vložení ignorováno'); return; }
        const side = k < c.k ? 'l' : 'r';
        if (!c[side]) { c[side] = { k: k, l: null, r: null }; return; }
        c = c[side];
      }
    };
    const remove = k => {
      let parent = null, side = null, c = root;
      while (c && c.k !== k) { parent = c; side = k < c.k ? 'l' : 'r'; c = c[side]; }
      if (!c) { notes.push(k + ' ve stromu není – nelze odebrat'); return; }
      const setLink = x => { if (!parent) root = x; else parent[side] = x; };
      if (!c.l && !c.r) { setLink(null); return; }
      if (mode === 'splice' && (!c.l || !c.r)) { setLink(c.l || c.r); return; }
      const useSucc = mode === 'pred' ? !c.l : !!c.r;
      // náhradník: nejlevější uzel pravého podstromu (následník) / nejpravější uzel levého (předchůdce)
      let pp = c, ps = useSucc ? 'r' : 'l', x = c[ps];
      const inner = useSucc ? 'l' : 'r';
      while (x[inner]) { pp = x; ps = inner; x = x[inner]; }
      pp[ps] = x[useSucc ? 'r' : 'l'];
      c.k = x.k;
    };
    values.forEach(insert);
    removals.forEach(remove);
    return { root: root, notes: notes };
  }

  function bstInfo(root) {
    const slots = [], pre = [], ino = [], post = [], level = [], leaves = [];
    let height = -1, count = 0;
    const walk = (x, k, d) => {
      if (!x) return;
      count++; height = Math.max(height, d);
      slots[k] = x.k; pre.push(x.k);
      walk(x.l, 2 * k + 1, d + 1); ino.push(x.k); walk(x.r, 2 * k + 2, d + 1); post.push(x.k);
      if (!x.l && !x.r) leaves.push(x.k);
    };
    walk(root, 0, 0);
    for (let k = 0; k < slots.length; k++) if (slots[k] !== undefined) level.push(slots[k]);
    const filled = Array.from({ length: slots.length }, (_, k) => (slots[k] === undefined ? '*' : String(slots[k])));
    return { slots: filled, pre: pre, ino: ino, post: post, level: level, leaves: leaves, height: height, count: count };
  }

  function bstText(valuesText, removeText, mode) {
    const nums = t => String(t || '').split(/[\s,;]+/).filter(Boolean).map(x => (parseNumber(x) !== null ? parseNumber(x) : x));
    const values = nums(valuesText), dels = nums(removeText), out = [];
    const MODES = { succ: 'náhrada následníkem (nejlevější v pravém podstromu)', pred: 'náhrada předchůdcem (nejpravější v levém podstromu)',
      splice: 'uzel s 1 potomkem nahradí potomek, se 2 potomky následník' };
    const show = (title, r) => {
      const i = bstInfo(r.root);
      out.push(title);
      out.push('  level-order: ' + i.level.join(', '));
      out.push('  preorder:    ' + i.pre.join(', '));
      out.push('  inorder:     ' + i.ino.join(', ') + '   (vždy seřazené)');
      out.push('  postorder:   ' + i.post.join(', '));
      out.push('  uzlů ' + i.count + ', listů ' + i.leaves.length + ' (' + i.leaves.join(', ') + '), výška ' + i.height + ' (kořen 0), pater ' + (i.height + 1) + ', kořen ' + (r.root ? r.root.k : '-'));
      out.push('  pole po patrech (* = prázdné místo): ' + i.slots.join(' '));
      r.notes.forEach(nt => out.push('  pozn.: ' + nt));
      return i;
    };
    const built = bstBuild(values, [], mode);
    show('BVS po vložení ' + values.join(', ') + ':', built);
    if (dels.length) {
      out.push('');
      const main = bstBuild(values, dels, mode), mi = show('Po odebrání ' + dels.join(', ') + ' – ' + MODES[mode] + ':', main);
      const others = Object.keys(MODES).filter(m => m !== mode).map(m => ({ m: m, i: bstInfo(bstBuild(values, dels, m).root) }))
        .filter(o => o.i.pre.join() !== mi.pre.join());
      others.forEach(o => out.push('  POZOR: varianta „' + MODES[o.m] + '“ dá jiný strom: preorder ' + o.i.pre.join(', ') + ', level-order ' + o.i.level.join(', ') + ', výška ' + o.i.height));
      out.push('  .tg pro načtení (varianta výše): ' + mi.slots.map(x => 'u ' + x + ';').join(' '));
    } else out.push('  .tg pro načtení: ' + bstInfo(built.root).slots.map(x => 'u ' + x + ';').join(' '));
    return out.join('\n');
  }

  function heapText(valuesText) {
    const values = String(valuesText || '').split(/[\s,;]+/).filter(Boolean).map(x => (parseNumber(x) !== null ? parseNumber(x) : x));
    const out = [];
    for (const max of [true, false]) {
      const h = [];
      let swaps = 0;
      const higher = (a, b) => (max ? a > b : a < b);
      values.forEach(x => {
        h.push(x);
        let k = h.length - 1;
        while (k > 0 && higher(h[k], h[(k - 1) >> 1])) { [h[k], h[(k - 1) >> 1]] = [h[(k - 1) >> 1], h[k]]; k = (k - 1) >> 1; swaps++; }
      });
      const removed = h.slice(), sorted = [];
      while (removed.length) {
        sorted.push(removed[0]);
        const last = removed.pop();
        if (!removed.length) break;
        removed[0] = last;
        let k = 0;
        for (;;) {
          const l = 2 * k + 1, r = 2 * k + 2;
          if (l >= removed.length) break;
          const c = r < removed.length && higher(removed[r], removed[l]) ? r : l;
          if (!higher(removed[c], removed[k])) break;
          [removed[k], removed[c]] = [removed[c], removed[k]]; k = c;
        }
      }
      out.push((max ? 'MAX-halda' : 'MIN-halda') + ' (postupné vkládání, probublávání nahoru): ' + h.join(', ') + '   (výměn ' + swaps + ')');
      out.push('  postupné odebírání kořene (heapsort): ' + sorted.join(', '));
    }
    out.push('(index kořene 0, potomci 2i+1 a 2i+2, rodič (i−1) div 2)');
    return out.join('\n');
  }

  const Graf = {
    parse, makeOrder, nodeInfo, degrees, properties, components, strongComponents, multiEdges,
    bipartite, planarity, bridgesAndArticulations, adjacencyMatrix, matrixPower, signMatrix,
    incidenceMatrix, lengthMatrix, predecessorMatrix, floyd, floydPath, traverse, treeTraversals,
    havelHakimi, matrix, matrixText, matrixStats, matrixStatsText, walks, walksText, list,
    labelSetting, bellmanFord, longestDag, longestSimple, topoOrder, optimalText, optimalTable, metricsText,
    kruskal, prim, boruvka, spanningTreeCount, optimalTreeCount, laplacian, kostryText,
    defaultST, maxFlow, flowText, cpm, cpmText, cpmTableText, treeText, bstText, heapText, listText, propertiesText, formalText, nodeText, edgeText, fmtNum,
    MATRICES, LISTS, cli
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = Graf;
  else root.Graf = Graf;

  if (typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module) {
    const fs = require('fs');
    try {
      cli(process.argv.slice(2), f => fs.readFileSync(f, 'utf8'), s => console.log(s));
    } catch (err) {
      console.error('Chyba: ' + err.message);
      process.exit(1);
    }
  }
})(typeof window !== 'undefined' ? window : this);
