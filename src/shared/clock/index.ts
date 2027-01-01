export {
  clearsTangentWindow,
  planAgendaLeaders,
  segmentIntersectsRect,
  type AgendaLeaderAssignment,
  type AgendaLeaderCandidate,
  type AgendaLeaderLayoutResult,
  type AgendaLeaderPlan,
  type PlanAgendaLeadersParams,
  type Point
} from './agenda-leaders';
export {
  eventProgress,
  findConcurrentGroups,
  findCurrentEventGap,
  formatRemainingDuration,
  type ConcurrentGroup,
  type EventGap,
  type EventProgress,
  type TimestampInput
} from './agenda-playhead';
export {
  AGENDA_SIDES,
  AGENDA_SIDE_HYSTERESIS,
  agendaUpcomingMidpointAngles,
  chooseAgendaSide,
  panelNamedKey,
  type AgendaSide,
  type ChooseAgendaSideParams,
  type ResolvedAgendaSide
} from './agenda-side';
export {
  ALL_DAY_FONT_SIZE,
  ALL_DAY_PILL_GAP,
  ALL_DAY_PILL_HEIGHT,
  ALL_DAY_PILL_PADDING,
  ALL_DAY_PILL_STROKE,
  allDayEntries,
  planAllDayBand,
  type AllDayBandPlan,
  type AllDayEntry,
  type AllDayOverflowBadge,
  type AllDayPill
} from './all-day';
export {
  ARC_DURATION_BASELINE_SHIFT_RATIO,
  ARC_DURATION_INLINE_FANNING_PAD,
  ARC_DURATION_INLINE_SEPARATOR,
  INK_HEIGHT_RATIO,
  TITLE_EDGE_CLEARANCE,
  TITLE_FONT_SIZE_RATIO,
  TITLE_LINE_OFFSET_RATIO,
  TITLE_RADIUS_RATIO,
  TWO_LINE_MIN_SPAN_DEGREES,
  arcDurationFontSize,
  computeArcTitleLayout,
  fitDurationLine,
  fitInlineDuration,
  stackedDurationOffsets,
  type ArcTitleLayout,
  type StackedDurationOffsets
} from './arc-title-layout';
export {
  SWATCH_GAP,
  SWATCH_RESERVE,
  SWATCH_WIDTH,
  cardSwatchLayout,
  type CardSwatchLayout
} from './card-swatch';
export {
  HEADER_CLEAR_BAND_HEIGHT_UNITS,
  HEADER_CLEAR_HALF_WIDTH_UNITS,
  PANEL_LABEL_GUTTER_UNITS,
  clampCardBelowHeader,
  clampLabelPosition,
  defaultHeaderClearZone,
  faceClearanceLimit,
  headerClearanceLimit,
  horizontalAllowance,
  labelVerticalBand,
  labelWidthLimit,
  type ClockBox
} from './clamp-label';
export {
  ROLLING_WINDOW_LOOKAHEAD_HOURS,
  ROLLING_WINDOW_LOOKBEHIND_HOURS,
  angleForTime,
  calculateArcAngles,
  calculateTrueArcAngles,
  combineTitleWithEmoji,
  describeArc,
  elapsedEventIds,
  eventsToClockEvents,
  filterEventsForPeriod,
  getDayStart,
  getFetchWindow,
  getPeriodBounds,
  getPeriodStart,
  getRollingWindow,
  hasEventInProgress,
  normaliseAngle,
  parseEventTitle,
  polarToCartesian,
  roundCoord
} from './clock-utils';
export {
  adjustCompositeForContrast,
  adjustForContrast,
  compositeOver,
  contrastRatio,
  readableTextColor,
  relativeLuminance,
  textFlipCoverage
} from './contrast';
export {
  ARC_BAND_RATIO,
  DIAL_VIEWBOX_SIZE,
  EDGE_MARGIN
} from './dial-geometry';
export {
  formatCompactDate,
  formatFullDate,
  formatHeaderDate,
  formatLocaleDateTime,
  formatLocaleTime,
  formatNumericDate,
  isSameCalendarDay,
  type DateFormatStyle
} from './date-format';
export { formatEventDuration } from './duration';
// `emoji.ts` is deliberately absent. Its consumers — `clock-utils`, `pack-lines`, `fit-label` —
// are all inside this directory and import it directly, and re-exporting the pattern here put a
// top-level `new RegExp` in the barrel that esbuild would not tree-shake, carrying the whole
// sequence string into the *server* bundle even though `parseEventTitle` is dropped there.
export {
  computeDrainFraction,
  computeDrainMasks,
  computeDrainTextSplit,
  type DrainMasks,
  type OccludedSpan
} from './drain';
export {
  FEATHER_DEGREES,
  FEATHER_MAX_SPAN_RATIO,
  computeArcFeathers,
  type ArcFeathers,
  type FeatherSpan
} from './feather';
export {
  DURATION_FONT_RATIO,
  DURATION_MIN_FONT_SIZE,
  LINE_HEIGHT_RATIO,
  cardHeightForLineSizes,
  durationFontSize,
  fitLabelToClearedWidth,
  fitLabelToWidth,
  labelCardHeight,
  labelLineOffsets,
  labelLineOffsetsForSizes,
  type CardLine,
  type CardTextRun,
  type ClearedLabelLayout,
  type LabelLayout
} from './fit-label';
export { arcCharBudget, fitTitleToArc, type FitTitleResult } from './fit-title';
export {
  planOptionalLines,
  type GrowthOffer,
  type GrowthPlan
} from './grow-labels';
export {
  LABEL_MARGIN_KNEE_UNITS,
  PANEL_RESERVE_UNITS,
  labelMarginUnits,
  noticeFreeDialBox,
  type DrawingBox
} from './label-margin';
export {
  DISPLAY_LOCALES,
  DISPLAY_LOCALE_ENDONYMS,
  DISPLAY_LOCALE_TAGS,
  localeToBcp47,
  type DisplayLocale
} from './locale';
export {
  AGENDA_MODES,
  EVENT_GAP_CARD_ID,
  MIN_TIME_LINE_SCALE,
  PANEL_BOTTOM_ALL_DAY_WIDTH_UNITS,
  PANEL_BOTTOM_DEFAULT_WIDTH_UNITS,
  PANEL_BOTTOM_HEIGHT_UNITS,
  PANEL_CARD_FONT_SIZE,
  PANEL_CARD_GAP,
  PANEL_CARD_MAX_TITLE_LINES,
  PANEL_CARD_PADDING,
  PANEL_CARD_STROKE,
  PANEL_MODE_WIDTH,
  PANEL_NARROW_WIDTH_UNITS,
  PANEL_PROGRESS_BAR_HEIGHT,
  PANEL_SPINE_GUTTER,
  PANEL_WIDE_MIN_MARGIN_UNITS,
  PANEL_WIDE_WIDTH_UNITS,
  PANEL_WIDTH_UNITS,
  agendaEntries,
  choosePanelMode,
  eventGapEntry,
  panelAllowed,
  panelFitsBoard,
  planAgendaCards,
  planBottomAllDayBand,
  planBottomStripCards,
  type AgendaCard,
  type AgendaCardPlan,
  type AgendaEntry,
  type AgendaMode,
  type PanelBoard,
  type PanelMode,
  type PanelModeConfig
} from './panel-layout';
export {
  CHAR_WIDTH_RATIO,
  PROPORTIONAL_WIDTH_EM,
  charBudget,
  normaliseText,
  packLines,
  proportionalTextWidth,
  textWidth,
  type FitTextResult,
  type PackLinesOptions,
  type TextWidthMeasurer
} from './pack-lines';
export { EDGE_EPSILON, rectEdgeIntersection, rectsOverlap, type Rect } from './rect-edge';
export {
  SIDE_SECTOR_END,
  SIDE_SECTOR_START,
  adrBandClearingCircle,
  bandClearingLocus,
  sectorTarget,
  separationDegrees,
  sideCardAngles,
  sideForAngle,
  sideSectorBounds,
  spreadInSector,
  type BandClearingLocusParams,
  type DialSide,
  type SideCardRequest
} from './side-placement';
export {
  displaceVertically,
  overlapComponents,
  type VerticalBand
} from './stack-labels';
export {
  ONE_HOUR_SCALE,
  TWELVE_HOUR_SCALE,
  dialOrigin,
  DIAL_SCALES,
  dialScale,
  dialWindow,
  parseDialScaleId,
  type DialScale,
  type DialScaleId
} from './scale';
export { assignRings, type RingAssignment, type RingCandidate } from './ring-layout';
export { describeTextArc } from './text-arc';
export {
  PERIOD_PREFIX_SCALE,
  SUPERSCRIPT_SCALE,
  TIME_FORMATS,
  formatClockTime,
  formatClockTimeRange,
  formatClockTimeRangeSegments,
  formatClockTimeSegments,
  segmentsToPlainText,
  timeSegmentsVisualWidth,
  type TimeFormat,
  type TimeSegment
} from './time-format';
export {
  createTimeSource,
  describeClockPin,
  describePinnedInstant,
  parseClockPin,
  type ClockPin,
  type TimeSource
} from './time-source';
export {
  TIMER_DIRECTIONS,
  TIMER_INNER_RADIUS,
  TIMER_OUTER_RADIUS,
  TIMER_PRESET_MINUTES,
  TIMER_STYLES,
  drainEdgeDegrees,
  effectiveShowSeconds,
  effectiveTimerShowDigital,
  elapsedSeconds,
  formatTimerBandScaleCaption,
  formatTimerPillReadout,
  formatTimerReadout,
  pauseTimer,
  planTimerBands,
  planTimerPie,
  remainingBandCount,
  remainingSeconds,
  restartTimer,
  resumeTimer,
  shouldPlayCompletionCue,
  startTimer,
  stopTimer,
  tick,
  timerBandCapacities,
  timerBandStepSeconds,
  type PlanTimerBandsOptions,
  type TimerBand,
  type TimerBandState,
  type TimerCompletionReason,
  type TimerDirection,
  type TimerPiePlan,
  type TimerState,
  type TimerStatus,
  type TimerStyle
} from './timer';
export type {
  ArcAngles,
  ClampedArcAngles,
  ClockEvent,
  ClockEventInput,
  ParsedEventTitle
} from './types';
