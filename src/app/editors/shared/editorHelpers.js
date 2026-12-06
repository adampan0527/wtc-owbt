import {
  OW_HEROES_BY_ROLE,
  OW_MAP_BY_ID,
  OW_MAP_OPTIONS,
  OW_MAPS_BY_MODE,
  OW_ROLE_BY_ID
} from '../../../data/overwatch'
import {
  getSeriesMapCount as getFormatMapCount,
  getSeriesMapTotal as getFormatMapTotal
} from '../../../match/seriesFormat'

const BAN_ROLE_OPTIONS = ['tank', 'damage', 'support']
const DEFAULT_BAN_ENTRY = 'damage/tbd'
// 每支队伍每张图可禁用的英雄数（v0.2.3 之前只有 1 个）。
const MAX_BAN_SLOTS = 2

const parseBanEntry = entry => {
  const raw = Array.isArray(entry) ? entry[0] : entry
  const text = String(raw || DEFAULT_BAN_ENTRY).trim().toLowerCase()
  if (!text || !text.includes('/')) return { role: 'damage', hero: text || 'tbd' }

  const [role, hero] = text.split('/')

  return {
    role: BAN_ROLE_OPTIONS.includes(role) ? role : 'damage',
    hero: hero || 'tbd'
  }
}

const buildBanEntry = (role, hero) => `${role || 'damage'}/${hero || 'tbd'}`

const normalizeBanList = bans => (
  (Array.isArray(bans) ? bans : [])
    .slice(0, MAX_BAN_SLOTS)
    .filter(entry => {
      const parsed = parseBanEntry(entry)
      return parsed.hero && parsed.hero !== 'tbd'
    })
)

const getBanSlots = bans => Array.from(
  { length: MAX_BAN_SLOTS },
  (_, index) => parseBanEntry(bans?.[index] ?? DEFAULT_BAN_ENTRY)
)

const setBanSlot = (bans, slot, entry) => {
  const index = Math.max(0, Math.min(MAX_BAN_SLOTS - 1, Number(slot) || 0))
  const next = Array.from(
    { length: MAX_BAN_SLOTS },
    (_, slotIndex) => bans?.[slotIndex] ?? DEFAULT_BAN_ENTRY
  )
  next[index] = entry
  return next
}

const getTeam = (project, side) => {
  const teamId = project.currentMatch?.[`${side}Id`]
  return project.teams.find(team => team.id === teamId) || null
}

const getSceneSettings = (project, sceneId) => project.scenes?.settings?.[sceneId] || {}

const ensureSceneSettings = (draft, sceneId) => {
  if (!draft.scenes.settings[sceneId]) draft.scenes.settings[sceneId] = {}
  return draft.scenes.settings[sceneId]
}

const getMapLabel = (map, language) => (
  language === 'en' ? `${map.en} / ${map.modeEn}` : `${map.zh} / ${map.modeZh}`
)

const getPlayerRoleLabel = (player, language) => {
  const role = OW_ROLE_BY_ID[player?.role]
  if (!role) return player?.role || '-'
  return language === 'en' ? role.shortEn : role.shortZh
}

const getHeroLabel = (hero, language) => (
  language === 'en' ? hero.en : hero.zh
)

const getModeLabel = (mode, language) => (
  language === 'en' ? mode.enLabel : mode.label
)

const normalizeModeId = value => {
  const raw = String(value || '').trim().toLowerCase()
  if (OW_MAPS_BY_MODE[raw]) return raw
  if (raw.includes('escort')) return 'escort'
  if (raw.includes('hybrid')) return 'hybrid'
  if (raw.includes('push')) return 'push'
  if (raw.includes('flashpoint')) return 'flashpoint'
  if (raw.includes('clash')) return 'clash'
  return 'control'
}

const getTeamLabel = (team, fallback) => {
  if (!team) return fallback
  return `${team.shortName || fallback} / ${team.name || fallback}`
}

const getSeriesMapCount = match => getFormatMapCount(match)

const isDrawMap = map => ['DRAW', 'TIE'].includes(
  String(map?.winnerSide || map?.winner || '').trim().toUpperCase()
)

const getSeriesMapTotal = (match, mapLineup) => getFormatMapTotal(match, mapLineup)

const getMapEntryFromId = mapId => {
  const map = mapId ? (OW_MAP_BY_ID[mapId] || OW_MAP_OPTIONS[0]) : null
  return {
    mapId: map?.id || '',
    type: map?.mode || '',
    name: map?.en || '',
    image: map?.image || '',
    picker: '',
    winner: '',
    winnerSide: '',
    attackSide: '',
    bansA: [],
    bansB: [],
    banOrderMode: 'A_FIRST'
  }
}

const getMapLineupEntry = (match, index) => {
  const storedEntry = match.mapLineup?.[index]
  const fallbackMap = storedEntry
    ? getMapEntryFromId('')
    : index === Math.max(0, Number(match.currentMapIndex || 1) - 1) && match.currentMapId
      ? getMapEntryFromId(match.currentMapId)
      : getMapEntryFromId('')

  return {
    ...fallbackMap,
    ...(storedEntry || {}),
    type: storedEntry?.type ? normalizeModeId(storedEntry.type) : fallbackMap.type
  }
}

const ensureMapLineup = draft => {
  if (!Array.isArray(draft.currentMatch.mapLineup)) draft.currentMatch.mapLineup = []
  const totalMaps = getSeriesMapTotal(draft.currentMatch, draft.currentMatch.mapLineup)

  while (draft.currentMatch.mapLineup.length < totalMaps) {
    draft.currentMatch.mapLineup.push(getMapEntryFromId(''))
  }

  draft.currentMatch.mapLineup = draft.currentMatch.mapLineup.slice(0, totalMaps)
  draft.currentMatch.currentMapIndex = Math.max(1, Math.min(totalMaps, Number(draft.currentMatch.currentMapIndex) || 1))
  return draft.currentMatch.mapLineup
}

const updateMapLineupEntry = (draft, index, patch) => {
  const lineup = ensureMapLineup(draft)
  lineup[index] = {
    ...getMapLineupEntry(draft.currentMatch, index),
    ...(lineup[index] || {}),
    ...patch
  }

  ensureMapLineup(draft)
}

const setCurrentMapIndex = (draft, index) => {
  // 切换赛制后先把地图条数收敛到新赛制，再计算当前图 / 比分，
  // 避免 BO2 仍按旧 Bo5 的 5 张图统计。
  ensureMapLineup(draft)
  const totalMaps = getSeriesMapTotal(draft.currentMatch, draft.currentMatch.mapLineup)
  const nextIndex = Math.max(1, Math.min(totalMaps, Number(index) || 1))
  const entry = getMapLineupEntry(draft.currentMatch, nextIndex - 1)

  draft.currentMatch.currentMapIndex = nextIndex
  draft.currentMatch.currentRoundLabel = `MAP ${nextIndex}`
  draft.currentMatch.currentMapId = entry.mapId || ''
  // 保留两个槽位的原始顺序（空槽位用 damage/tbd 占位），
  // 这样导播在“实时 Ban”面板里清掉第 1 个 Ban 不会把第 2 个顶上来。
  draft.currentMatch.bansA = (Array.isArray(entry.bansA) ? entry.bansA : []).slice(0, MAX_BAN_SLOTS)
  draft.currentMatch.bansB = (Array.isArray(entry.bansB) ? entry.bansB : []).slice(0, MAX_BAN_SLOTS)
  draft.currentMatch.banOrderMode = entry.banOrderMode || 'A_FIRST'
  draft.currentMatch.hud = {
    ...(draft.currentMatch.hud || {}),
    showBanPhase: false
  }
}

const getTeamSideOptions = (project, text) => {
  const teamA = getTeam(project, 'teamA')
  const teamB = getTeam(project, 'teamB')

  return [
    { value: '', label: text.empty },
    { value: 'A', label: getTeamLabel(teamA, 'Team A') },
    { value: 'B', label: getTeamLabel(teamB, 'Team B') }
  ]
}

const getHeroOptionsByRole = role => OW_HEROES_BY_ROLE[role || 'damage'] || []

export {
  BAN_ROLE_OPTIONS,
  DEFAULT_BAN_ENTRY,
  MAX_BAN_SLOTS,
  parseBanEntry,
  buildBanEntry,
  normalizeBanList,
  getBanSlots,
  setBanSlot,
  getTeam,
  getSceneSettings,
  ensureSceneSettings,
  getMapLabel,
  getPlayerRoleLabel,
  getHeroLabel,
  getModeLabel,
  normalizeModeId,
  getTeamLabel,
  getSeriesMapCount,
  getSeriesMapTotal,
  isDrawMap,
  getMapEntryFromId,
  getMapLineupEntry,
  ensureMapLineup,
  updateMapLineupEntry,
  setCurrentMapIndex,
  getTeamSideOptions,
  getHeroOptionsByRole
}
