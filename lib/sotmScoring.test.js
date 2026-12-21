import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SOTM_ROUNDS,
  clampJudgeCriterion,
  normalizeJudgeSongs,
  songTotal,
  computeFinalistScores,
  getSOTMStandings,
  aggregateJudgePlanDocs,
  judgeSongsEqual,
  parseMonthLabelToYM,
  formatYMToMonthLabel,
  resolveCurrentSOTMBannerData,
  reconcileSotmDec2026State,
  applyPostSotmFourStarReset,
  buildPostSotmClearedPanel,
  reconcilePostSotmNov2026Stars,
} from './sotmScoring.js';

test('clampJudgeCriterion clamps to 0..10 in 0.5 increments', () => {
  assert.equal(clampJudgeCriterion(''), 0);
  assert.equal(clampJudgeCriterion(-2), 0);
  assert.equal(clampJudgeCriterion(12.5), 10);
  assert.equal(clampJudgeCriterion(8.3), 8.5);
  assert.equal(clampJudgeCriterion(7.74), 7.5);
  assert.equal(clampJudgeCriterion('9.5'), 9.5);
});

test('normalizeJudgeSongs maps legacy flat score to Song 1 and preserves 6 songs', () => {
  const legacy = normalizeJudgeSongs(null, { sur: 8, taal: 7.5, sel: 9, perf: 8.5 });
  assert.deepEqual(legacy[1], { sur: 8, taal: 7.5, sel: 9, perf: 8.5 });
  assert.equal(songTotal(legacy[1]), 33);
  assert.equal(songTotal(legacy[2]), 0);

  const multi = normalizeJudgeSongs({
    1: { sur: 8, taal: 8, sel: 8, perf: 8 },
    6: { sur: 9, taal: 9.5, sel: 9, perf: 9.5 },
  });
  assert.equal(songTotal(multi[1]), 32);
  assert.equal(songTotal(multi[6]), 37);
  assert.equal(SOTM_ROUNDS.length, 6);
});

test('computeFinalistScores totals all 6 songs + audience votes accurately', () => {
  const res = computeFinalistScores({
    name: 'ALICE',
    judgeSongs: {
      1: { sur: 8, taal: 8.5, sel: 9, perf: 8.5 }, // 34
      2: { sur: 9, taal: 9, sel: 8.5, perf: 9.5 }, // 36
      3: { sur: 7, taal: 7.5, sel: 8, perf: 7.5 }, // 30
    },
    audR1: 20,
    audR2: 22.5,
    audR3: 18,
  });
  assert.equal(res.judgeR1, 34);
  assert.equal(res.judgeR2, 36);
  assert.equal(res.judgeR3, 30);
  assert.equal(res.judgeR4, 0);
  assert.equal(res.sur, 24);
  assert.equal(res.taal, 25);
  assert.equal(res.sel, 25.5);
  assert.equal(res.perf, 25.5);
  assert.equal(res.judgeTotal, 100);
  assert.equal(res.audience, 60.5);
  assert.equal(res.grandTotal, 160.5);
  assert.equal(res.scoredSongsCount, 3);
});

test('aggregateJudgePlanDocs averages multi-judge per-song marks and respects resetAt', () => {
  const docs = [
    {
      sotmJudgeScoresTs: 1000,
      sotmJudgeScores: {
        'ALICE': {
          ts: 1000,
          judgeSongs: {
            1: { sur: 8, taal: 8, sel: 8, perf: 8 },
            2: { sur: 9, taal: 9, sel: 9, perf: 9 },
          },
        },
      },
    },
    {
      sotmJudgeScoresTs: 2000,
      sotmJudgeScores: {
        'ALICE': {
          ts: 2000,
          judgeSongs: {
            1: { sur: 9, taal: 9, sel: 9, perf: 9 },
          },
        },
      },
    },
  ];
  const agg = aggregateJudgePlanDocs(docs, (s) => s.trim().toUpperCase(), 0);
  assert.deepEqual(agg.bySinger.ALICE.judgeSongs[1], { sur: 8.5, taal: 8.5, sel: 8.5, perf: 8.5 });
  assert.deepEqual(agg.bySinger.ALICE.judgeSongs[2], { sur: 9, taal: 9, sel: 9, perf: 9 });
  assert.equal(agg.bySinger.ALICE.latestTs, 2000);

  const afterReset = aggregateJudgePlanDocs(docs, (s) => s.trim().toUpperCase(), 2500);
  assert.equal(afterReset.bySinger.ALICE, undefined);
});

test('getSOTMStandings sorts descending and excludes consecutive previous winner', () => {
  const list = getSOTMStandings(
    [
      { name: 'PREV WINNER', judgeSongs: { 1: { sur: 10, taal: 10, sel: 10, perf: 10 } } },
      { name: 'SINGER B', judgeSongs: { 1: { sur: 8, taal: 8, sel: 8, perf: 8 } }, audR1: 10 },
      { name: 'SINGER A', judgeSongs: { 1: { sur: 9, taal: 9, sel: 9, perf: 9 }, 2: { sur: 8, taal: 8, sel: 8, perf: 8 } }, audR1: 5 },
    ],
    (nm) => nm === 'PREV WINNER'
  );
  assert.equal(list.length, 2);
  assert.equal(list[0].name, 'SINGER A');
  assert.equal(list[0].grandTotal, 73);
  assert.equal(list[1].name, 'SINGER B');
  assert.equal(judgeSongsEqual({ 1: { sur: 8, taal: 8, sel: 8, perf: 8 } }, { 1: { sur: 8, taal: 8, sel: 8, perf: 8 } }), true);
  assert.equal(judgeSongsEqual({ 1: { sur: 8, taal: 8, sel: 8, perf: 8 } }, { 2: { sur: 8, taal: 8, sel: 8, perf: 8 } }), false);
});

test('reconcileSotmDec2026State fixes Dec/Nov/Oct/Sep order and stale pub/sotm', () => {
  const out = reconcileSotmDec2026State({
    som: {
      '2026-12': 'VIJAY SUTRAVE',
      '2026-11': 'SURESH GHADSING',
      '2026-09': 'PRADEEP MAGHADE',
      '2026-08': 'EARLIER WINNER',
    },
    somd: {
      '2026-12': '2026-12-21',
      '2026-09': '2026-10-02',
    },
    sotmResult: {
      monthLabel: 'NOVEMBER 2026',
      winner: 'SANTOSH BHAROTE',
      declaredDate: '16/11/2026',
      rows: [{ rank: 1, name: 'SANTOSH BHAROTE' }],
    },
    sotmPanel: {
      monthLabel: 'NOVEMBER 2026',
      finalists: [
        { name: 'SURESH GHADSING', sur: 0 },
        { name: 'VIJAY SUTRAVE', sur: 8 },
        { name: 'SANTOSH BHAROTE', sur: 7 },
      ],
    },
    fixAlreadyApplied: false,
    today: '2026-12-21',
  });

  assert.equal(out.changed, true);
  assert.equal(out.pubChanged, true);
  assert.equal(out.sotmResultChanged, true);
  assert.equal(out.panelChanged, true);
  assert.deepEqual(out.som, {
    '2026-11': 'SURESH GHADSING',
    '2026-10': 'SANTOSH BHAROTE',
    '2026-09': 'PRADEEP MAGHADE',
    '2026-08': 'EARLIER WINNER',
  });
  assert.deepEqual(out.somd, {
    '2026-11': '2026-12-21',
    '2026-10': '2026-11-16',
    '2026-09': '2026-10-02',
  });
  assert.equal(out.sotmResult.winner, 'SURESH GHADSING');
  assert.equal(out.sotmResult.monthLabel, 'NOVEMBER 2026');
  assert.equal(out.sotmResult.declaredDate, '21/12/2026');
  assert.deepEqual(out.sotmResult.rows, []);
  assert.equal(out.sotmPanel.monthLabel, 'DECEMBER 2026');
  assert.deepEqual(out.sotmPanel.finalists.map((f) => f.name), ['VIJAY SUTRAVE', 'SANTOSH BHAROTE']);

  // Once flag is set, genuine future December 2026 SOTM declaration is never overwritten
  const afterFlag = reconcileSotmDec2026State({
    som: { ...out.som, '2026-12': 'VIJAY SUTRAVE' },
    somd: { ...out.somd, '2026-12': '2026-12-21' },
    sotmResult: { monthLabel: 'DECEMBER 2026', winner: 'VIJAY SUTRAVE', declaredDate: '21/12/2026' },
    fixAlreadyApplied: true,
    today: '2026-12-21',
  });
  assert.equal(afterFlag.changed, false);
  assert.equal(afterFlag.som['2026-12'], 'VIJAY SUTRAVE');
});

test('resolveCurrentSOTMBannerData prioritizes PUB.som latest month over stale pub/sotm', () => {
  assert.equal(parseMonthLabelToYM('November 2026'), '2026-11');
  assert.equal(formatYMToMonthLabel('2026-11'), 'NOVEMBER 2026');

  const banner = resolveCurrentSOTMBannerData({
    som: {
      '2026-11': 'SURESH GHADSING',
      '2026-10': 'SANTOSH BHAROTE',
      '2026-09': 'PRADEEP MAGHADE',
    },
    somd: {
      '2026-11': '2026-12-21',
      '2026-10': '2026-11-16',
      '2026-09': '2026-10-02',
    },
    sotmResult: {
      monthLabel: 'NOVEMBER 2026',
      winner: 'SANTOSH BHAROTE',
      declaredDate: '16/11/2026',
      judge: 'OLD JUDGE',
      rows: [{ rank: 1, name: 'SANTOSH BHAROTE' }],
    },
  });
  assert.equal(banner.monthLabel, 'NOVEMBER 2026');
  assert.equal(banner.winner, 'SURESH GHADSING');
  assert.equal(banner.declaredDate, '21/12/2026');
  assert.deepEqual(banner.rows, []);

  const matched = resolveCurrentSOTMBannerData({
    som: { '2026-11': 'SURESH GHADSING' },
    somd: { '2026-11': '2026-12-21' },
    sotmResult: {
      monthLabel: 'NOVEMBER 2026',
      winner: 'SURESH GHADSING',
      declaredDate: '21/12/2026',
      judge: 'PANDIT ABC',
      rows: [{ rank: 1, name: 'SURESH GHADSING', sur: '9', taal: '9', selections: '9', performance: '9', votes: '20' }],
    },
  });
  assert.equal(matched.winner, 'SURESH GHADSING');
  assert.equal(matched.judge, 'PANDIT ABC');
  assert.equal(matched.rows.length, 1);

  const empty = resolveCurrentSOTMBannerData({ som: {}, somd: {}, sotmResult: null });
  assert.equal(empty.winner, '');
});

test('applyPostSotmFourStarReset resets >=4 stars to 0 and leaves 1-3 stars untouched', () => {
  const res = applyPostSotmFourStarReset({
    'SURESH GHADSING': { t: 4, d: ['2026-10-14', '2026-11-16'], m: {} },
    'VIJAY SUTRAVE': { t: 5, d: ['2026-10-07'], m: {} },
    'CHHAYA AGRAWAL': { t: 3, d: ['2026-08-18', '2026-08-21', '2026-09-16'], m: {} },
    'SHEETAL PONALA': { t: 2, d: ['2026-09-24', '2026-10-10'], m: {} },
    'ANU BADWANE': { t: 1, d: ['2026-08-12'], m: {} },
    'ZERO SINGER': { t: 0, d: [], m: {} },
  });

  assert.equal(res.changed, true);
  assert.equal(res.stars['SURESH GHADSING'].t, 0);
  assert.deepEqual(res.stars['SURESH GHADSING'].d, ['2026-10-14', '2026-11-16']);
  assert.equal(res.stars['VIJAY SUTRAVE'].t, 0);
  assert.equal(res.stars['CHHAYA AGRAWAL'].t, 3);
  assert.equal(res.stars['SHEETAL PONALA'].t, 2);
  assert.equal(res.stars['ANU BADWANE'].t, 1);
  assert.equal(res.stars['ZERO SINGER'].t, 0);
  assert.deepEqual(res.resetSingers.map((x) => x.name), ['SURESH GHADSING', 'VIJAY SUTRAVE']);
  assert.deepEqual(res.preservedSingers.map((x) => x.name), ['CHHAYA AGRAWAL', 'SHEETAL PONALA', 'ANU BADWANE']);
});

test('reconcilePostSotmNov2026Stars resets 4+ stars once and clears stale panel finalists', () => {
  const res = reconcilePostSotmNov2026Stars({
    som: { '2026-11': 'SURESH GHADSING', '2026-10': 'SANTOSH BHAROTE' },
    stars: {
      'VIJAY SUTRAVE': { t: 4, d: ['2026-10-07'], m: {} },
      'SANTOSH BHAROTE': { t: 4, d: ['2026-09-08'], m: {} },
      'SANDHYA G': { t: 2, d: ['2026-09-24'], m: {} },
    },
    sotmPanel: {
      monthLabel: 'DECEMBER 2026',
      judges: ['JUDGE ONE'],
      votersCount: 12,
      finalists: [
        { name: 'VIJAY SUTRAVE', judgeTotal: 35, audience: 40 },
        { name: 'SANTOSH BHAROTE', judgeTotal: 32, audience: 38 },
      ],
    },
    fixAlreadyApplied: false,
  });

  assert.equal(res.changed, true);
  assert.equal(res.pubChanged, true);
  assert.equal(res.panelChanged, true);
  assert.equal(res.stars['VIJAY SUTRAVE'].t, 0);
  assert.equal(res.stars['SANTOSH BHAROTE'].t, 0);
  assert.equal(res.stars['SANDHYA G'].t, 2);
  assert.equal(res.sotmPanel.monthLabel, 'DECEMBER 2026');
  assert.deepEqual(res.sotmPanel.finalists, []);
  assert.equal(res.sotmPanel.votersCount, 0);
  assert.deepEqual(res.sotmPanel.judges, ['JUDGE ONE']);

  const cleared = buildPostSotmClearedPanel({ judges: ['J1'], votersCount: 5 }, 'january 2027');
  assert.equal(cleared.monthLabel, 'JANUARY 2027');
  assert.deepEqual(cleared.judges, ['J1']);
  assert.equal(cleared.votersCount, 0);
  assert.deepEqual(cleared.finalists, []);

  // Once applied, future 4-star qualifiers are never cleared on load
  const afterFlag = reconcilePostSotmNov2026Stars({
    som: { '2026-11': 'SURESH GHADSING' },
    stars: { 'SANDHYA G': { t: 4, d: ['2026-12-28'] } },
    fixAlreadyApplied: true,
  });
  assert.equal(afterFlag.changed, false);
  assert.equal(afterFlag.stars['SANDHYA G'].t, 4);
});

