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
