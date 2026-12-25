import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COLOR_ENTRY,
  COLOR_EXIT,
  COLOR_VERTICAL,
  COLOR_WARN,
  buildChevronStrip,
  computeLevelDir,
  computeStationInteriorIndicators,
  selectPrimaryFeatureId,
} from './interiorFlow';

test('computeLevelDir detects up, down, and same-level thresholds', () => {
  assert.equal(computeLevelDir(0.1, 6.2), 'up');
  assert.equal(computeLevelDir(6.2, 0.1), 'down');
  assert.equal(computeLevelDir(0.2, 1.8), null);
  assert.equal(computeLevelDir(3.0, 1.2), null);
});

test('selectPrimaryFeatureId prevents backtracking across station flow states', () => {
  const feats = [
    { id: 'ticket-m1', kind: 'ticket' as const, lineCode: 'M1', rail: true, y: 1.0, distU: 5 },
    { id: 'gate-in-m1', kind: 'entry' as const, lineCode: 'M1', rail: true, y: 1.1, distU: 7 },
    { id: 'gate-out-m1', kind: 'exit' as const, lineCode: 'M1', rail: true, y: 1.1, distU: 6 },
    { id: 'stairs-m1', kind: 'stairs' as const, lineCode: 'M1', rail: true, y: 7.5, distU: 10 },
    { id: 'plat-m1', kind: 'platform' as const, lineCode: 'M1', rail: true, y: 7.5, distU: 14 },
  ];

  // Unpaid on same level prioritizes entry gate over ticket/exit
  assert.equal(
    selectPrimaryFeatureId(feats, {
      tappedIn: false,
      wantLine: 'M1',
      railLeg: true,
      playerFootY: 0.1,
      levelMismatch: false,
    }),
    'gate-in-m1',
  );

  // Level mismatch prioritizes vertical transport
  assert.equal(
    selectPrimaryFeatureId(feats, {
      tappedIn: true,
      wantLine: 'M1',
      railLeg: true,
      playerFootY: 0.1,
      levelMismatch: true,
    }),
    'stairs-m1',
  );

  // Tapped-in on platform level prioritizes boarding platform
  assert.equal(
    selectPrimaryFeatureId(feats, {
      tappedIn: true,
      wantLine: 'M1',
      railLeg: true,
      playerFootY: 7.4,
      levelMismatch: false,
    }),
    'plat-m1',
  );

  // Tapped-in and exiting prioritizes exit gate
  assert.equal(
    selectPrimaryFeatureId(feats, {
      tappedIn: true,
      wantLine: null,
      railLeg: true,
      playerFootY: 0.1,
      levelMismatch: false,
      preferExit: true,
    }),
    'gate-out-m1',
  );
});

test('buildChevronStrip computes forward-facing yaw and ascending phase wave', () => {
  const chevrons = buildChevronStrip(0, 0, 10, 0, 0.2, COLOR_ENTRY, 0, 2.0, 5);
  assert.ok(chevrons.length >= 4);
  for (let i = 0; i < chevrons.length; i++) {
    assert.ok(Math.abs(chevrons[i].yaw - Math.PI / 2) < 1e-6);
    if (i > 0) {
      assert.ok(chevrons[i].x > chevrons[i - 1].x);
      assert.ok(chevrons[i].phase > chevrons[i - 1].phase);
    }
  }
});

test('computeStationInteriorIndicators guides unpaid -> entry gate, paid elevated -> UP arrows, and exit -> DOWN + gateOut', () => {
  const baseAnchors = {
    groundY: 0,
    platformTopY: 8.5,
    isElevated: true,
    lowBalance: false,
    lineColorHex: 0x2563eb,
    entryDoor: { x: -5, z: 12 },
    gateIn: { x: -5, z: 8 },
    gateOut: { x: 1, z: 8 },
    exitDoor: { x: 1, z: 12 },
    ticket: { x: -6, z: 10 },
    platform: { x: 0, z: -4, y: 8.5 },
    concourseMid: { x: -2, z: 5 },
    stairFoot: { x: -3, z: 2 },
    stairTop: { x: -2, z: -4 },
    escFoot: { x: -5, z: 2 },
    escTop: { x: -4, z: -4 },
    liftPad: { x: 2, z: -2 },
  };

  // Unpaid ground: green entry chevrons & UP hint at stair/lift
  const unpaid = computeStationInteriorIndicators(
    { ...baseAnchors, tappedIn: false, preferExit: false },
    0.1,
  );
  assert.ok(unpaid.chevrons.some((c) => c.color === COLOR_ENTRY));
  assert.ok(unpaid.levelArrows.some((a) => a.dir === 'up'));

  // Unpaid upstairs: warning DOWN arrows back to stairs/lift
  const unpaidTop = computeStationInteriorIndicators(
    { ...baseAnchors, tappedIn: false, preferExit: false },
    8.5,
  );
  assert.ok(unpaidTop.levelArrows.length > 0);
  assert.ok(unpaidTop.levelArrows.every((a) => a.dir === 'down' && a.color === COLOR_WARN));

  // Paid ground heading up: vertical cyan chevrons + UP arrows
  const paidGround = computeStationInteriorIndicators(
    { ...baseAnchors, tappedIn: true, preferExit: false, hasActiveBoardHere: true },
    0.1,
  );
  assert.ok(paidGround.chevrons.some((c) => c.color === COLOR_VERTICAL));
  assert.ok(paidGround.levelArrows.some((a) => a.dir === 'up'));

  // Paid upstairs exiting: DOWN arrows & blue exit path
  const paidExitTop = computeStationInteriorIndicators(
    { ...baseAnchors, tappedIn: true, preferExit: true, hasActiveBoardHere: false },
    8.5,
  );
  assert.ok(paidExitTop.levelArrows.every((a) => a.dir === 'down' && a.color === COLOR_EXIT));
  assert.ok(paidExitTop.chevrons.some((c) => c.color === COLOR_EXIT));

  // Paid ground exiting: blue chevrons toward Exit Gate / Exit Door
  const paidExitGround = computeStationInteriorIndicators(
    { ...baseAnchors, tappedIn: true, preferExit: true, hasActiveBoardHere: false },
    0.1,
  );
  assert.ok(paidExitGround.chevrons.every((c) => c.color === COLOR_EXIT));
});
