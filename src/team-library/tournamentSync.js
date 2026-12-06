/**
 * WTC 系列赛同步（素材仓库）。
 *
 * 流程：
 *   1. WTC 系列赛详情页点击「导播台」→ 服务端生成一次性导播包；
 *   2. 新窗口打开 https://owbt.../?tournament=<packageId>#library；
 *   3. OWBT 启动时读取 ?tournament，从 /api/broadcast/package/<id> 拉取；
 *   4. 把该系列赛的全部队伍 / 选手合并进本地素材仓库，并记录系列赛分组；
 *   5. 成功后从地址栏移除参数，避免 OBS 刷新时重复导入。
 */

import { loadLibraryTeams, saveLibraryTeams } from './teamLibraryStorage'
import {
  getLibraryTeamIdentity,
  normalizeLibraryTeam,
  normalizeLibraryPlayer
} from './teamLibraryModel'
import {
  loadSeriesRegistry,
  saveSeriesRegistry,
  upsertSeries
} from './seriesRegistry'

export const TOURNAMENT_PACKAGE_KIND = 'wtc-tournament-package-v1'
export const TOURNAMENT_PACKAGE_QUERY_KEY = 'tournament'
const LEGACY_QUERY_KEYS = ['pkg']
const FETCH_TIMEOUT_MS = 12000

const clean = value => String(value || '').trim()
const normalizeKey = value => clean(value).toLocaleLowerCase().replace(/\s+/g, ' ')
const createId = prefix => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

const getApiBase = () => {
  const raw = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_WTC_API_BASE : ''
  return clean(raw).replace(/\/+$/, '')
}

export const getTournamentPackageIdFromLocation = (location = typeof window !== 'undefined' ? window.location : null) => {
  if (!location) return ''
  try {
    const params = new URLSearchParams(location.search)
    return clean(params.get(TOURNAMENT_PACKAGE_QUERY_KEY)) || clean(params.get(LEGACY_QUERY_KEYS[0]))
  } catch {
    return ''
  }
}

export const clearTournamentPackageQuery = () => {
  if (typeof window === 'undefined') return
  try {
    const url = new URL(window.location.href)
    url.searchParams.delete(TOURNAMENT_PACKAGE_QUERY_KEY)
    LEGACY_QUERY_KEYS.forEach(key => url.searchParams.delete(key))
    const next = `${url.pathname}${url.search}${url.hash}`
    window.history.replaceState(null, '', next)
  } catch {
    // 忽略：地址栏清理失败不应影响已经完成的导入。
  }
}

const validatePlayer = (player, teamName) => {
  const name = clean(player?.name)
  if (!name) return null
  const role = ['tank', 'damage', 'support'].includes(clean(player?.role).toLowerCase())
    ? clean(player.role).toLowerCase()
    : 'damage'

  return {
    sourcePlayerId: clean(player?.id),
    name,
    battleTag: clean(player?.battleTag),
    role,
    avatar: clean(player?.avatar),
    isCaptain: Boolean(player?.isCaptain),
    isSubstitute: Boolean(player?.isSubstitute),
    primaryHeroes: (Array.isArray(player?.primaryHeroes) ? player.primaryHeroes : [])
      .map(clean)
      .filter(Boolean)
      .slice(0, 3),
    teamName
  }
}

const normalizePackageTeam = (team, index) => {
  const name = clean(team?.name) || `Team ${index + 1}`
  const players = (Array.isArray(team?.players) ? team.players : [])
    .map(player => validatePlayer(player, name))
    .filter(Boolean)

  return {
    sourceTeamId: clean(team?.id),
    name,
    shortName: clean(team?.shortName),
    description: clean(team?.description),
    logo: clean(team?.logo),
    primaryColor: clean(team?.primaryColor),
    coach: clean(team?.coach),
    manager: clean(team?.manager),
    players
  }
}

export const parseTournamentPackage = raw => {
  const payload = typeof raw === 'string' ? JSON.parse(raw) : raw
  if (payload?.kind !== TOURNAMENT_PACKAGE_KIND) {
    throw new Error('这不是 WTC 导播包。')
  }

  const tournament = payload?.tournament || {}
  const tournamentId = clean(tournament?.id || payload?.source?.tournamentId)
  if (!tournamentId) throw new Error('导播包缺少系列赛 ID。')

  const teams = (Array.isArray(payload?.teams) ? payload.teams : [])
    .map(normalizePackageTeam)
    .filter(team => team.sourceTeamId || team.name)

  return {
    kind: TOURNAMENT_PACKAGE_KIND,
    schemaVersion: clean(payload?.schemaVersion),
    createdAt: clean(payload?.createdAt),
    tournament: {
      id: tournamentId,
      name: clean(tournament?.name) || 'WTC 系列赛',
      description: clean(tournament?.description),
      status: clean(tournament?.status),
      round: clean(tournament?.round),
      startedAt: clean(tournament?.startedAt),
      endedAt: clean(tournament?.endedAt)
    },
    teams
  }
}

export const fetchTournamentPackage = async packageId => {
  const id = clean(packageId)
  if (!id) throw new Error('缺少导播包 ID。')

  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)

  try {
    const response = await fetch(`${getApiBase()}/api/broadcast/package/${encodeURIComponent(id)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal
    })

    if (!response.ok) {
      const message = response.status === 404
        ? '导播包不存在或已过期，请回到 WTC 重新点击「导播台」。'
        : `导播台数据加载失败（HTTP ${response.status}）。`
      const error = new Error(message)
      error.status = response.status
      throw error
    }

    return parseTournamentPackage(await response.json())
  } finally {
    window.clearTimeout(timer)
  }
}

const pickUniqueShortName = (preferred, usedKeys) => {
  const base = Array.from(clean(preferred) || 'TEAM').slice(0, 4).join('').toUpperCase()
  let candidate = base
  let suffix = 2

  while (usedKeys.has(normalizeKey(candidate))) {
    candidate = `${base.slice(0, 3)}${suffix}`
    suffix += 1
  }

  usedKeys.add(normalizeKey(candidate))
  return candidate
}

const findExistingPlayer = (player, existingPlayers) => {
  const sourceId = clean(player.sourcePlayerId)
  const battleTag = normalizeKey(player.battleTag)
  const name = normalizeKey(player.name)
  const role = normalizeKey(player.role)

  return existingPlayers.find(existing => {
    if (sourceId && clean(existing.sourcePlayerId) === sourceId) return true
    if (battleTag && normalizeKey(existing.battleTag) === battleTag) return true
    return Boolean(name && normalizeKey(existing.name) === name && normalizeKey(existing.role) === role)
  }) || null
}

const mergePlayers = (incomingPlayers, existingPlayers, recordId) => {
  const merged = incomingPlayers.map((player, index) => {
    const previous = findExistingPlayer(player, existingPlayers)
    return normalizeLibraryPlayer({
      ...player,
      id: previous?.id || createId('library-player'),
      sourcePlayerId: player.sourcePlayerId || previous?.sourcePlayerId,
      avatar: player.avatar || previous?.avatar,
      portraitXPct: previous?.portraitXPct,
      primaryHeroes: player.primaryHeroes.length ? player.primaryHeroes : previous?.primaryHeroes,
      isCaptain: player.isCaptain || previous?.isCaptain,
      isSubstitute: player.isSubstitute ?? previous?.isSubstitute
    }, recordId, index)
  })

  // 本地已有、但本次导播包没有的选手保留在仓库里（可能是导播自己补的解说资料）。
  const incomingIds = new Set(merged.map(player => clean(player.sourcePlayerId)).filter(Boolean))
  const incomingNames = new Set(merged.map(player => normalizeKey(player.name)))
  existingPlayers.forEach(player => {
    const sourceId = clean(player.sourcePlayerId)
    if (sourceId && incomingIds.has(sourceId)) return
    if (!sourceId && incomingNames.has(normalizeKey(player.name))) return
    merged.push(normalizeLibraryPlayer(player, recordId, merged.length))
  })

  const priority = player => (player.isCaptain ? 0 : player.isSubstitute ? 2 : 1)
  return merged
    .map((player, index) => ({ player, index }))
    .sort((left, right) => priority(left.player) - priority(right.player) || left.index - right.index)
    .map(entry => entry.player)
}

const findExistingTeam = (team, existingTeams) => {
  const sourceId = clean(team.sourceTeamId)
  if (sourceId) {
    const matched = existingTeams.find(item => clean(item.sourceTeamId) === sourceId)
    if (matched) return matched
  }

  const identity = getLibraryTeamIdentity(team)
  if (!identity) return null
  return existingTeams.find(item => getLibraryTeamIdentity(item) === identity) || null
}

export const importTournamentPackageToLibrary = async (payload, options = {}) => {
  const packageData = parseTournamentPackage(payload)
  const tournament = packageData.tournament
  const now = new Date().toISOString()
  const existingTeams = await loadLibraryTeams()

  // 先生成所有本地记录，再统一写入，避免导入中途失败留下半套资料。
  const usedShortNames = new Set(
    existingTeams.map(team => normalizeKey(team.shortName)).filter(Boolean)
  )
  const claimedExistingIds = new Set()
  const records = []
  let created = 0
  let updated = 0

  packageData.teams.forEach((team, index) => {
    const existing = findExistingTeam(
      team,
      existingTeams.filter(item => !claimedExistingIds.has(item.id))
    )
    if (existing) {
      claimedExistingIds.add(existing.id)
      updated += 1
    } else {
      created += 1
    }

    if (existing?.shortName) usedShortNames.delete(normalizeKey(existing.shortName))

    const recordId = existing?.id || `wtc-team-${clean(team.sourceTeamId) || createId('team')}`
    const tournamentIds = [
      ...(existing?.sourceTournamentIds || []),
      tournament.id
    ]

    const record = normalizeLibraryTeam({
      ...existing,
      ...team,
      id: recordId,
      sourceTeamId: team.sourceTeamId || existing?.sourceTeamId,
      sourceTournamentIds: [...new Set(tournamentIds)],
      lastSyncedTournamentId: tournament.id,
      lastSyncedAt: now,
      shortName: pickUniqueShortName(team.shortName || team.name, usedShortNames),
      logo: team.logo || existing?.logo,
      primaryColor: team.primaryColor || existing?.primaryColor,
      description: team.description || existing?.description,
      coach: team.coach || existing?.coach,
      manager: team.manager || existing?.manager,
      players: mergePlayers(team.players, existing?.players || [], recordId),
      createdAt: existing?.createdAt || now,
      updatedAt: now
    }, index)

    records.push(record)
  })

  if (records.length) await saveLibraryTeams(records)

  const registry = loadSeriesRegistry()
  const nextRegistry = upsertSeries(registry, {
    id: tournament.id,
    name: tournament.name,
    description: tournament.description,
    status: tournament.status,
    round: tournament.round,
    teamIds: records.map(record => record.id),
    playerCount: records.reduce((total, record) => total + record.players.length, 0),
    packageId: clean(options.packageId),
    importedAt: now,
    updatedAt: now
  })
  saveSeriesRegistry(nextRegistry)

  return {
    tournament,
    teams: records,
    created,
    updated,
    playerCount: records.reduce((total, record) => total + record.players.length, 0),
    registry: nextRegistry
  }
}

export const syncTournamentFromPackageId = async packageId => {
  const payload = await fetchTournamentPackage(packageId)
  const result = await importTournamentPackageToLibrary(payload, { packageId })
  return result
}
