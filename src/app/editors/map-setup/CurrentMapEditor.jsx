import { useState } from 'react'
import {
  OW_DEFAULT_EVENT_MAP_POOL,
  OW_GAME_MODE_OPTIONS,
  OW_MAP_BY_ID,
  OW_MAPS_BY_MODE
} from '../../../data/overwatch'
import { FT_OPTIONS } from '../../../match/defaultMatch'
import {
  getSeriesFormatKey,
  getSeriesFormatLabel,
  getSeriesFormatPatch,
  isDrawSeriesAllowed
} from '../../../match/seriesFormat'
import styles from '../shared/SceneEditor.styles.js'
import { getMapEditorCopy } from '../shared/editorCopy'
import { EditorDialog, Field, Panel, SegmentedControl, Stepper, ToggleField } from '../shared/editorControls'
import {
  BAN_ROLE_OPTIONS,
  DEFAULT_BAN_ENTRY,
  buildBanEntry,
  getBanSlots,
  setBanSlot,
  ensureMapLineup,
  ensureSceneSettings,
  getHeroLabel,
  getHeroOptionsByRole,
  getMapLineupEntry,
  getModeLabel,
  getPlayerRoleLabel,
  getSceneSettings,
  getSeriesMapTotal,
  getTeamSideOptions,
  normalizeBanList,
  parseBanEntry,
  setCurrentMapIndex,
  updateMapLineupEntry
} from '../shared/editorHelpers'

const getWinnerSide = map => String(map?.winnerSide || map?.winner || '').trim().toUpperCase()

const getMapNameLabel = (map, language) => (
  language === 'en' ? map.en : map.zh
)

const recalculateScoreFromLineup = draft => {
  const lineup = ensureMapLineup(draft)
  draft.currentMatch.score.teamA = lineup.filter(map => getWinnerSide(map) === 'A').length
  draft.currentMatch.score.teamB = lineup.filter(map => getWinnerSide(map) === 'B').length

  // 两局积分赛 1:1 时没有胜者，清掉之前可能写入的 winnerTeamId，
  // 否则结果场景会优先显示旧胜者而不是 DRAW。
  if (
    isDrawSeriesAllowed(draft.currentMatch)
    && draft.currentMatch.score.teamA === draft.currentMatch.score.teamB
  ) {
    draft.currentMatch.result = {
      ...(draft.currentMatch.result || {}),
      winnerTeamId: '',
      winnerSide: ''
    }
  }
}

const getDefaultMapPoolForMode = modeId => [...(OW_DEFAULT_EVENT_MAP_POOL[modeId] || [])]

const getConfiguredMapsForMode = (settings, modeId) => {
  const storedPool = settings.eventMapPool?.[modeId]
  const mapIds = Array.isArray(storedPool) && storedPool.length
    ? storedPool
    : getDefaultMapPoolForMode(modeId)

  return mapIds
    .map(mapId => OW_MAP_BY_ID[mapId])
    .filter(Boolean)
}

const getMapEntryFromOption = map => ({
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
})

function CurrentMapEditor({ project, copy, text, language, activeSection = 'pool', onUpdateProject }) {
  const [expandedBanIndex, setExpandedBanIndex] = useState(null)
  const [mapPoolDialog, setMapPoolDialog] = useState(null)
  const editorTab = activeSection === 'pool' ? 'pool' : 'flow'
  const settings = getSceneSettings(project, 'current-map')
  const mapText = getMapEditorCopy(language)
  const emptyLabel = language === 'en' ? 'Blank' : '留空'
  const totalMaps = getSeriesMapTotal(project.currentMatch, project.currentMatch.mapLineup)
  const seriesFormatKey = getSeriesFormatKey(project.currentMatch)
  const currentIndex = Math.max(1, Math.min(totalMaps, Number(project.currentMatch.currentMapIndex) || 1))
  const teamOptions = getTeamSideOptions(project, text)
  const winnerOptions = [...teamOptions, { value: 'DRAW', label: mapText.draw }]
  const metaMode = settings.mapMetaDisplayMode || 'RESULT'
  const banDisplayMode = settings.mapBanDisplayMode || 'HIDE'
  const scoreReadout = `${project.currentMatch.score.teamA} : ${project.currentMatch.score.teamB}`
  const enabledModeOptions = OW_GAME_MODE_OPTIONS.filter(mode => settings.enabledMapTypes?.[mode.value] !== false)
  const flowModeOptions = enabledModeOptions.length ? enabledModeOptions : OW_GAME_MODE_OPTIONS
  const poolModeSummaries = OW_GAME_MODE_OPTIONS.map(mode => {
    const storedPool = settings.eventMapPool?.[mode.value]
    const selectedPool = Array.isArray(storedPool) && storedPool.length
      ? storedPool
      : getDefaultMapPoolForMode(mode.value)
    const enabled = settings.enabledMapTypes?.[mode.value] !== false

    return {
      enabled,
      label: getModeLabel(mode, language),
      mapCount: selectedPool.length,
      modeId: mode.value
    }
  })
  const enabledPoolMapCount = poolModeSummaries.reduce((total, summary) => (
    summary.enabled ? total + summary.mapCount : total
  ), 0)
  const totalPoolMapCount = poolModeSummaries.reduce((total, summary) => total + summary.mapCount, 0)

  const updateMapEntry = (index, patch, options = {}) => {
    onUpdateProject(draft => {
      updateMapLineupEntry(draft, index, patch)

      if (index + 1 === Number(draft.currentMatch.currentMapIndex || 1)) {
        const nextEntry = getMapLineupEntry(draft.currentMatch, index)
        draft.currentMatch.currentMapId = nextEntry.mapId || ''
        draft.currentMatch.bansA = (Array.isArray(nextEntry.bansA) ? nextEntry.bansA : []).slice(0, 2)
        draft.currentMatch.bansB = (Array.isArray(nextEntry.bansB) ? nextEntry.bansB : []).slice(0, 2)
        draft.currentMatch.banOrderMode = nextEntry.banOrderMode || 'A_FIRST'
      }

      if (options.recalculateScore) recalculateScoreFromLineup(draft)
    })
  }

  const updateMapBanEntry = (index, side, slot, patch) => {
    const entry = getMapLineupEntry(project.currentMatch, index)
    const key = side === 'B' ? 'bansB' : 'bansA'
    const parsed = getBanSlots(entry[key])[slot] || parseBanEntry(DEFAULT_BAN_ENTRY)
    const next = {
      ...parsed,
      ...patch
    }

    updateMapEntry(index, {
      [key]: setBanSlot(entry[key], slot, buildBanEntry(next.role, next.hero))
    })
  }

  const applyLiveBansToMap = index => {
    updateMapEntry(index, {
      // 保留槽位顺序（含 damage/tbd 占位），避免第 2 个 Ban 被顶到第 1 槽。
      bansA: (Array.isArray(project.currentMatch.bansA) ? project.currentMatch.bansA : []).slice(0, 2),
      bansB: (Array.isArray(project.currentMatch.bansB) ? project.currentMatch.bansB : []).slice(0, 2),
      banOrderMode: project.currentMatch.banOrderMode || 'A_FIRST'
    })
  }

  const clearMapBans = index => {
    updateMapEntry(index, {
      bansA: [],
      bansB: [],
      banOrderMode: 'A_FIRST'
    })
  }

  const updateMapPool = (modeId, nextMapIds) => {
    onUpdateProject(draft => {
      const currentMapSettings = ensureSceneSettings(draft, 'current-map')
      currentMapSettings.eventMapPool = {
        ...(currentMapSettings.eventMapPool || {}),
        [modeId]: nextMapIds
      }
    })
  }

  const resetMapPoolMode = modeId => {
    onUpdateProject(draft => {
      const currentMapSettings = ensureSceneSettings(draft, 'current-map')
      currentMapSettings.eventMapPool = {
        ...(currentMapSettings.eventMapPool || {}),
        [modeId]: getDefaultMapPoolForMode(modeId)
      }
      currentMapSettings.enabledMapTypes = {
        ...(currentMapSettings.enabledMapTypes || {}),
        [modeId]: true
      }
    })
  }

  const performResetEventMapPool = () => {
    onUpdateProject(draft => {
      const currentMapSettings = ensureSceneSettings(draft, 'current-map')
      currentMapSettings.eventMapPool = Object.fromEntries(
        OW_GAME_MODE_OPTIONS.map(mode => [mode.value, getDefaultMapPoolForMode(mode.value)])
      )
      currentMapSettings.enabledMapTypes = Object.fromEntries(
        OW_GAME_MODE_OPTIONS.map(mode => [mode.value, true])
      )
    })
    setMapPoolDialog(null)
  }

  const resetEventMapPool = () => {
    setMapPoolDialog({
      title: mapText.resetPoolTitle,
      kicker: mapText.mapPool,
      message: mapText.resetPoolMessage,
      tone: 'danger',
      confirmLabel: mapText.resetPool,
      cancelLabel: mapText.cancel,
      onConfirm: performResetEventMapPool,
      onCancel: () => setMapPoolDialog(null)
    })
  }

  const toggleMapPoolMode = (modeId, enabled) => {
    onUpdateProject(draft => {
      const currentMapSettings = ensureSceneSettings(draft, 'current-map')
      currentMapSettings.enabledMapTypes = {
        ...(currentMapSettings.enabledMapTypes || {}),
        [modeId]: enabled
      }
    })
  }

  return (
    <div className={styles.mapSetupDesk}>
      <div className={styles.mapSetupWorkspace}>
        <div className={styles.mapSetupRail}>
          <Panel title={mapText.matchControl} className={styles.mapControlPanel}>
            <div className={styles.mapSetupStatusStrip}>
              <div>
                <span>{mapText.format}</span>
                <strong>{getSeriesFormatLabel(project.currentMatch)}</strong>
              </div>
              <div>
                <span>{mapText.current}</span>
                <strong>{mapText.mapNumber(currentIndex)}</strong>
              </div>
              <div>
                <span>{mapText.score}</span>
                <strong>{scoreReadout}</strong>
              </div>
              <div>
                <span>{mapText.total}</span>
                <strong>{totalMaps}</strong>
              </div>
            </div>

            <div className={styles.mapCurrentGrid}>
              <div className={styles.twoCol}>
                <Field label={copy.ft}>
                  <select
                    value={seriesFormatKey}
                    onChange={event => onUpdateProject(draft => {
                      Object.assign(draft.currentMatch, getSeriesFormatPatch(event.target.value))
                      const nextIndex = Math.min(
                        Number(draft.currentMatch.currentMapIndex) || 1,
                        getSeriesMapTotal(draft.currentMatch, draft.currentMatch.mapLineup)
                      )
                      setCurrentMapIndex(draft, nextIndex)
                      recalculateScoreFromLineup(draft)
                    })}
                  >
                    {FT_OPTIONS.map(option => (
                      <option key={option.key} value={option.key}>{option.label}</option>
                    ))}
                  </select>
                  {seriesFormatKey === 'BO2' && (
                    <small className={styles.formatHint}>
                      {language === 'zh' ? '打满 2 局，1:1 允许平局' : 'Two maps; 1:1 draw allowed'}
                    </small>
                  )}
                </Field>

                <Field label={text.currentMapIndex}>
                  <Stepper
                    value={currentIndex}
                    min={1}
                    max={totalMaps}
                    onChange={value => onUpdateProject(draft => {
                      setCurrentMapIndex(draft, value)
                    })}
                  />
                </Field>
              </div>

            </div>

            {editorTab === 'pool' && (
              <div className={styles.mapControlSection}>
                <div className={styles.mapControlReadout}>
                  <span>{mapText.officialPoolMatrix}</span>
                  <strong>{mapText.typeCount(enabledModeOptions.length, OW_GAME_MODE_OPTIONS.length)}</strong>
                </div>
                <div className={styles.mapPoolSummaryGrid}>
                  <div>
                    <span>{mapText.activeMaps}</span>
                    <strong>{enabledPoolMapCount}/{totalPoolMapCount}</strong>
                  </div>
                  <div>
                    <span>{mapText.typeStatus}</span>
                    <strong>{mapText.enabledTypes(enabledModeOptions.length)}</strong>
                  </div>
                </div>
                <div className={styles.mapPoolTypeMatrix}>
                  {poolModeSummaries.map(summary => (
                    <button
                      type="button"
                      className={summary.enabled ? styles.mapPoolTypeOn : styles.mapPoolTypeOff}
                      key={summary.modeId}
                      onClick={() => toggleMapPoolMode(summary.modeId, !summary.enabled)}
                    >
                      <span>{summary.label}</span>
                      <strong>{summary.mapCount}</strong>
                      <em>{summary.enabled ? mapText.on : mapText.off}</em>
                    </button>
                  ))}
                </div>
                <ToggleField
                  label={text.showCurrent}
                  checked={Boolean(settings.showOverviewCurrent)}
                  onChange={checked => onUpdateProject(draft => {
                    ensureSceneSettings(draft, 'current-map').showOverviewCurrent = checked
                  })}
                />
                <button type="button" className={styles.dangerButton} onClick={resetEventMapPool}>{mapText.resetPool}</button>
              </div>
            )}

            {editorTab === 'flow' && (
              <div className={styles.mapControlSection}>
                <Field label={text.metaMode}>
                  <SegmentedControl
                    value={metaMode}
                    options={[
                      { value: 'CLEAN', label: text.clean },
                      { value: 'RESULT', label: text.result },
                      { value: 'FULL', label: text.full }
                    ]}
                    onChange={value => onUpdateProject(draft => {
                      ensureSceneSettings(draft, 'current-map').mapMetaDisplayMode = value
                    })}
                  />
                </Field>

                <Field label={text.banMode}>
                  <SegmentedControl
                    value={banDisplayMode}
                    options={[
                      { value: 'SHOW', label: text.show },
                      { value: 'HIDE', label: text.hide }
                    ]}
                    onChange={value => onUpdateProject(draft => {
                      ensureSceneSettings(draft, 'current-map').mapBanDisplayMode = value
                    })}
                  />
                </Field>
              </div>
            )}
          </Panel>

        </div>

        <div className={styles.mapSetupStage}>
          {editorTab === 'pool' && (
            <Panel title={text.mapPool} className={styles.mapPoolPanel}>
              <div className={styles.mapPoolModeGrid}>
                {OW_GAME_MODE_OPTIONS.map(mode => {
                  const mapsForMode = OW_MAPS_BY_MODE[mode.value] || []
                  const storedPool = settings.eventMapPool?.[mode.value]
                  const selectedPool = Array.isArray(storedPool) && storedPool.length
                    ? storedPool
                    : getDefaultMapPoolForMode(mode.value)
                  const enabled = settings.enabledMapTypes?.[mode.value] !== false
                  const modeLabel = getModeLabel(mode, language)

                  return (
                    <div
                      className={[
                        styles.mapPoolModeCard,
                        enabled ? '' : styles.mapPoolModeDisabled
                      ].filter(Boolean).join(' ')}
                      key={mode.value}
                    >
                      <div className={styles.mapPoolModeHeader}>
                        <ToggleField
                          className={styles.mapPoolModeToggle}
                          label={modeLabel}
                          language={language}
                          checked={enabled}
                          onChange={checked => toggleMapPoolMode(mode.value, checked)}
                        />
                        <span>{mapText.mapCount(selectedPool.length)}</span>
                      </div>

                      <div className={styles.mapPoolSlots}>
                        {selectedPool.map((mapId, slotIndex) => (
                          <div className={styles.mapPoolSlot} key={`${mode.value}-${slotIndex}`}>
                            <span>{slotIndex + 1}</span>
                            <select
                              value={mapId}
                              onChange={event => {
                                const next = [...selectedPool]
                                next[slotIndex] = event.target.value
                                updateMapPool(mode.value, next)
                              }}
                            >
                              {mapsForMode.map(map => (
                                <option key={map.id} value={map.id}>{getMapNameLabel(map, language)}</option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className={styles.dangerButton}
                              disabled={selectedPool.length <= 1}
                              onClick={() => updateMapPool(mode.value, selectedPool.filter((_, index) => index !== slotIndex))}
                            >
                              {mapText.delete}
                            </button>
                          </div>
                        ))}
                      </div>

                      <div className={styles.mapPoolActions}>
                        <button
                          type="button"
                          className={styles.primaryButton}
                          onClick={() => updateMapPool(mode.value, [...selectedPool, mapsForMode[0]?.id].filter(Boolean))}
                        >
                          {mapText.addMap}
                        </button>
                        <button type="button" onClick={() => resetMapPoolMode(mode.value)}>{mapText.reset}</button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </Panel>
          )}

          {editorTab === 'flow' && (
            <>
              <Panel title={text.mapFlow} className={styles.mapFlowPanel}>
              <div className={styles.mapFlowHeader}>
                <span>{mapText.map}</span>
                <span>{mapText.mode}</span>
                <span>{mapText.name}</span>
                <span>{mapText.pick}</span>
                <span>{mapText.winner}</span>
                <span>{mapText.ban}</span>
              </div>
              <div className={styles.mapLineup}>
                {Array.from({ length: totalMaps }).map((_, index) => {
                  const entry = getMapLineupEntry(project.currentMatch, index)
                  const selectedMap = OW_MAP_BY_ID[entry.mapId] || null
                  const mapMode = entry.type || selectedMap?.mode || ''
                  const mapsForMode = mapMode ? getConfiguredMapsForMode(settings, mapMode) : []
                  const selectedMapInPool = mapsForMode.some(map => map.id === selectedMap?.id)
                  const rowModeOptions = flowModeOptions.some(mode => mode.value === mapMode)
                    ? flowModeOptions
                    : [
                        OW_GAME_MODE_OPTIONS.find(mode => mode.value === mapMode),
                        ...flowModeOptions
                      ].filter(Boolean)
                  const isCurrent = currentIndex === index + 1
                  const rowWinner = getWinnerSide(entry)
                  const rowBanCount = normalizeBanList(entry.bansA).length + normalizeBanList(entry.bansB).length

                  const banSlotsA = getBanSlots(entry.bansA)
                  const banSlotsB = getBanSlots(entry.bansB)
                  const definedBansA = normalizeBanList(entry.bansA).length
                  const definedBansB = normalizeBanList(entry.bansB).length
                  const isBanExpanded = expandedBanIndex === index

                  return (
                    <div
                      className={[
                        styles.mapRow,
                        isCurrent ? styles.currentMapRow : '',
                        rowWinner ? styles.mapRowSettled : ''
                      ].filter(Boolean).join(' ')}
                      key={`map-${index}`}
                    >
                      <div className={styles.mapMainRow}>
                        <button
                          type="button"
                          className={[
                            styles.mapIndexButton,
                            isCurrent ? styles.mapIndexButtonActive : ''
                          ].filter(Boolean).join(' ')}
                          aria-current={isCurrent ? 'true' : undefined}
                          onClick={() => onUpdateProject(draft => setCurrentMapIndex(draft, index + 1))}
                        >
                          {isCurrent ? mapText.live : mapText.mapNumber(index + 1)}
                        </button>

                        <select
                          value={mapMode}
                          onChange={event => {
                            const nextMode = event.target.value
                            updateMapEntry(index, {
                              type: nextMode,
                              mapId: '',
                              name: '',
                              image: ''
                            })
                          }}
                        >
                          <option value="">{emptyLabel}</option>
                          {rowModeOptions.map(mode => (
                            <option key={mode.value} value={mode.value}>{getModeLabel(mode, language)}</option>
                          ))}
                        </select>

                        <select
                          value={selectedMapInPool ? selectedMap.id : ''}
                          onChange={event => {
                            const nextMap = OW_MAP_BY_ID[event.target.value]
                            updateMapEntry(
                              index,
                              nextMap
                                ? getMapEntryFromOption(nextMap)
                                : { mapId: '', name: '', image: '' },
                              nextMap ? { recalculateScore: true } : undefined
                            )
                          }}
                          disabled={!mapMode}
                        >
                          <option value="">{emptyLabel}</option>
                          {mapsForMode.map(map => (
                            <option key={map.id} value={map.id}>{getMapNameLabel(map, language)}</option>
                          ))}
                        </select>

                        <select value={entry.picker || ''} onChange={event => updateMapEntry(index, { picker: event.target.value })}>
                          {teamOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                        </select>

                        <select
                          className={rowWinner ? styles.mapWinnerSelect : ''}
                          value={entry.winnerSide || entry.winner || ''}
                          onChange={event => updateMapEntry(
                            index,
                            {
                              winner: event.target.value,
                              winnerSide: event.target.value,
                              ...(event.target.value === 'DRAW' ? { attackSide: '' } : {})
                            },
                            { recalculateScore: true }
                          )}
                        >
                          {winnerOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                        </select>

                        <button
                          type="button"
                          className={[
                            styles.mapBanButton,
                            isBanExpanded ? styles.mapBanButtonActive : '',
                            rowBanCount ? styles.mapBanFilled : ''
                          ].filter(Boolean).join(' ')}
                          aria-expanded={isBanExpanded}
                          onClick={() => setExpandedBanIndex(isBanExpanded ? null : index)}
                        >
                          {isBanExpanded ? mapText.close : rowBanCount ? `${rowBanCount} ${mapText.ban}` : mapText.ban}
                        </button>
                      </div>

                      {isBanExpanded && (
                        <div className={styles.mapBanPanel}>
                          <div className={styles.mapBanToolbar}>
                            <div className={styles.sectionTitle}>{mapText.mapBan}</div>
                            <button
                              type="button"
                              onClick={() => updateMapEntry(index, {
                                banOrderMode: entry.banOrderMode === 'B_FIRST' ? 'A_FIRST' : 'B_FIRST'
                              })}
                            >
                              {mapText.order} {entry.banOrderMode === 'B_FIRST' ? mapText.bFirst : mapText.aFirst}
                            </button>
                            <button type="button" onClick={() => applyLiveBansToMap(index)}>{mapText.useLiveBans}</button>
                            <button type="button" className={styles.dangerButton} onClick={() => clearMapBans(index)}>{mapText.clearBans}</button>
                          </div>

                          <div className={styles.mapBanTeams}>
                            {[{ side: 'A', label: mapText.teamABan, slots: banSlotsA, defined: definedBansA },
                              { side: 'B', label: mapText.teamBBan, slots: banSlotsB, defined: definedBansB }].map(group => (
                              <div className={styles.mapBanTeamCard} key={group.side}>
                                <div className={styles.mapBanTeamHeader}>
                                  <span>{group.label}</span>
                                  <strong>{group.defined ? `${group.defined} / ${group.slots.length}` : mapText.tbd}</strong>
                                </div>
                                {group.slots.map((parsedBan, slot) => (
                                  <div
                                    className={`${styles.mapBanSlot} ${parsedBan.hero === 'tbd' ? styles.mapBanSlotEmpty : ''}`}
                                    key={`${group.side}-ban-${slot}`}
                                  >
                                    <span className={styles.mapBanSlotLabel}>{mapText.banSlot(slot + 1)}</span>
                                    <div className={styles.mapBanFields}>
                                      <select value={parsedBan.role} onChange={event => updateMapBanEntry(index, group.side, slot, { role: event.target.value, hero: 'tbd' })}>
                                        {BAN_ROLE_OPTIONS.map(role => <option key={role} value={role}>{getPlayerRoleLabel({ role }, language)}</option>)}
                                      </select>
                                      <select value={parsedBan.hero} onChange={event => updateMapBanEntry(index, group.side, slot, { hero: event.target.value })}>
                                        <option value="tbd">{mapText.tbd}</option>
                                        {getHeroOptionsByRole(parsedBan.role).map(hero => (
                                          <option key={hero.id} value={hero.id}>{getHeroLabel(hero, language)}</option>
                                        ))}
                                      </select>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </Panel>
            </>
          )}

        </div>
      </div>
      {mapPoolDialog && <EditorDialog {...mapPoolDialog} />}
    </div>
  )
}


export default CurrentMapEditor
