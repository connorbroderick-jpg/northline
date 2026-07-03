import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Bell,
  BookOpen,
  Bot,
  BriefcaseBusiness,
  Brain,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CirclePause,
  ClipboardList,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Code2,
  Dumbbell,
  Flame,
  FolderKanban,
  GraduationCap,
  HeartPulse,
  History,
  Hourglass,
  Image,
  Landmark,
  ListChecks,
  MapPin,
  MessageSquareText,
  MoreHorizontal,
  Moon,
  Mountain,
  Palette,
  Play,
  RefreshCw,
  Search,
  SendHorizontal,
  Server,
  Settings,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Sun,
  Table2,
  ThumbsDown,
  ThumbsUp,
  Timer,
  Undo2,
  Utensils,
  Wind,
  X,
  XCircle,
  Zap,
} from 'lucide-react'

export const commonIconMap = {
  back: ArrowLeft,
  close: X,
  collapse: ChevronUp,
  details: ArrowUpRight,
  expand: ChevronDown,
  focus: Play,
  handled: CheckCircle2,
  location: MapPin,
  more: MoreHorizontal,
  panelTitle: Bell,
  prompt: Bot,
  promptCard: MessageSquareText,
  refresh: RefreshCw,
  history: History,
  restore: Undo2,
  search: Search,
  send: SendHorizontal,
  settings: Settings,
  snooze: Hourglass,
  source: ArrowUpRight,
  weekAhead: CalendarDays,
  useful: ThumbsUp,
  notUseful: ThumbsDown,
  wrong: AlertTriangle,
  tooGeneric: SlidersHorizontal,
  alreadyDone: CheckCircle2,
  aiInsight: Sparkles,
  backgroundDaily: Image,
  backgroundGradient: Palette,
  backgroundStatic: Mountain,
  clearFeedback: X,
  deadlines: CalendarDays,
  sourcePanelTitle: ListChecks,
  themeDark: Moon,
  themeLight: Sun,
}

export const focusCategoryIconMap = {
  Admin: ClipboardList,
  Coding: Code2,
  Project: FolderKanban,
  School: GraduationCap,
  Workout: Dumbbell,
}

export const suggestionCategoryIconMap = {
  Admin: ClipboardList,
  AI: Sparkles,
  Application: ClipboardList,
  Campus: Landmark,
  Data: AlertTriangle,
  Dining: Utensils,
  Event: MapPin,
  Exam: GraduationCap,
  Food: Utensils,
  Health: HeartPulse,
  Priority: Zap,
  Project: FolderKanban,
  Projects: FolderKanban,
  Prompt: MessageSquareText,
  Review: Brain,
  Risk: AlertTriangle,
  Schedule: Timer,
  School: GraduationCap,
  Skills: Code2,
  Task: CheckCircle2,
  Todoist: CheckCircle2,
  Topic: BookOpen,
  Urgent: AlertTriangle,
  Weather: CloudSun,
  'Weekly Forecast': CalendarDays,
}

export const suggestionCardTypeIconMap = {
  admin: ClipboardList,
  application: BriefcaseBusiness,
  assignment: ClipboardList,
  brown_event: Landmark,
  dining: Utensils,
  event: Landmark,
  exam: GraduationCap,
  exam_conflict: AlertTriangle,
  focus_block: Timer,
  health: HeartPulse,
  lookahead: CalendarDays,
  lookahead_schedule: CalendarDays,
  project: FolderKanban,
  schedule: Timer,
  task: CheckCircle2,
  today_schedule: CalendarDays,
  topic: BookOpen,
  travel_conflict: AlertTriangle,
  weather: CloudSun,
  ai_daily_brief: Sparkles,
  ai_plan: Sparkles,
  ai_pattern: Brain,
  ai_tradeoff: SlidersHorizontal,
  ai_cleanup: ClipboardList,
}

export const suggestionCardTypeIconNameMap = {
  admin: 'ClipboardList',
  application: 'BriefcaseBusiness',
  assignment: 'ClipboardList',
  brown_event: 'Landmark',
  dining: 'Utensils',
  event: 'Landmark',
  exam: 'GraduationCap',
  exam_conflict: 'AlertTriangle',
  focus_block: 'Timer',
  health: 'HeartPulse',
  lookahead: 'CalendarDays',
  lookahead_schedule: 'CalendarDays',
  project: 'FolderKanban',
  schedule: 'Timer',
  task: 'CheckCircle2',
  today_schedule: 'CalendarDays',
  topic: 'BookOpen',
  travel_conflict: 'AlertTriangle',
  weather: 'CloudSun',
  ai_daily_brief: 'Sparkles',
  ai_plan: 'Sparkles',
  ai_pattern: 'Brain',
  ai_tradeoff: 'SlidersHorizontal',
  ai_cleanup: 'ClipboardList',
}

export const suggestionDecisionIconMap = {
  'At risk': AlertTriangle,
  'Campus opportunity': Landmark,
  'Can wait': CirclePause,
  'Daily plan': ListChecks,
  'Focus check': Timer,
  'Food pick': Utensils,
  'Next best action': Zap,
  'One-off signal': Sparkles,
  'Plan around this': CalendarDays,
  'Review before it fades': Brain,
  'Use this block': CalendarDays,
  'Week Shape': CalendarDays,
  'Weekly Forecast': CalendarDays,
  'Waiting on': Hourglass,
}

export const dataSourceIconMap = {
  'Brown Events': Landmark,
  'Dining Menus': Utensils,
  'Google Calendar': CalendarDays,
  'Google Sheets': Table2,
  'Local backend': Server,
  Focus: Timer,
  OpenAI: Bot,
  Todoist: CheckCircle2,
  Weather: CloudSun,
  WHOOP: Activity,
}

export const sourceStatusIconMap = {
  backend_ready: Server,
  error: AlertTriangle,
  future: Timer,
  live: CheckCircle2,
  loading: Hourglass,
  mock: Bot,
  not_connected: XCircle,
  unavailable: CirclePause,
}

export const weatherConditionIconMap = {
  clear: Sun,
  cloudy: Cloud,
  drizzle: CloudDrizzle,
  fog: CloudFog,
  'mostly clear': CloudSun,
  rain: CloudRain,
  sleet: CloudSnow,
  snow: Snowflake,
  storm: CloudLightning,
  windy: Wind,
}

export const focusMetaIconMap = {
  goal: SlidersHorizontal,
  main: Timer,
  streak: Flame,
  weekly: CalendarDays,
}

function normalizeIconKey(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

export function getSuggestionIcon(suggestion) {
  const cardType = normalizeIconKey(suggestion.cardType)
  const category = String(suggestion.category ?? '')
  const source = String(suggestion.source ?? '').toLowerCase()
  const metadataGroup = String(suggestion.sourceMetadata?.groupName ?? '')
  const searchText = [
    suggestion.category,
    suggestion.title,
    suggestion.summary,
    suggestion.short,
    suggestion.sourceMetadata?.groupName,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

  if (searchText.includes('sync failed') || searchText.includes('failed to load') || category === 'Data') {
    return AlertTriangle
  }

  if (cardType === 'task' && /\bwaiting|blocked|on hold\b/i.test(searchText)) {
    return Hourglass
  }

  if (suggestionCardTypeIconMap[cardType]) {
    return suggestionCardTypeIconMap[cardType]
  }

  if (suggestion.isUserGenerated || suggestion.source === 'Prompt') {
    return suggestionCategoryIconMap.Prompt
  }

  if (category === 'Health' || source.includes('whoop')) {
    return searchText.includes('workout') ? Dumbbell : HeartPulse
  }

  if (metadataGroup === 'Dining' || category === 'Food' || category === 'Dining' || source.includes('dining')) {
    return Utensils
  }

  if (metadataGroup === 'Weather' || category === 'Weather' || source.includes('weather')) {
    return getWeatherConditionIcon(`${suggestion.title ?? ''} ${suggestion.summary ?? ''}`)
  }

  if (metadataGroup === 'Events' || category === 'Campus' || category === 'Event' || source.includes('event')) {
    return MapPin
  }

  if (metadataGroup === 'Tasks' || category === 'Todoist' || category === 'Task' || source.includes('todoist')) {
    return CheckCircle2
  }

  if (metadataGroup === 'Projects' || category === 'Projects' || category === 'Project') {
    return FolderKanban
  }

  if (metadataGroup === 'Assignments' || category === 'Assignment' || category === 'School') {
    return ClipboardList
  }

  if (metadataGroup === 'Exams' || category === 'Exam') {
    return GraduationCap
  }

  if (metadataGroup === "Today's Schedule" || category === 'Schedule' || category === 'Calendar') {
    return Timer
  }

  if (metadataGroup === 'Admin' || category === 'Admin') {
    return ClipboardList
  }

  if (category === 'Application') {
    return BriefcaseBusiness
  }

  if (suggestion.decisionLabel) {
    const matchingDecisionLabel = Object.keys(suggestionDecisionIconMap).find(
      (label) => label.toLowerCase() === String(suggestion.decisionLabel).toLowerCase(),
    )

    if (matchingDecisionLabel) {
      return suggestionDecisionIconMap[matchingDecisionLabel]
    }
  }

  return suggestionCategoryIconMap[suggestion.category] ?? commonIconMap.details
}

export function getSuggestionIconDiagnostic(suggestion) {
  const cardType = normalizeIconKey(suggestion?.cardType)
  const category = String(suggestion?.category ?? '')
  const source = String(suggestion?.source ?? '').toLowerCase()
  const metadataGroup = String(suggestion?.sourceMetadata?.groupName ?? '')
  const searchText = [
    suggestion?.category,
    suggestion?.title,
    suggestion?.summary,
    suggestion?.short,
    suggestion?.sourceMetadata?.groupName,
  ].filter(Boolean).join(' ').toLowerCase()

  if (searchText.includes('sync failed') || searchText.includes('failed to load') || category === 'Data') {
    return { resolvedIconName: 'AlertTriangle', usedFallbackIcon: false }
  }

  if (cardType === 'task' && /\bwaiting|blocked|on hold\b/i.test(searchText)) {
    return { resolvedIconName: 'Hourglass', usedFallbackIcon: false }
  }

  if (suggestionCardTypeIconNameMap[cardType]) {
    return { resolvedIconName: suggestionCardTypeIconNameMap[cardType], usedFallbackIcon: false }
  }

  if (suggestion?.isUserGenerated || suggestion?.source === 'Prompt') {
    return { resolvedIconName: 'MessageSquareText', usedFallbackIcon: false }
  }

  if (category === 'Health' || source.includes('whoop')) {
    return { resolvedIconName: searchText.includes('workout') ? 'Dumbbell' : 'HeartPulse', usedFallbackIcon: false }
  }

  if (metadataGroup === 'Dining' || category === 'Food' || category === 'Dining' || source.includes('dining')) {
    return { resolvedIconName: 'Utensils', usedFallbackIcon: false }
  }

  if (metadataGroup === 'Weather' || category === 'Weather' || source.includes('weather')) {
    return { resolvedIconName: 'WeatherConditionIcon', usedFallbackIcon: false }
  }

  if (metadataGroup === 'Events' || category === 'Campus' || category === 'Event' || source.includes('event')) {
    return { resolvedIconName: 'Landmark', usedFallbackIcon: false }
  }

  if (metadataGroup === 'Tasks' || category === 'Todoist' || category === 'Task' || source.includes('todoist')) {
    return { resolvedIconName: 'CheckCircle2', usedFallbackIcon: false }
  }

  if (metadataGroup === 'Admin' || category === 'Admin') {
    return { resolvedIconName: 'ClipboardList', usedFallbackIcon: false }
  }

  if (category === 'Application') {
    return { resolvedIconName: 'BriefcaseBusiness', usedFallbackIcon: false }
  }

  if (suggestionCategoryIconMap[category]) {
    return { resolvedIconName: category, usedFallbackIcon: false }
  }

  return { resolvedIconName: 'ArrowUpRight', usedFallbackIcon: true }
}

export function getDataSourceIcon(name) {
  return dataSourceIconMap[name] ?? Server
}

export function getSourceStatusIcon(status) {
  return sourceStatusIconMap[status] ?? AlertTriangle
}

export function getWeatherConditionIcon(condition = '') {
  const normalized = String(condition ?? '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')

  if (normalized.includes('storm') || normalized.includes('thunder')) {
    return weatherConditionIconMap.storm
  }

  if (normalized.includes('sleet') || normalized.includes('freezing rain') || normalized.includes('ice')) {
    return weatherConditionIconMap.sleet
  }

  if (normalized.includes('snow') || normalized.includes('flurr')) {
    return weatherConditionIconMap.snow
  }

  if (normalized.includes('fog') || normalized.includes('mist') || normalized.includes('haze')) {
    return weatherConditionIconMap.fog
  }

  if (normalized.includes('drizzle')) {
    return weatherConditionIconMap.drizzle
  }

  if (normalized.includes('rain') || normalized.includes('shower')) {
    return weatherConditionIconMap.rain
  }

  if (normalized.includes('wind')) {
    return weatherConditionIconMap.windy
  }

  if (normalized.includes('overcast') || normalized.includes('cloudy') || normalized.includes('cloud cover')) {
    return weatherConditionIconMap.cloudy
  }

  if (normalized.includes('partly') || normalized.includes('mostly clear') || normalized.includes('few clouds')) {
    return weatherConditionIconMap['mostly clear']
  }

  if (normalized.includes('clear') || normalized.includes('sun')) {
    return weatherConditionIconMap.clear
  }

  return weatherConditionIconMap.cloudy
}

export function getFocusCategoryIcon(category) {
  return focusCategoryIconMap[category] ?? Timer
}
