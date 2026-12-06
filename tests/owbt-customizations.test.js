import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('two-ban slots and the BO2 points series', async t => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, logLevel: 'error' })
  t.after(() => server.close())

  const format = await server.ssrLoadModule('/src/match/seriesFormat.js')
  const helpers = await server.ssrLoadModule('/src/app/editors/shared/editorHelpers.js')

  // FT2 = 三局两胜；BO2 = 固定两局积分赛，允许 1:1。
  assert.equal(format.getSeriesMapCount({ seriesFormat: 'FT2', ft: 2 }), 3)
  assert.equal(format.getSeriesMapCount({ seriesFormat: 'BO2', ft: 2 }), 2)
  assert.equal(format.isDrawSeriesAllowed({ seriesFormat: 'BO2', ft: 2 }), true)
  assert.equal(format.isDrawSeriesAllowed({ seriesFormat: 'FT2', ft: 2 }), false)
  assert.deepEqual(format.getSeriesFormatPatch('BO2'), { seriesFormat: 'BO2', ft: 2 })

  // 旧项目只有 ft 字段时继续按原语义解析。
  assert.equal(format.getSeriesFormatKey({ ft: 2 }), 'FT2')
  assert.equal(format.getSeriesFormatKey({ ft: 3 }), 'FT3')
  assert.equal(format.getSeriesMapCount({ ft: 3 }), 5)

  // 常规赛制平局图补图；BO2 固定两局不补图。
  const lineupWithDraw = [{ winnerSide: 'DRAW' }, { winnerSide: 'A' }]
  assert.equal(format.getSeriesMapTotal({ seriesFormat: 'FT1', ft: 1 }, lineupWithDraw), 2)
  assert.equal(format.getSeriesMapTotal({ seriesFormat: 'BO2', ft: 2 }, lineupWithDraw), 2)

  // 两个 ban 槽位：空槽保留位置，不会被第 2 个 Ban 顶掉。
  const slots = helpers.getBanSlots(['support/ana'])
  assert.deepEqual(slots, [
    { role: 'support', hero: 'ana' },
    { role: 'damage', hero: 'tbd' }
  ])
  const next = helpers.setBanSlot(['support/ana'], 1, 'tank/reinhardt')
  assert.deepEqual(next, ['support/ana', 'tank/reinhardt'])
  assert.deepEqual(helpers.getBanSlots(next).map(slot => slot.hero), ['ana', 'reinhardt'])
  assert.equal(helpers.normalizeBanList(['damage/tbd', 'tank/reinhardt']).length, 1)
})

test('map scene renders BO2 and two ban chips per team', async t => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, logLevel: 'error' })
  t.after(() => server.close())

  const { default: CurrentMapScene } = await server.ssrLoadModule('/src/scenes/current-map/CurrentMapScene.jsx')
  const project = {
    event: { name: 'WTC', subtitle: 'Test' },
    theme: {},
    teams: [
      { id: 'a', name: 'Alpha', shortName: 'ALP', players: [], playerIds: [] },
      { id: 'b', name: 'Beta', shortName: 'BET', players: [], playerIds: [] }
    ],
    players: [],
    currentMatch: {
      seriesFormat: 'BO2',
      ft: 2,
      teamAId: 'a',
      teamBId: 'b',
      currentMapIndex: 1,
      banOrderMode: 'A_FIRST',
      bansA: ['tank/reinhardt', 'support/ana'],
      bansB: ['damage/tracer', 'damage/soldier-76'],
      mapLineup: [
        {
          mapId: 'ilios',
          type: 'control',
          name: 'Ilios',
          bansA: ['tank/reinhardt', 'support/ana'],
          bansB: ['damage/tracer', 'damage/soldier-76']
        },
        { mapId: 'dorado', type: 'escort', name: 'Dorado' }
      ]
    },
    scenes: { settings: { 'current-map': { mapBanDisplayMode: 'SHOW', mapMetaDisplayMode: 'FULL' } } }
  }

  const html = renderToStaticMarkup(React.createElement(CurrentMapScene, { project }))
  assert.match(html, /BO2/)
  // A 队 2 个 + B 队 2 个 = 4 张 Ban 卡。
  assert.equal((html.match(/BAN 1/g) || []).length, 2)
  assert.equal((html.match(/BAN 2/g) || []).length, 2)
  assert.match(html, /reinhardt/)
  assert.match(html, /soldier-76/)
})

test('ban phase scene renders the second ban for each team', async t => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, logLevel: 'error' })
  t.after(() => server.close())

  const { default: BanPhaseScene } = await server.ssrLoadModule('/src/scenes/legacy-fcol/BanPhaseScene.jsx')
  const matchData = {
    teamA: 'Alpha',
    teamB: 'Beta',
    currentMap: 1,
    bansA: ['tank/reinhardt', 'support/ana'],
    bansB: ['damage/tracer', 'damage/soldier-76'],
    banOrderMode: 'A_FIRST',
    mapLineup: [{ bansA: [], bansB: [] }]
  }

  const html = renderToStaticMarkup(React.createElement(BanPhaseScene, { matchData, triggerAt: 1 }))
  assert.match(html, /BAN 2/)
  assert.match(html, /Ana/i)
  assert.match(html, /Soldier: 76/i)
})

test('parses a WTC tournament package and rejects other payloads', async t => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, logLevel: 'error' })
  t.after(() => server.close())

  const sync = await server.ssrLoadModule('/src/team-library/tournamentSync.js')

  const payload = {
    kind: 'wtc-tournament-package-v1',
    schemaVersion: 'wtc-tournament-package-v1',
    createdAt: '2026-12-07T00:00:00.000Z',
    tournament: { id: 't1', name: 'WTC 第 12 届', status: 'in_progress' },
    teams: [
      {
        id: 'team-a',
        name: '甲队',
        shortName: '甲队',
        players: [
          { id: 'u1', name: '队长', battleTag: 'A#1', role: 'tank', isCaptain: true, primaryHeroes: ['reinhardt'] },
          { id: 'u2', name: '队员', battleTag: 'B#2', role: 'support', isSubstitute: true, primaryHeroes: [] }
        ]
      }
    ]
  }

  const parsed = sync.parseTournamentPackage(payload)
  assert.equal(parsed.tournament.id, 't1')
  assert.equal(parsed.teams.length, 1)
  assert.equal(parsed.teams[0].players.length, 2)
  assert.equal(parsed.teams[0].players[0].isCaptain, true)
  assert.equal(parsed.teams[0].players[1].isSubstitute, true)

  assert.throws(() => sync.parseTournamentPackage({ kind: 'other' }), /不是 WTC 导播包/)
  assert.throws(() => sync.parseTournamentPackage({
    kind: 'wtc-tournament-package-v1',
    tournament: {},
    teams: []
  }), /缺少系列赛 ID/)
})
