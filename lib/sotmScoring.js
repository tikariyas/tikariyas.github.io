export const SOTM_ROUNDS = [1, 2, 3, 4, 5, 6];

export function normSotmRound(r) {
  const n = parseInt(r, 10);
  return n >= 1 && n <= 6 ? n : 1;
}

export function round1(val) {
  const n = Number(val) || 0;
  return parseFloat(n.toFixed(1));
}

export function clampJudgeCriterion(val) {
  if (val === '' || val === null || val === undefined) return 0;
  const n = parseFloat(val);
  if (!Number.isFinite(n)) return 0;
  const clamped = Math.max(0, Math.min(10, n));
  return Math.round(clamped * 2) / 2;
}

export function emptyJudgeSongScore() {
  return { sur: 0, taal: 0, sel: 0, perf: 0 };
}

export function emptyJudgeSongsMap() {
  const out = {};
  SOTM_ROUNDS.forEach((r) => {
    out[r] = emptyJudgeSongScore();
  });
  return out;
}

export function hasSongMarks(songObj) {
  if (!songObj || typeof songObj !== 'object') return false;
  return (
    clampJudgeCriterion(songObj.sur) > 0 ||
    clampJudgeCriterion(songObj.taal) > 0 ||
    clampJudgeCriterion(songObj.sel) > 0 ||
    clampJudgeCriterion(songObj.perf) > 0
  );
}

export function normalizeJudgeSongs(rawSongs, legacyFlat = null) {
  const out = emptyJudgeSongsMap();
  let foundExplicitRound = false;

  if (rawSongs && typeof rawSongs === 'object') {
    SOTM_ROUNDS.forEach((r) => {
      const entry = rawSongs[r] || rawSongs[String(r)];
      if (entry && typeof entry === 'object') {
        foundExplicitRound = true;
        out[r] = {
          sur: clampJudgeCriterion(entry.sur),
          taal: clampJudgeCriterion(entry.taal),
          sel: clampJudgeCriterion(entry.sel),
          perf: clampJudgeCriterion(entry.perf),
        };
      }
    });
  }

  if (!foundExplicitRound && legacyFlat && typeof legacyFlat === 'object') {
    const leg = {
      sur: clampJudgeCriterion(legacyFlat.sur),
      taal: clampJudgeCriterion(legacyFlat.taal),
      sel: clampJudgeCriterion(legacyFlat.sel),
      perf: clampJudgeCriterion(legacyFlat.perf),
    };
    if (hasSongMarks(leg)) {
      out[1] = leg;
    }
  }

  return out;
}

export function songTotal(songObj) {
  if (!songObj || typeof songObj !== 'object') return 0;
  return round1(
    clampJudgeCriterion(songObj.sur) +
      clampJudgeCriterion(songObj.taal) +
      clampJudgeCriterion(songObj.sel) +
      clampJudgeCriterion(songObj.perf)
  );
}

export function judgeSongsEqual(a, b) {
  const na = normalizeJudgeSongs(a);
  const nb = normalizeJudgeSongs(b);
  return SOTM_ROUNDS.every(
    (r) =>
      na[r].sur === nb[r].sur &&
      na[r].taal === nb[r].taal &&
      na[r].sel === nb[r].sel &&
      na[r].perf === nb[r].perf
  );
}

export function computeFinalistScores(finalist = {}) {
  const judgeSongs = normalizeJudgeSongs(finalist.judgeSongs || finalist.songs, finalist);
  let sur = 0;
  let taal = 0;
  let sel = 0;
  let perf = 0;
  const judgeRoundTotals = {};
  let scoredSongsCount = 0;

  SOTM_ROUNDS.forEach((r) => {
    const s = judgeSongs[r];
    sur += s.sur;
    taal += s.taal;
    sel += s.sel;
    perf += s.perf;
    const rt = songTotal(s);
    judgeRoundTotals['judgeR' + r] = rt;
    if (rt > 0) scoredSongsCount++;
  });

  sur = round1(sur);
  taal = round1(taal);
  sel = round1(sel);
  perf = round1(perf);
  const judgeTotal = round1(sur + taal + sel + perf);

  const audRounds = {};
  let audSum = 0;
  let hasPerRoundAud = false;
  SOTM_ROUNDS.forEach((r) => {
    const raw = finalist['audR' + r];
    if (raw !== undefined && raw !== null) hasPerRoundAud = true;
    const val = round1(parseFloat(raw) || 0);
    audRounds['audR' + r] = val;
    audSum += val;
  });

  const audience = hasPerRoundAud
    ? round1(audSum)
    : round1(parseFloat(finalist.audience) || 0);
  const grandTotal = round1(judgeTotal + audience);

  return {
    ...finalist,
    judgeSongs,
    ...judgeRoundTotals,
    sur,
    taal,
    sel,
    perf,
    judgeTotal,
    ...audRounds,
    audience,
    grandTotal,
    scoredSongsCount,
  };
}

export function getSOTMStandings(finalists = [], isExcludedFn = null) {
  return (Array.isArray(finalists) ? finalists : [])
    .filter((f) => f && f.name && !(typeof isExcludedFn === 'function' && isExcludedFn(f.name)))
    .map((f) => computeFinalistScores(f))
    .sort((a, b) => b.grandTotal - a.grandTotal || b.judgeTotal - a.judgeTotal);
}

export function aggregateJudgePlanDocs(planDocs = [], canonFn = (s) => String(s || '').trim().toUpperCase(), resetAt = 0) {
  const bySingerAcc = {};

  (Array.isArray(planDocs) ? planDocs : []).forEach((d) => {
    if (!d || !d.sotmJudgeScores || typeof d.sotmJudgeScores !== 'object') return;
    const docTs = Number(d.sotmJudgeScoresTs || d.upd || d.ts || 0);

    Object.entries(d.sotmJudgeScores).forEach(([targetRaw, sc]) => {
      const target = canonFn(targetRaw);
      if (!target || !sc || typeof sc !== 'object') return;
      const entryTs = Number(sc.ts || docTs || 0);
      if (resetAt > 0 && entryTs <= resetAt) return;

      const songs = normalizeJudgeSongs(sc.judgeSongs || sc.songs, sc);
      if (!bySingerAcc[target]) {
        bySingerAcc[target] = {
          latestTs: 0,
          judgeCount: 0,
          rounds: {},
        };
        SOTM_ROUNDS.forEach((r) => {
          bySingerAcc[target].rounds[r] = { sur: 0, taal: 0, sel: 0, perf: 0, count: 0 };
        });
      }

      const acc = bySingerAcc[target];
      acc.judgeCount++;
      if (entryTs > acc.latestTs) acc.latestTs = entryTs;

      SOTM_ROUNDS.forEach((r) => {
        const s = songs[r];
        if (hasSongMarks(s)) {
          acc.rounds[r].sur += s.sur;
          acc.rounds[r].taal += s.taal;
          acc.rounds[r].sel += s.sel;
          acc.rounds[r].perf += s.perf;
          acc.rounds[r].count++;
        }
      });
    });
  });

  const bySinger = {};
  Object.entries(bySingerAcc).forEach(([target, acc]) => {
    const judgeSongs = emptyJudgeSongsMap();
    SOTM_ROUNDS.forEach((r) => {
      const rc = acc.rounds[r];
      if (rc.count > 0) {
        judgeSongs[r] = {
          sur: round1(rc.sur / rc.count),
          taal: round1(rc.taal / rc.count),
          sel: round1(rc.sel / rc.count),
          perf: round1(rc.perf / rc.count),
        };
      }
    });
    bySinger[target] = {
      judgeSongs,
      latestTs: acc.latestTs,
      judgeCount: acc.judgeCount,
    };
  });

  return { bySinger };
}

const FULL_MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];
const ABBR_MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function parseMonthLabelToYM(lbl) {
  const raw = String(lbl || '').trim();
  if (!raw) return '';
  if (/^\d{4}-\d{2}$/.test(raw)) return raw;
  const m = raw.toLowerCase().match(/([a-z]{3,})\s*,?\s*(\d{4})/);
  if (!m) return '';
  let idx = FULL_MONTHS.indexOf(m[1]);
  if (idx < 0) idx = ABBR_MONTHS.indexOf(m[1].slice(0, 3));
  if (idx < 0) return '';
  return `${m[2]}-${String(idx + 1).padStart(2, '0')}`;
}

export function formatYMToMonthLabel(ym) {
  const raw = String(ym || '').trim();
  if (!/^\d{4}-\d{2}$/.test(raw)) return raw.toUpperCase();
  const [y, mStr] = raw.split('-');
  const mIdx = parseInt(mStr, 10) - 1;
  if (mIdx < 0 || mIdx > 11) return raw.toUpperCase();
  return `${FULL_MONTHS[mIdx].toUpperCase()} ${y}`;
}

export function formatIsoToDMY(iso) {
  const s = String(iso || '').trim();
  if (!s) return '';
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return s;
}

export function nextMonthYM(ym) {
  if (!/^\d{4}-\d{2}$/.test(String(ym || ''))) return '';
  const [y, m] = String(ym).split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

function mapSOTMResultRows(rawRows) {
  return (Array.isArray(rawRows) ? rawRows : []).map((r, idx) => {
    const sur = r.sur ?? r.SUR ?? r.surScore ?? '-';
    const taal = r.taal ?? r.TAAL ?? r.taalScore ?? '-';
    const selections = r.selections ?? r.SELECTIONS ?? r.selection ?? r.songSelection ?? r.bhav ?? '-';
    const performance = r.performance ?? r.PERFORMANCE ?? r.perf ?? r.presentation ?? '-';
    const judgeTotal = r.judgeTotal ?? r.judgeScore ?? r.totalJudge ?? (
      (parseFloat(sur) || 0) +
      (parseFloat(taal) || 0) +
      (selections !== '-' ? (parseFloat(selections) || 0) : 0) +
      (performance !== '-' ? (parseFloat(performance) || 0) : 0)
    );
    const votes = r.votes ?? r.audienceVotes ?? r.voteCount ?? r.meter ?? r.voteAvg ?? 0;
    const votePct = r.votePct ?? r.votePercent ?? r.meterPct ?? '';
    const grandTotal = r.grandTotal ?? r.finalScore ?? r.total ?? ((parseFloat(judgeTotal) || 0) + (parseFloat(votes) || 0));
    const remarks = r.remarks ?? r.opinion ?? r.judgeOpinion ?? r.comment ?? '';
    return {
      rank: r.rank || (idx + 1),
      name: r.name || r.singer || '',
      sur,
      taal,
      selections,
      performance,
      judgeTotal,
      votes,
      votePct,
      grandTotal,
      remarks,
    };
  });
}

export function resolveCurrentSOTMBannerData({
  som = {},
  somd = {},
  sotmResult = null,
  canonFn = (s) => String(s || '').trim().toUpperCase(),
} = {}) {
  const somEntries = Object.entries(som && typeof som === 'object' ? som : {})
    .map(([ym, nm]) => [String(ym || '').trim(), canonFn(nm)])
    .filter(([ym, nm]) => /^\d{4}-\d{2}$/.test(ym) && nm)
    .sort((a, b) => b[0].localeCompare(a[0]));

  const latestYM = somEntries.length ? somEntries[0][0] : '';
  const latestWinner = somEntries.length ? somEntries[0][1] : '';

  const resObj = sotmResult && typeof sotmResult === 'object' ? sotmResult : null;
  const resRawRows = resObj ? (resObj.rows || resObj.results || resObj.standings || []) : [];
  const mappedRows = mapSOTMResultRows(resRawRows);
  const resWinner = resObj ? canonFn(resObj.winner || (mappedRows[0] && mappedRows[0].name) || '') : '';
  const resYM = resObj && resObj.monthLabel ? parseMonthLabelToYM(resObj.monthLabel) : '';

  const resultIsNewerMonth = Boolean(resWinner && resYM && latestYM && resYM > latestYM);
  const resultMatchesLatestSom = Boolean(
    latestYM &&
    latestWinner &&
    resWinner === latestWinner &&
    (!resYM || resYM === latestYM)
  );

  if ((!latestYM && resWinner) || resultIsNewerMonth || resultMatchesLatestSom) {
    const activeYM = resultIsNewerMonth ? resYM : (latestYM || resYM);
    const activeWinner = resultIsNewerMonth ? resWinner : (latestWinner || resWinner);
    const declFromSomd = (activeYM && somd && somd[activeYM]) ? formatIsoToDMY(somd[activeYM]) : '';
    return {
      monthLabel: (resObj && resObj.monthLabel) || (activeYM ? formatYMToMonthLabel(activeYM) : ''),
      winner: activeWinner,
      judge: (resObj && resObj.judge) || 'Not Appointed',
      declaredDate: (resObj && resObj.declaredDate) || declFromSomd || (activeYM ? formatYMToMonthLabel(activeYM) : ''),
      votersCount: (resObj && (resObj.votersCount || resObj.totalVoters)) || 0,
      rows: mappedRows,
    };
  }

  if (latestYM && latestWinner) {
    const declFromSomd = (somd && somd[latestYM]) ? formatIsoToDMY(somd[latestYM]) : '';
    const mLbl = formatYMToMonthLabel(latestYM);
    return {
      monthLabel: mLbl,
      winner: latestWinner,
      judge: 'Not Appointed',
      declaredDate: declFromSomd || mLbl,
      votersCount: 0,
      rows: [],
    };
  }

  return {
    monthLabel: '',
    winner: '',
    judge: '',
    declaredDate: '',
    votersCount: 0,
    rows: [],
  };
}

export function reconcileSotmDec2026State({
  som = {},
  somd = {},
  sotmResult = null,
  sotmPanel = null,
  fixAlreadyApplied = false,
  today = '2026-12-21',
  canonFn = (s) => String(s || '').trim().toUpperCase(),
} = {}) {
  if (fixAlreadyApplied) {
    return {
      changed: false,
      pubChanged: false,
      sotmResultChanged: false,
      panelChanged: false,
      som: som && typeof som === 'object' ? { ...som } : {},
      somd: somd && typeof somd === 'object' ? { ...somd } : {},
      sotmResult,
      sotmPanel,
    };
  }

  const nextSom = som && typeof som === 'object' ? { ...som } : {};
  const nextSomd = somd && typeof somd === 'object' ? { ...somd } : {};

  const targetNovDate = (nextSomd['2026-11'] && nextSomd['2026-11'] >= '2026-12-01' && nextSomd['2026-11'] <= (today || '2026-12-21'))
    ? nextSomd['2026-11']
    : (today || '2026-12-21');

  let pubChanged = false;
  if (Object.prototype.hasOwnProperty.call(nextSom, '2026-12')) {
    delete nextSom['2026-12'];
    pubChanged = true;
  }
  if (Object.prototype.hasOwnProperty.call(nextSomd, '2026-12')) {
    delete nextSomd['2026-12'];
    pubChanged = true;
  }

  const expectedEntries = [
    ['2026-11', 'SURESH GHADSING', targetNovDate],
    ['2026-10', 'SANTOSH BHAROTE', '2026-11-16'],
    ['2026-09', 'PRADEEP MAGHADE', '2026-10-02'],
  ];

  expectedEntries.forEach(([ym, winner, declIso]) => {
    if (canonFn(nextSom[ym]) !== winner) {
      nextSom[ym] = winner;
      pubChanged = true;
    }
    if (nextSomd[ym] !== declIso) {
      nextSomd[ym] = declIso;
      pubChanged = true;
    }
  });

  const novDeclaredDMY = formatIsoToDMY(nextSomd['2026-11']);
  const curRes = sotmResult && typeof sotmResult === 'object' ? { ...sotmResult } : null;
  const curResWinner = curRes ? canonFn(curRes.winner) : '';
  const curResYM = curRes && curRes.monthLabel ? parseMonthLabelToYM(curRes.monthLabel) : '';
  const isResAlreadyNovSuresh = Boolean(
    curRes &&
    curResWinner === 'SURESH GHADSING' &&
    curResYM === '2026-11' &&
    curRes.declaredDate === novDeclaredDMY
  );

  let nextSotmResult = curRes;
  let sotmResultChanged = false;
  if (!isResAlreadyNovSuresh) {
    sotmResultChanged = true;
    const sameWinner = curResWinner === 'SURESH GHADSING';
    nextSotmResult = {
      monthLabel: 'NOVEMBER 2026',
      winner: 'SURESH GHADSING',
      judge: (sameWinner && curRes && curRes.judge) ? curRes.judge : 'Not Appointed',
      declaredDate: novDeclaredDMY,
      votersCount: (sameWinner && curRes && curRes.votersCount) ? curRes.votersCount : 0,
      rows: (sameWinner && curRes && Array.isArray(curRes.rows)) ? curRes.rows : [],
      updatedAt: Date.now(),
    };
  }

  let nextPanel = sotmPanel && typeof sotmPanel === 'object' ? { ...sotmPanel } : null;
  let panelChanged = false;
  if (nextPanel) {
    const pYM = parseMonthLabelToYM(nextPanel.monthLabel);
    if (!pYM || pYM <= '2026-11') {
      nextPanel.monthLabel = 'DECEMBER 2026';
      panelChanged = true;
    }
    if (Array.isArray(nextPanel.finalists)) {
      const filtered = nextPanel.finalists.filter((f) => f && canonFn(f.name) !== 'SURESH GHADSING');
      if (filtered.length !== nextPanel.finalists.length) {
        nextPanel.finalists = filtered;
        panelChanged = true;
      }
    }
    if (panelChanged) {
      nextPanel.updatedAt = Date.now();
    }
  }

  return {
    changed: pubChanged || sotmResultChanged || panelChanged,
    pubChanged,
    sotmResultChanged,
    panelChanged,
    som: nextSom,
    somd: nextSomd,
    sotmResult: nextSotmResult,
    sotmPanel: nextPanel,
  };
}

export function applyPostSotmFourStarReset(starsMap = {}) {
  const src = starsMap && typeof starsMap === 'object' ? starsMap : {};
  const nextStars = {};
  const resetSingers = [];
  const preservedSingers = [];
  let changed = false;

  Object.entries(src).forEach(([rawName, rec]) => {
    if (!rec || typeof rec !== 'object') {
      nextStars[rawName] = rec;
      return;
    }
    const cur = Number(rec.t) || 0;
    if (cur >= 4) {
      nextStars[rawName] = { ...rec, t: 0 };
      resetSingers.push({ name: rawName, prevStars: cur });
      changed = true;
    } else {
      nextStars[rawName] = { ...rec };
      if (cur >= 1 && cur <= 3) {
        preservedSingers.push({ name: rawName, stars: cur });
      }
    }
  });

  return {
    changed,
    stars: nextStars,
    resetSingers,
    preservedSingers,
  };
}

export function buildPostSotmClearedPanel(panel = null, nextMonthLabel = '') {
  const base = panel && typeof panel === 'object' ? { ...panel } : {};
  const nowTs = Date.now();
  const nextLbl = String(nextMonthLabel || base.monthLabel || '').trim().toUpperCase();
  return {
    ...base,
    monthLabel: nextLbl,
    judges: Array.isArray(base.judges) ? base.judges.slice() : [],
    votersCount: 0,
    roundVoters: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 },
    activeBlindVote: null,
    finalists: [],
    resetAt: nowTs,
    updatedAt: nowTs,
  };
}

export function reconcilePostSotmNov2026Stars({
  stars = {},
  som = {},
  sotmPanel = null,
  fixAlreadyApplied = false,
  canonFn = (s) => String(s || '').trim().toUpperCase(),
} = {}) {
  if (fixAlreadyApplied) {
    return {
      changed: false,
      pubChanged: false,
      panelChanged: false,
      stars: stars && typeof stars === 'object' ? { ...stars } : {},
      sotmPanel,
      resetSingers: [],
      preservedSingers: [],
    };
  }

  const hasNov2026 = Boolean(som && typeof som === 'object' && canonFn(som['2026-11']));
  if (!hasNov2026) {
    return {
      changed: false,
      pubChanged: false,
      panelChanged: false,
      stars: stars && typeof stars === 'object' ? { ...stars } : {},
      sotmPanel,
      resetSingers: [],
      preservedSingers: [],
    };
  }

  const starRes = applyPostSotmFourStarReset(stars);
  const resetNameSet = new Set(starRes.resetSingers.map((x) => canonFn(x.name)));

  // Build normalized lookup of remaining active star counts after reset
  const postResetCounts = {};
  Object.entries(starRes.stars).forEach(([k, rec]) => {
    const cn = canonFn(k);
    if (!cn) return;
    const t = Number(rec && rec.t) || 0;
    postResetCounts[cn] = Math.max(postResetCounts[cn] || 0, t);
  });

  let nextPanel = sotmPanel && typeof sotmPanel === 'object' ? { ...sotmPanel } : null;
  let panelChanged = false;

  if (nextPanel) {
    const pYM = parseMonthLabelToYM(nextPanel.monthLabel);
    const hasStaleFinalists = Array.isArray(nextPanel.finalists) && nextPanel.finalists.some((f) => {
      const fn = canonFn(f && f.name);
      return fn && (resetNameSet.has(fn) || (postResetCounts[fn] || 0) < 4);
    });
    if ((!pYM || pYM <= '2026-11') || hasStaleFinalists) {
      const filteredFinalists = Array.isArray(nextPanel.finalists)
        ? nextPanel.finalists.filter((f) => {
            const fn = canonFn(f && f.name);
            return fn && !resetNameSet.has(fn) && (postResetCounts[fn] || 0) >= 4;
          })
        : [];
      if (filteredFinalists.length === 0) {
        nextPanel = buildPostSotmClearedPanel(nextPanel, (!pYM || pYM <= '2026-11') ? 'DECEMBER 2026' : nextPanel.monthLabel);
      } else {
        nextPanel = {
          ...nextPanel,
          monthLabel: (!pYM || pYM <= '2026-11') ? 'DECEMBER 2026' : nextPanel.monthLabel,
          finalists: filteredFinalists,
          updatedAt: Date.now(),
        };
      }
      panelChanged = true;
    }
  }

  return {
    changed: starRes.changed || panelChanged,
    pubChanged: starRes.changed,
    panelChanged,
    stars: starRes.stars,
    sotmPanel: nextPanel,
    resetSingers: starRes.resetSingers,
    preservedSingers: starRes.preservedSingers,
  };
}


