/**
 * WTC 系列赛与本地素材仓库的映射表。
 *
 * 队伍资料仍然存在 IndexedDB（teamLibraryStorage.js），这里只记录：
 *   - 导播导入过哪些 WTC 系列赛；
 *   - 每个系列赛包含哪些本地队伍 id；
 *   - 当前选中的系列赛。
 *
 * 单独放 localStorage 的原因：数据量小、需要被素材仓库页面和
 * 启动时的自动同步逻辑同时读取，且不参与队伍备份体积。
 */

const STORAGE_KEY = 'owbt.teamLibrary.series.v1'
export const SERIES_REGISTRY_SCHEMA_VERSION = 'owbt-series-registry-v1'

const clean = value => String(value || '').trim()
const unique = values => [...new Set((Array.isArray(values) ? values : []).map(clean).filter(Boolean))]

const normalizeSeries = (series, index = 0) => ({
  id: clean(series?.id),
  name: clean(series?.name) || `Series ${index + 1}`,
  description: clean(series?.description),
  status: clean(series?.status),
  round: clean(series?.round),
  teamIds: unique(series?.teamIds),
  playerCount: Math.max(0, Number(series?.playerCount) || 0),
  packageId: clean(series?.packageId),
  importedAt: clean(series?.importedAt),
  updatedAt: clean(series?.updatedAt) || new Date().toISOString()
})

export const createEmptySeriesRegistry = () => ({
  schemaVersion: SERIES_REGISTRY_SCHEMA_VERSION,
  activeSeriesId: '',
  series: []
})

export const normalizeSeriesRegistry = raw => {
  const source = raw && typeof raw === 'object' ? raw : {}
  const series = (Array.isArray(source.series) ? source.series : [])
    .map(normalizeSeries)
    .filter(item => Boolean(item.id))

  const activeSeriesId = clean(source.activeSeriesId)
  return {
    schemaVersion: SERIES_REGISTRY_SCHEMA_VERSION,
    activeSeriesId: series.some(item => item.id === activeSeriesId) ? activeSeriesId : '',
    series
  }
}

export const loadSeriesRegistry = () => {
  if (typeof window === 'undefined') return createEmptySeriesRegistry()
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    return stored ? normalizeSeriesRegistry(JSON.parse(stored)) : createEmptySeriesRegistry()
  } catch {
    return createEmptySeriesRegistry()
  }
}

export const saveSeriesRegistry = registry => {
  const normalized = normalizeSeriesRegistry(registry)
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized))
    } catch {
      // 浏览器禁用 localStorage 时静默降级：本次导入的队伍仍然可用，
      // 只是无法在刷新后恢复系列赛分组。
    }
  }
  return normalized
}

export const upsertSeries = (registry, series) => {
  const normalized = normalizeSeriesRegistry(registry)
  const nextSeries = normalizeSeries(series, normalized.series.length)
  const index = normalized.series.findIndex(item => item.id === nextSeries.id)
  const seriesList = index >= 0
    ? normalized.series.map((item, itemIndex) => (itemIndex === index ? nextSeries : item))
    : [...normalized.series, nextSeries]

  return normalizeSeriesRegistry({
    ...normalized,
    activeSeriesId: nextSeries.id,
    series: seriesList
  })
}

export const setActiveSeries = (registry, seriesId) => {
  const normalized = normalizeSeriesRegistry(registry)
  const nextId = clean(seriesId)
  return normalizeSeriesRegistry({
    ...normalized,
    activeSeriesId: normalized.series.some(item => item.id === nextId) ? nextId : ''
  })
}

export const getSeriesById = (registry, seriesId) => (
  normalizeSeriesRegistry(registry).series.find(item => item.id === clean(seriesId)) || null
)

export const getSeriesTeamIds = (registry, seriesId) => {
  const series = getSeriesById(registry, seriesId)
  return new Set(series?.teamIds || [])
}
