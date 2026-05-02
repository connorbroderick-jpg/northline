import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Bot,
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
  backgroundDaily: Image,
  backgroundGradient: Palette,
  backgroundStatic: Mountain,
  clearFeedback: X,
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
  AI: Bot,
  Campus: Landmark,
  Food: Utensils,
  Health: HeartPulse,
  Priority: Zap,
  Projects: FolderKanban,
  Prompt: MessageSquareText,
  Review: Brain,
  Risk: AlertTriangle,
  School: GraduationCap,
  Skills: Code2,
  Todoist: CheckCircle2,
  Urgent: AlertTriangle,
  Weather: CloudSun,
  'Weekly Forecast': CalendarDays,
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

export function getSuggestionIcon(suggestion) {
  if (suggestion.isUserGenerated || suggestion.source === 'Prompt') {
    return suggestionCategoryIconMap.Prompt
  }

  if (suggestion.decisionLabel) {
    const matchingDecisionLabel = Object.keys(suggestionDecisionIconMap).find(
      (label) => label.toLowerCase() === String(suggestion.decisionLabel).toLowerCase(),
    )

    if (matchingDecisionLabel) {
      return suggestionDecisionIconMap[matchingDecisionLabel]
    }
  }

  if (typeof suggestion.source === 'string' && suggestion.source.toLowerCase().includes('todoist')) {
    return suggestionCategoryIconMap.Todoist
  }

  return suggestionCategoryIconMap[suggestion.category] ?? commonIconMap.details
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
