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
