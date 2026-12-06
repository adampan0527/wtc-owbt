/**
 * 赛制（系列赛制）定义。
 *
 * 历史项目只在 currentMatch.ft 里存「先到几胜」：
 *   ft=1 → 1 局定胜负；ft=2 → 三局两胜；ft=3 → 五局三胜；ft=4 → 七局四胜。
 *
 * 新增「两局积分赛」（BO2）：打满 2 张图，每张图胜者积 1 分，
 * 最终 1:1 允许平局。它与 ft=2 的三局两胜语义不同，因此用
 * seriesFormat 显式区分；旧项目没有 seriesFormat 时继续按 ft 推导。
 */

const clean = value => String(value || '').trim()

export const SERIES_FORMATS = Object.freeze({
  FT1: { key: 'FT1', label: 'FT1', maps: 1, wins: 1, allowDraw: false, titleZh: '1 局定胜负', titleEn: 'First to 1' },
  FT2: { key: 'FT2', label: 'FT2', maps: 3, wins: 2, allowDraw: false, titleZh: '三局两胜', titleEn: 'First to 2' },
  BO2: { key: 'BO2', label: 'BO2', maps: 2, wins: 2, allowDraw: true, titleZh: '两局积分赛', titleEn: 'Two-map points' },
  FT3: { key: 'FT3', label: 'FT3', maps: 5, wins: 3, allowDraw: false, titleZh: '五局三胜', titleEn: 'First to 3' },
  FT4: { key: 'FT4', label: 'FT4', maps: 7, wins: 4, allowDraw: false, titleZh: '七局四胜', titleEn: 'First to 4' }
})

export const SERIES_FORMAT_OPTIONS = Object.freeze([
  SERIES_FORMATS.FT1,
  SERIES_FORMATS.FT2,
  SERIES_FORMATS.BO2,
  SERIES_FORMATS.FT3,
  SERIES_FORMATS.FT4
])

const FORMAT_BY_WINS = Object.freeze({
  1: SERIES_FORMATS.FT1,
  2: SERIES_FORMATS.FT2,
  3: SERIES_FORMATS.FT3,
  4: SERIES_FORMATS.FT4
})

const DEFAULT_FORMAT = SERIES_FORMATS.FT3

export const getSeriesFormatKey = match => {
  const explicit = clean(match?.seriesFormat).toUpperCase()
  if (SERIES_FORMATS[explicit]) return explicit

  const ft = Number(match?.ft)
  return FORMAT_BY_WINS[ft]?.key || DEFAULT_FORMAT.key
}

export const getSeriesFormat = match => SERIES_FORMATS[getSeriesFormatKey(match)] || DEFAULT_FORMAT

export const getSeriesFormatLabel = match => getSeriesFormat(match).label

export const getSeriesFormatTitle = (match, language = 'zh') => {
  const format = getSeriesFormat(match)
  return language === 'en' ? format.titleEn : format.titleZh
}

export const getSeriesMapCount = match => getSeriesFormat(match).maps

export const isDrawSeriesAllowed = match => getSeriesFormat(match).allowDraw

/**
 * 实际需要渲染的地图条数。
 * 常规赛制每出现一张平局图就补一张；两局积分赛固定 2 张图，不补图。
 */
export const getSeriesMapTotal = (match, mapLineup) => {
  const format = getSeriesFormat(match)
  const baseTotal = format.maps
  if (format.allowDraw) return baseTotal
  if (!Array.isArray(mapLineup) || !mapLineup.length) return baseTotal

  let total = baseTotal
  for (let index = 0; index < Math.min(mapLineup.length, baseTotal); index += 1) {
    const result = String(mapLineup[index]?.winnerSide || mapLineup[index]?.winner || '').trim().toUpperCase()
    if (result === 'DRAW' || result === 'TIE') total += 1
  }

  return total
}

export const getSeriesFormatPatch = key => {
  const format = SERIES_FORMATS[clean(key).toUpperCase()] || DEFAULT_FORMAT
  return {
    seriesFormat: format.key,
    ft: format.wins
  }
}
