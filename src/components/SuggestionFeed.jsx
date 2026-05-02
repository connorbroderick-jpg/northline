import { createElement, useEffect, useRef, useState } from 'react'
import GlassCard from './GlassCard.jsx'
import { commonIconMap, getSuggestionIcon } from '../utils/iconMap.js'
import {
  canStartFocusFromCard,
  getCardSourceUrl,
  getSnoozePresetOptions,
} from '../utils/cardActions.js'
import {
  getInsightFeedbackForCard,
  INSIGHT_FEEDBACK_LABELS,
  INSIGHT_FEEDBACK_OPTIONS,
} from '../utils/insightFeedback.js'

const suggestionTabs = [
  { id: 'insights', label: 'Insights' },
  { id: 'all', label: 'All' },
]

const GROUP_COLLAPSE_STORAGE_KEY = 'northline-all-source-group-collapse-v1'
const defaultCollapsedGroups = new Set([
  'Dining',
  'Health and Readiness',
  'Events',
  'Other',
])
const sourceGroupOrder = [
  "Today's Schedule",
  'Tasks',
  'Assignments',
  'Topics',
  'Projects',
  'Admin',
  'Applications',
  'Dining',
  'Health and Readiness',
  'Events',
  'Other',
]

function getUrgencyLabel(urgency) {
  const safeUrgency = getSafeUrgency(urgency)

  if (safeUrgency >= 5) {
    return 'Urgent'
  }

  if (safeUrgency === 4) {
    return 'Important'
  }

  if (safeUrgency === 3) {
    return 'Active'
  }

  if (safeUrgency === 2) {
    return 'Warm'
  }

  return 'Low'
}

function getUrgencyClasses(urgency) {
  const safeUrgency = getSafeUrgency(urgency)

  if (safeUrgency >= 5) {
    return 'bg-rose-200/68 text-rose-950'
  }

  if (safeUrgency === 4) {
    return 'bg-amber-100/74 text-amber-950'
  }

  if (safeUrgency === 3) {
    return 'bg-sky-100/74 text-sky-950'
  }

  if (safeUrgency === 2) {
    return 'bg-emerald-100/70 text-emerald-950'
  }

  return 'bg-sky-100/74 text-sky-950'
}

function getSafeUrgency(urgency) {
  const numericUrgency = Number(urgency)

  if (!Number.isFinite(numericUrgency)) {
    return 3
  }

  return Math.min(5, Math.max(1, Math.round(numericUrgency)))
}

function formatDueDate(dueDate) {
  if (!dueDate) {
    return null
  }

  const normalizedValue = String(dueDate).trim()
  const dateOnlyMatch = normalizedValue.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const date = dateOnlyMatch
    ? new Date(Number(dateOnlyMatch[1]), Number(dateOnlyMatch[2]) - 1, Number(dateOnlyMatch[3]))
    : new Date(dueDate)

  if (Number.isNaN(date.getTime())) {
    return null
  }

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
  }).format(date)
}

function formatRefreshTimestamp(refreshedAt) {
  if (!refreshedAt) {
    return ''
  }

  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(refreshedAt))
}

function formatDismissedTimestamp(timestamp) {
  if (!timestamp) {
    return ''
  }

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(timestamp))
}

function formatActionTimestamp(timestamp) {
  if (!timestamp) {
    return ''
  }

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(timestamp))
}

function getDisplaySource(source) {
  return source === 'Ask Signal' ? 'Ask Northline' : source
}

function getGroupKey(groupName) {
  return String(groupName ?? 'Other')
    .toLowerCase()
    .replace(/&amp;/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'other'
}

function getDefaultGroupCollapsed(groupName) {
  return defaultCollapsedGroups.has(groupName)
}

function loadGroupCollapseState() {
  if (typeof window === 'undefined') {
    return {}
  }

  try {
    const rawValue = window.localStorage.getItem(GROUP_COLLAPSE_STORAGE_KEY)
    const parsedValue = rawValue ? JSON.parse(rawValue) : {}

    if (!parsedValue || typeof parsedValue !== 'object' || Array.isArray(parsedValue)) {
      return {}
    }

    return Object.entries(parsedValue).reduce((state, [key, value]) => {
      if (typeof value === 'boolean') {
        state[key] = value
      }

      return state
    }, {})
  } catch {
    return {}
  }
}

function saveGroupCollapseState(state) {
  if (typeof window === 'undefined') {
    return
  }

  try {
    window.localStorage.setItem(GROUP_COLLAPSE_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Collapsed groups are a convenience preference; storage issues should not affect cards.
  }
}

function isGroupCollapsed(groupName, collapseState) {
  const groupKey = getGroupKey(groupName)

  return collapseState[groupKey] ?? getDefaultGroupCollapsed(groupName)
}

function formatEvidenceField(field) {
  if (!field) {
    return ''
  }

  if (typeof field === 'string') {
    return field
  }

  return [field.label, field.value].filter(Boolean).join(': ')
}

function getSourceEvidenceFields(suggestion) {
  if (Array.isArray(suggestion.evidenceFields) && suggestion.evidenceFields.length) {
    return suggestion.evidenceFields
  }

  if (Array.isArray(suggestion.sourceMetadata?.evidenceFields)) {
    return suggestion.sourceMetadata.evidenceFields
  }

  return []
}

function getInclusionReason(suggestion) {
  return suggestion.inclusionReason || suggestion.sourceMetadata?.inclusionReason || ''
}

function getSuggestionGroupName(suggestion) {
  const metadataGroup = suggestion.sourceMetadata?.groupName
  const title = String(suggestion.title ?? '')
  const source = String(suggestion.source ?? '').toLowerCase()

  if (metadataGroup === 'Weather' || title.startsWith('Weather:') || suggestion.category === 'Weather') {
    return 'Health and Readiness'
  }

  if (metadataGroup && sourceGroupOrder.includes(metadataGroup)) {
    return metadataGroup
  }

  if (title.startsWith('Schedule:') || source.includes('calendar')) {
    return "Today's Schedule"
  }

  if (source.includes('todoist')) {
    return 'Tasks'
  }

  if (title.startsWith('Due Soon:') || title.startsWith('Overdue:')) {
    return 'Assignments'
  }

  if (title.startsWith('Review:') || title.startsWith('Topics to Digitize:')) {
    return 'Topics'
  }

  if (title.startsWith('Project:') || title === 'Project Choice Needed') {
    return 'Projects'
  }

  if (title.startsWith('Dining')) {
    return 'Dining'
  }

  if (title.startsWith('WHOOP:') || suggestion.category === 'Health') {
    return 'Health and Readiness'
  }

  if (title.startsWith('Event:')) {
    return 'Events'
  }

  if (suggestion.category === 'Admin') {
    return 'Admin'
  }

  return 'Other'
}

function groupSourceSuggestions(suggestions) {
  const groupMap = new Map()

  for (const suggestion of suggestions) {
    const groupName = getSuggestionGroupName(suggestion)
    const currentGroup = groupMap.get(groupName) ?? {
      name: groupName,
      suggestions: [],
    }

    currentGroup.suggestions.push(suggestion)
    groupMap.set(groupName, currentGroup)
  }

  return Array.from(groupMap.values()).sort((left, right) => {
    const leftIndex = sourceGroupOrder.indexOf(left.name)
    const rightIndex = sourceGroupOrder.indexOf(right.name)
    const safeLeftIndex = leftIndex === -1 ? sourceGroupOrder.length : leftIndex
    const safeRightIndex = rightIndex === -1 ? sourceGroupOrder.length : rightIndex

    return safeLeftIndex - safeRightIndex
  })
}

function formatFreshnessLabel(timestamp) {
  if (!timestamp) {
    return ''
  }

  const date = new Date(timestamp)

  if (Number.isNaN(date.getTime())) {
    return ''
  }

  const elapsedMinutes = Math.floor((Date.now() - date.getTime()) / 60000)

  if (elapsedMinutes >= 0 && elapsedMinutes < 60) {
    return elapsedMinutes <= 1 ? 'updated just now' : `updated ${elapsedMinutes} min ago`
  }

  return `refreshed ${new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)}`
}

function getGroupHealth(group) {
  const healthRank = {
    error: 5,
    unavailable: 4,
    warning: 3,
    stale: 2,
    healthy: 1,
  }

  return group.suggestions
    .map((suggestion) => suggestion.sourceMetadata?.sourceHealth)
    .filter(Boolean)
    .sort((left, right) => (healthRank[right] ?? 0) - (healthRank[left] ?? 0))[0] ?? ''
}

function getCompactHealthLabel(health) {
  if (!health || health === 'healthy') {
    return ''
  }

  return health
}

function getShortSourceName(suggestion) {
  const metadata = suggestion.sourceMetadata
  const sourceName = metadata?.sourceName || suggestion.source

  if (!sourceName) {
    return ''
  }

  if (sourceName === 'Google Calendar') {
    return 'Calendar'
  }

  if (sourceName === 'Brown Events') {
    return 'Brown Events'
  }

  if (sourceName === 'Brown Dining') {
    return 'Brown Dining'
  }

  return getDisplaySource(sourceName)
}

function getSourceSubtext(suggestion) {
  const metadata = suggestion.sourceMetadata ?? {}
  const sources = Array.isArray(suggestion.sourcesUsed) && suggestion.sourcesUsed.length
    ? suggestion.sourcesUsed
    : [
        metadata.sourceName || suggestion.source,
        metadata.sourceDetail &&
        metadata.sourceDetail !== metadata.sourceName &&
        metadata.sourceDetail !== suggestion.source
          ? metadata.sourceDetail
          : '',
      ]
  const sourceNames = [
    ...new Set(
      sources
        .map((sourceName) => getDisplaySource(sourceName))
        .map((sourceName) => String(sourceName ?? '').trim())
        .filter(Boolean),
    ),
  ]

  if (!sourceNames.length) {
    return ''
  }

  return `${sourceNames.length > 1 ? 'Sources' : 'Source'}: ${sourceNames.join(' · ')}`
}

function SourceFooterText({ value }) {
  const normalizedValue = String(value ?? '').trim()

  if (!normalizedValue) {
    return null
  }

  const [labelPart, ...sourceParts] = normalizedValue.split(':')
  const label = sourceParts.length ? labelPart.trim() : ''
  const sourceText = sourceParts.length ? sourceParts.join(':').trim() : normalizedValue
  const sourceNames = sourceText
    .split(/\s+(?:·|Â·)\s+/)
    .map((sourceName) => sourceName.trim())
    .filter(Boolean)

  if (!sourceNames.length) {
    return (
      <span className="min-w-0 max-w-full whitespace-normal break-words [overflow-wrap:anywhere]">
        {normalizedValue}
      </span>
    )
  }

  return (
    <span className="flex min-w-0 max-w-full flex-1 flex-wrap items-baseline gap-x-1 gap-y-0.5 whitespace-normal [overflow-wrap:anywhere]">
      {label ? (
        <span className="shrink-0 font-medium text-[color:var(--text-muted)]">
          {label}:
        </span>
      ) : null}
      {sourceNames.map((sourceName, index) => (
        <span
          key={`${sourceName}-${index}`}
          className="inline-flex min-w-0 max-w-full items-baseline gap-x-1 whitespace-normal break-words [overflow-wrap:anywhere]"
        >
          {index > 0 ? <span className="shrink-0 text-[color:var(--text-soft)]">·</span> : null}
          <span className="min-w-0 max-w-full whitespace-normal break-words [overflow-wrap:anywhere]">
            {sourceName}
          </span>
        </span>
      ))}
    </span>
  )
}

function getGroupSourceNames(group) {
  const sourceNames = [
    ...new Set(
      group.suggestions
        .map(getShortSourceName)
        .filter(Boolean),
    ),
  ]

  if (sourceNames.includes('WHOOP') && sourceNames.includes('Weather')) {
    return [
      'WHOOP',
      'Weather',
      ...sourceNames.filter((sourceName) => !['WHOOP', 'Weather'].includes(sourceName)),
    ]
  }

  return sourceNames
}

function getGroupFreshnessLabel(group, fallbackTimestamp) {
  const timestamps = group.suggestions
    .map((suggestion) => suggestion.sourceMetadata?.lastRefreshedAt)
    .filter(Boolean)
    .map((timestamp) => new Date(timestamp).getTime())
    .filter((timestamp) => !Number.isNaN(timestamp))

  if (timestamps.length) {
    return formatFreshnessLabel(new Date(Math.max(...timestamps)).toISOString())
  }

  return formatFreshnessLabel(fallbackTimestamp)
}

function getGroupSubtitle(group, fallbackTimestamp) {
  const sourceLabel = getGroupSourceNames(group).slice(0, 3).join(' + ')
  const freshnessLabel = getGroupFreshnessLabel(group, fallbackTimestamp)
  const healthLabel = getCompactHealthLabel(getGroupHealth(group))
  const metadataParts = [sourceLabel, healthLabel, freshnessLabel].filter(Boolean)

  return metadataParts.join(' \u00b7 ')
}

function SourceGroupHeader({
  fallbackTimestamp,
  group,
  isCollapsed,
  onToggleCollapsed,
}) {
  const subtitle = getGroupSubtitle(group, fallbackTimestamp)
  const ChevronIcon = commonIconMap.expand

  return (
    <button
      type="button"
      className="sticky top-0 z-10 mt-3 flex w-full items-center justify-between gap-3 rounded-[14px] border border-white/6 bg-[color:var(--panel-bg)] px-3 py-2 text-left backdrop-blur-xl transition duration-200 first:mt-0 hover:border-white/12 hover:bg-white/6"
      onClick={onToggleCollapsed}
      aria-expanded={!isCollapsed}
    >
      <div className="min-w-0">
        <p className="truncate text-[12px] font-semibold tracking-normal text-[color:var(--text-primary)]">
          {group.name}
        </p>
        {subtitle ? (
          <p className="mt-0.5 truncate text-[11px] leading-4 text-[color:var(--text-soft)]">
            {subtitle}
          </p>
        ) : null}
      </div>
      {createElement(ChevronIcon, {
        className: `h-4 w-4 shrink-0 text-[color:var(--icon-muted)] transition-transform duration-200 ${
          isCollapsed ? '-rotate-90' : 'rotate-0'
        }`,
        strokeWidth: 1.8,
        'aria-hidden': true,
      })}
    </button>
  )
}

function DetailSection({ section }) {
  const items = Array.isArray(section.items)
    ? section.items.filter(Boolean)
    : section.body
      ? [section.body]
      : []

  if (!items.length) {
    return null
  }

  return (
    <div className="mt-2.5 min-w-0 max-w-full">
      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--text-soft)]">
        {section.title}
      </p>
      <ul className="mt-1 min-w-0 max-w-full space-y-1 text-sm leading-5 text-[color:var(--text-muted)]">
        {items.map((item, index) => (
          <li key={`${section.title}-${index}`} className="flex min-w-0 max-w-full gap-2">
            <span className="mt-[0.55rem] h-1 w-1 shrink-0 rounded-full bg-[color:var(--text-soft)]" />
            <DetailItem item={item} sectionTitle={section.title} />
          </li>
        ))}
      </ul>
    </div>
  )
}

function getDetailUrl(value) {
  const match = String(value ?? '').match(/https?:\/\/[^\s<>"')]+/i)

  return match ? match[0].replace(/[.,;:!?]+$/, '') : ''
}

function getDetailLinkLabel(value, sectionTitle) {
  const searchText = `${sectionTitle ?? ''} ${value ?? ''}`.toLowerCase()

  if (searchText.includes('todoist')) {
    return 'Open Todoist'
  }

  if (searchText.includes('sheet') || searchText.includes('docs.google')) {
    return 'Open sheet'
  }

  if (searchText.includes('dining') || searchText.includes('menu')) {
    return 'Open menu'
  }

  if (searchText.includes('event') || searchText.includes('brown.edu')) {
    return 'Open event'
  }

  return 'Open source'
}

function DetailItem({ item, sectionTitle }) {
  const text = String(item ?? '')
  const url = getDetailUrl(text)

  if (!url) {
    return (
      <span className="min-w-0 max-w-full flex-1 whitespace-normal break-words [overflow-wrap:anywhere]">
        {text}
      </span>
    )
  }

  const urlIndex = text.indexOf(url)
  const beforeUrl = urlIndex >= 0 ? text.slice(0, urlIndex) : ''
  const afterUrl = urlIndex >= 0 ? text.slice(urlIndex + url.length) : ''
  const linkLabel = getDetailLinkLabel(text, sectionTitle)

  return (
    <span className="min-w-0 max-w-full flex-1 whitespace-normal break-words [overflow-wrap:anywhere]">
      {beforeUrl.replace(/\s+$/, '')}
      {beforeUrl.trim() ? ' ' : ''}
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex max-w-full align-baseline text-[color:var(--text-primary)] underline decoration-white/20 underline-offset-2 transition duration-200 hover:decoration-white/50"
        data-no-card-toggle
      >
        {linkLabel}
      </a>
      {afterUrl ? ` ${afterUrl.replace(/^\s+/, '')}` : ''}
    </span>
  )
}

function isSourceDetailSection(section) {
  return /^sources?$/i.test(String(section?.title ?? '').trim())
}

function stripInsightBulletPrefix(value) {
  return String(value ?? '')
    .replace(/^\s*(?:[-*]|\u2022|\d+[.)])\s+/, '')
    .trim()
}

function splitInsightText(value, maxItems = 4) {
  if (Array.isArray(value)) {
    return value.flatMap((item) => splitInsightText(item, maxItems)).slice(0, maxItems)
  }

  const text = String(value ?? '')
    .replace(/\r\n/g, '\n')
    .trim()

  if (!text) {
    return []
  }

  const lines = text
    .split('\n')
    .map(stripInsightBulletPrefix)
    .filter(Boolean)

  if (lines.length > 1) {
    return lines.slice(0, maxItems)
  }

  const semicolonParts = text
    .split(/;\s+/)
    .map(stripInsightBulletPrefix)
    .filter(Boolean)

  if (text.length > 120 && semicolonParts.length > 1 && semicolonParts.length <= maxItems + 2) {
    return semicolonParts.slice(0, maxItems)
  }

  const sentences =
    text.length > 180
      ? text.match(/[^.!?]+(?:[.!?]+|$)/g)?.map((sentence) => sentence.trim()).filter(Boolean)
      : null

  if (sentences?.length > 1) {
    return sentences.slice(0, maxItems)
  }

  return [stripInsightBulletPrefix(text)]
}

function collectInsightItems(values, maxItems = 4) {
  const items = []
  const seenItems = new Set()

  for (const value of values) {
    for (const item of splitInsightText(value, maxItems)) {
      const key = item.toLowerCase()

      if (!seenItems.has(key)) {
        seenItems.add(key)
        items.push(item)
      }

      if (items.length >= maxItems) {
        return items
      }
    }
  }

  return items
}

function isAiInsightCard(suggestion) {
  return (
    suggestion.source === 'Ask Signal' ||
    suggestion.source === 'Ask Northline' ||
    suggestion.source === 'Daily AI Briefing' ||
    suggestion.source === 'Week Ahead Forecast' ||
    String(suggestion.sourceStatus ?? '').includes('Daily AI Briefing') ||
    String(suggestion.sourceStatus ?? '').includes('Week Ahead Forecast') ||
    String(suggestion.sourceStatus ?? '').includes('Ask Signal') ||
    String(suggestion.sourceStatus ?? '').includes('Ask Northline') ||
    String(suggestion.sourceStatus ?? '').includes('AI briefing') ||
    String(suggestion.sourceStatus ?? '').includes('Week Ahead') ||
    suggestion.sourcesUsed?.includes('AI Briefing') ||
    suggestion.sourcesUsed?.includes('Week Ahead Forecast')
  )
}

function getInsightSectionTitle(suggestion) {
  const source = String(suggestion.source ?? '').toLowerCase()
  const sourceStatus = String(suggestion.sourceStatus ?? '').toLowerCase()

  if (
    source.includes('ask northline') ||
    source.includes('ask signal') ||
    source.includes('prompt') ||
    suggestion.isUserGenerated
  ) {
    return 'Ask Northline'
  }

  if (
    source.includes('week ahead forecast') ||
    sourceStatus.includes('week ahead forecast') ||
    suggestion.cardGroup === 'weekly_forecast'
  ) {
    return 'Week Ahead Forecast'
  }

  return 'Daily AI Briefing'
}

function groupInsightSuggestions(suggestions) {
  const groups = []

  for (const suggestion of suggestions) {
    const title = getInsightSectionTitle(suggestion)
    const currentGroup = groups.at(-1)

    if (currentGroup?.title === title) {
      currentGroup.suggestions.push(suggestion)
    } else {
      groups.push({
        title,
        suggestions: [suggestion],
      })
    }
  }

  return groups
}

function getAiInsightSections(suggestion) {
  const summaryItems = collectInsightItems(
    [
      suggestion.summaryBullets,
      suggestion.detailsBullets,
      suggestion.detailBullets,
      suggestion.details || suggestion.detail,
      suggestion.short || suggestion.summary,
    ],
    4,
  )
  const whyItems = collectInsightItems([suggestion.whyBullets, suggestion.why], 2)
  const actionItems = collectInsightItems(
    [
      suggestion.actionBullets,
      suggestion.actions,
      suggestion.recommendedActions,
      suggestion.recommendedAction,
    ],
    3,
  )

  return [
    summaryItems.length ? { title: 'Summary', items: summaryItems } : null,
    whyItems.length ? { title: 'Why', items: whyItems } : null,
    actionItems.length ? { title: 'Action', items: actionItems } : null,
  ].filter(Boolean)
}

const cardToggleIgnoreSelector = [
  'a',
  'button',
  'input',
  'textarea',
  'select',
  'option',
  'summary',
  'label',
  '[role="button"]',
  '[role="menuitem"]',
  '[aria-haspopup]',
  '[data-no-card-toggle]',
].join(',')

function shouldIgnoreCardToggle(target, currentTarget) {
  if (!(target instanceof Element)) {
    return true
  }

  const ignoredElement = target.closest(cardToggleIgnoreSelector)

  return Boolean(
    ignoredElement &&
      ignoredElement !== currentTarget &&
      currentTarget.contains(ignoredElement),
  )
}

function CardActionMenu({
  feedbackEntry,
  onClose,
  onFeedbackChange,
  onFeedbackClear,
  onSnooze,
  showFeedbackControls,
  suggestion,
}) {
  const sourceUrl = getCardSourceUrl(suggestion)
  const snoozeOptions = getSnoozePresetOptions(suggestion)
  const SnoozeIcon = commonIconMap.snooze
  const SourceIcon = commonIconMap.source
  const FeedbackIcon = commonIconMap.promptCard
  const ClearIcon = commonIconMap.clearFeedback

  const handleOpenSource = () => {
    if (!sourceUrl) {
      return
    }

    window.open(sourceUrl, '_blank', 'noopener,noreferrer')
    onClose()
  }

  return (
    <div
      className="mt-2.5 rounded-[18px] border border-white/8 bg-black/12 px-2.5 py-2"
      data-no-card-toggle
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1.5 px-1 text-[11px] text-[color:var(--text-soft)]">
          {createElement(SnoozeIcon, { className: 'h-3.5 w-3.5', strokeWidth: 1.8 })}
          Snooze
        </span>
        {snoozeOptions.map((option) => (
          <button
            key={option.id}
            type="button"
            className="rounded-full border border-white/8 bg-white/5 px-2 py-1 text-[11px] text-[color:var(--text-muted)] transition duration-200 hover:border-white/18 hover:text-[color:var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-45"
            onClick={() => {
              onSnooze(suggestion, option.untilIso)
              onClose()
            }}
            disabled={option.disabled}
            title={option.disabledReason || option.label}
          >
            {option.label}
          </button>
        ))}
      </div>

      {sourceUrl ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/8 bg-white/5 px-2.5 py-1.5 text-[11px] text-[color:var(--text-muted)] transition duration-200 hover:border-white/18 hover:text-[color:var(--text-primary)]"
            onClick={handleOpenSource}
          >
            {createElement(SourceIcon, { className: 'h-3.5 w-3.5', strokeWidth: 1.8 })}
            Open source
          </button>
        </div>
      ) : null}

      {showFeedbackControls ? (
        <div className="mt-2 border-t border-white/8 pt-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 px-1 text-[11px] text-[color:var(--text-soft)]">
              {createElement(FeedbackIcon, { className: 'h-3.5 w-3.5', strokeWidth: 1.8 })}
              Feedback
            </span>
            {INSIGHT_FEEDBACK_OPTIONS.map((option) => {
              const isSelected = feedbackEntry?.value === option.value
              const OptionIcon = commonIconMap[option.icon] ?? commonIconMap.handled

              return (
                <button
                  key={option.value}
                  type="button"
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-full border text-[11px] transition duration-200 ${
                    isSelected
                      ? 'border-emerald-200/30 bg-emerald-200/12 text-[color:var(--text-primary)]'
                      : 'border-white/8 bg-white/5 text-[color:var(--icon-muted)] hover:border-white/18 hover:text-[color:var(--icon-primary)]'
                  }`}
                  onClick={() => {
                    onFeedbackChange(suggestion, option.value)
                    onClose()
                  }}
                  aria-label={option.label}
                  aria-pressed={isSelected}
                  title={option.label}
                >
                  {createElement(OptionIcon, { className: 'h-3.5 w-3.5', strokeWidth: 1.8 })}
                  <span className="sr-only">{option.label}</span>
                </button>
              )
            })}
            {feedbackEntry ? (
              <button
                type="button"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/8 bg-black/10 text-[color:var(--icon-muted)] transition duration-200 hover:border-white/18 hover:text-[color:var(--icon-primary)]"
                onClick={() => {
                  onFeedbackClear(suggestion)
                  onClose()
                }}
                aria-label="Clear feedback"
                title="Clear feedback"
              >
                {createElement(ClearIcon, { className: 'h-3.5 w-3.5', strokeWidth: 1.8 })}
                <span className="sr-only">Clear feedback</span>
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function SuggestionCard({
  expanded,
  feedbackEntry,
  isFocusActive,
  onDismiss,
  onFeedbackChange,
  onFeedbackClear,
  onMarkHandled,
  onSnooze,
  onStartFocus,
  onToggle,
  showFeedbackControls,
  showSourceEvidence,
  suggestion,
}) {
  const [isActionMenuOpen, setIsActionMenuOpen] = useState(false)
  const cardRef = useRef(null)
  const dueDateLabel = formatDueDate(suggestion.dueDate)
  const CategoryIcon = getSuggestionIcon(suggestion)
  const DismissIcon = commonIconMap.close
  const FocusIcon = commonIconMap.focus
  const HandledIcon = commonIconMap.handled
  const MoreIcon = commonIconMap.more
  const SourceIcon = commonIconMap.source
  const isAiInsight = isAiInsightCard(suggestion)
  const sourceUrl = getCardSourceUrl(suggestion)
  const showStartFocus = expanded && canStartFocusFromCard(suggestion)
  const canShowFeedbackControls =
    showFeedbackControls &&
    isAiInsight &&
    typeof onFeedbackChange === 'function' &&
    typeof onFeedbackClear === 'function'
  const feedbackLabel = feedbackEntry ? INSIGHT_FEEDBACK_LABELS[feedbackEntry.value] : ''
  const FeedbackSelectedIcon = commonIconMap.handled
  const detailSections = Array.isArray(suggestion.detailSections)
    ? suggestion.detailSections
    : []
  const visibleDetailSections = detailSections.filter((section) => !isSourceDetailSection(section))
  const expandedAiSections = isAiInsight ? getAiInsightSections(suggestion) : []
  const sourceSubtext = getSourceSubtext(suggestion)
  const inclusionReason = showSourceEvidence ? getInclusionReason(suggestion) : ''
  const evidenceSummary = showSourceEvidence
    ? getSourceEvidenceFields(suggestion)
        .slice(0, 3)
        .map(formatEvidenceField)
        .filter(Boolean)
        .join(' / ')
    : ''
  const collapsedSummaryStyle =
    isAiInsight && !expanded
      ? {
          display: '-webkit-box',
          overflow: 'hidden',
          WebkitBoxOrient: 'vertical',
          WebkitLineClamp: 2,
        }
      : undefined

  const handleDismiss = () => {
    onDismiss()
  }

  const handleCardToggle = (event) => {
    if (shouldIgnoreCardToggle(event.target, event.currentTarget)) {
      return
    }

    const selectedText = window.getSelection?.().toString()

    if (selectedText) {
      return
    }

    onToggle()
  }

  const handleCardKeyDown = (event) => {
    if (event.target !== event.currentTarget) {
      return
    }

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onToggle()
    }
  }

  const handleStartFocus = (options = {}) => {
    onStartFocus(suggestion, options)
  }

  useEffect(() => {
    if (!isActionMenuOpen) {
      return undefined
    }

    const handlePointerDown = (event) => {
      if (!cardRef.current?.contains(event.target)) {
        setIsActionMenuOpen(false)
      }
    }

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsActionMenuOpen(false)
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isActionMenuOpen])

  return (
    <article
      ref={cardRef}
      className="min-w-0 max-w-full cursor-pointer rounded-[20px] border border-white/8 bg-white/4 px-3 py-2.5 backdrop-blur-xl transition duration-300 hover:bg-white/6 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--accent)]"
      onClick={handleCardToggle}
      onKeyDown={handleCardKeyDown}
      role="button"
      tabIndex={0}
      aria-expanded={expanded}
    >
      <div className="flex min-w-0 items-start gap-3">
        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[14px] border border-white/8 bg-white/5 text-[color:var(--icon-primary)]">
          {createElement(CategoryIcon, { className: 'h-4 w-4', strokeWidth: 1.8 })}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] uppercase tracking-[0.16em]">
                <span className={`rounded-full px-1.5 py-0.5 font-semibold ${getUrgencyClasses(suggestion.urgency)}`}>
                  {getUrgencyLabel(suggestion.urgency)}
                </span>
                {suggestion.decisionLabel ? (
                  <span className="rounded-full border border-white/8 px-1.5 py-0.5 text-[color:var(--text-primary)]">
                    {suggestion.decisionLabel}
                  </span>
                ) : null}
                <span className="rounded-full border border-white/8 px-1.5 py-0.5 text-[color:var(--text-primary)]">
                  {suggestion.category}
                </span>
              </div>

              <h3
                className={`mt-1 text-[15px] font-semibold tracking-[-0.02em] text-[color:var(--text-primary)] ${
                  expanded ? 'whitespace-normal break-words' : 'truncate'
                }`}
              >
                {suggestion.title}
              </h3>
              <p
                className={`mt-0.5 min-w-0 max-w-full text-[12px] text-[color:var(--text-muted)] ${
                  expanded
                    ? 'whitespace-normal break-words leading-5'
                    : isAiInsight
                      ? 'break-words leading-5'
                      : 'truncate'
                }`}
                style={collapsedSummaryStyle}
              >
                {suggestion.summary}
              </p>
              {inclusionReason ? (
                <p className="mt-1 line-clamp-2 min-w-0 max-w-full break-words text-[11px] leading-4 text-[color:var(--text-soft)] [overflow-wrap:anywhere]">
                  <span className="font-medium text-[color:var(--text-muted)]">Why included: </span>
                  {inclusionReason}
                </p>
              ) : null}
              {evidenceSummary ? (
                <p className="mt-1 min-w-0 max-w-full truncate text-[11px] text-[color:var(--text-soft)]">
                  <span className="font-medium text-[color:var(--text-muted)]">Evidence: </span>
                  {evidenceSummary}
                </p>
              ) : null}
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[color:var(--text-soft)]">
                <span>{getDisplaySource(suggestion.source)}</span>
                {suggestion.estimatedTime ? <span>/ {suggestion.estimatedTime}</span> : null}
                {dueDateLabel ? (
                  <span>
                    / {String(suggestion.source ?? '').toLowerCase().includes('todoist') ? 'Dated' : 'Due'} {dueDateLabel}
                  </span>
                ) : null}
                {feedbackLabel ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200/18 bg-emerald-200/10 px-1.5 py-0.5 text-[10px] text-[color:var(--text-muted)]">
                    {createElement(FeedbackSelectedIcon, {
                      className: 'h-3 w-3 text-emerald-100/85',
                      strokeWidth: 1.8,
                    })}
                    Feedback: {feedbackLabel}
                  </span>
                ) : null}
              </div>
            </div>

            <div className="grid shrink-0 grid-cols-3 gap-1" data-no-card-toggle>
              <button
                type="button"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/8 bg-white/5 text-[color:var(--icon-muted)] transition duration-200 hover:text-[color:var(--icon-primary)]"
                onClick={() => setIsActionMenuOpen((currentState) => !currentState)}
                aria-expanded={isActionMenuOpen}
                aria-label={`Actions for ${suggestion.title}`}
                title="Actions"
              >
                {createElement(MoreIcon, { className: 'h-4 w-4', strokeWidth: 1.8 })}
              </button>
              <button
                type="button"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/8 bg-white/5 text-[color:var(--icon-muted)] transition duration-200 hover:text-[color:var(--icon-primary)]"
                onClick={() => onMarkHandled(suggestion)}
                aria-label={`Mark handled: ${suggestion.title}`}
                title="Mark handled"
              >
                {createElement(HandledIcon, { className: 'h-4 w-4', strokeWidth: 1.8 })}
              </button>
              <button
                type="button"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/8 bg-white/5 text-[color:var(--icon-muted)] transition duration-200 hover:text-[color:var(--icon-primary)]"
                onClick={handleDismiss}
                aria-label={`Dismiss ${suggestion.title}`}
                title="Dismiss"
              >
                {createElement(DismissIcon, { className: 'h-4 w-4', strokeWidth: 1.8 })}
              </button>
            </div>
          </div>

          {isActionMenuOpen ? (
            <CardActionMenu
              feedbackEntry={feedbackEntry}
              onClose={() => setIsActionMenuOpen(false)}
              onFeedbackChange={onFeedbackChange}
              onFeedbackClear={onFeedbackClear}
              onSnooze={onSnooze}
              showFeedbackControls={canShowFeedbackControls}
              suggestion={suggestion}
            />
          ) : null}

          {expanded ? (
            <div className="mt-2.5 min-w-0 max-w-full border-t border-white/8 pt-2.5">
              {expandedAiSections.length ? (
                expandedAiSections.map((section) => (
                  <DetailSection
                    key={`${suggestion.id}-ai-detail-${section.title}`}
                    section={section}
                  />
                ))
              ) : visibleDetailSections.length ? (
                visibleDetailSections.map((section, index) => (
                  <DetailSection
                    key={`${suggestion.id}-detail-${section.title ?? index}`}
                    section={section}
                  />
                ))
              ) : (
                <p className="min-w-0 max-w-full break-words text-sm leading-6 text-[color:var(--text-muted)] [overflow-wrap:anywhere]">
                  <DetailItem item={suggestion.detail} sectionTitle="Details" />
                </p>
              )}
              {!detailSections.length && suggestion.bullets?.length ? (
                <ul className="mt-2 space-y-1 text-sm leading-5 text-[color:var(--text-muted)]">
                  {suggestion.bullets.map((bullet, index) => (
                    <li key={`${suggestion.id}-bullet-${index}`} className="flex min-w-0 gap-2">
                      <span className="mt-[0.55rem] h-1 w-1 shrink-0 rounded-full bg-[color:var(--text-soft)]" />
                      <span className="min-w-0 break-words [overflow-wrap:anywhere]">{bullet}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {!isAiInsight && suggestion.why ? (
                <p className="mt-2 min-w-0 max-w-full break-words text-sm leading-6 text-[color:var(--text-muted)] [overflow-wrap:anywhere]">
                  <span className="font-medium text-[color:var(--text-primary)]">Why: </span>
                  <DetailItem item={suggestion.why} sectionTitle="Why" />
                </p>
              ) : null}
              {!isAiInsight && suggestion.recommendedAction ? (
                <p className="mt-2 min-w-0 max-w-full break-words text-sm leading-6 text-[color:var(--text-muted)] [overflow-wrap:anywhere]">
                  <span className="font-medium text-[color:var(--text-primary)]">Action: </span>
                  <DetailItem item={suggestion.recommendedAction} sectionTitle="Action" />
                </p>
              ) : null}
              {sourceSubtext || sourceUrl ? (
                <div
                  className="mt-3 flex min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-1 border-t border-white/8 pt-2.5 text-[11px] leading-4 text-[color:var(--text-soft)] [overflow-wrap:anywhere]"
                  data-no-card-toggle={sourceUrl ? true : undefined}
                >
                  {sourceSubtext ? <SourceFooterText value={sourceSubtext} /> : null}
                  {sourceUrl ? (
                    <a
                      href={sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 text-[color:var(--icon-muted)] transition duration-200 hover:border-white/18 hover:text-[color:var(--icon-primary)]"
                      aria-label={`Open source for ${suggestion.title}`}
                      title="Open source"
                      data-no-card-toggle
                    >
                      {createElement(SourceIcon, { className: 'h-3.5 w-3.5', strokeWidth: 1.8 })}
                      <span className="sr-only">Open source</span>
                    </a>
                  ) : null}
                </div>
              ) : null}
              {showStartFocus ? (
                <div
                  className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/8 pt-3"
                  data-no-card-toggle
                >
                  <button
                    type="button"
                    className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/6 px-3 py-2 text-xs font-medium text-[color:var(--text-muted)] transition duration-200 hover:border-white/18 hover:text-[color:var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-45"
                    onClick={() => handleStartFocus()}
                    disabled={isFocusActive}
                    aria-label="Start Focus"
                    title={isFocusActive ? 'Focus timer already active' : 'Start Focus'}
                  >
                    {createElement(FocusIcon, { className: 'h-3.5 w-3.5', strokeWidth: 1.8 })}
                    Start Focus
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </article>
  )
}

export default function SuggestionFeed({
  activeSuggestionsTab,
  actionNotice,
  canUndo,
  dismissedHistoryItems,
  emptyHistoryLabel,
  expandedIds,
  feedbackState,
  handledItems = [],
  historyLabel,
  isFocusActive,
  isRefreshing,
  isWeekAheadRefreshing = false,
  lastRefreshedAt,
  onSuggestionsTabChange,
  onClearSnooze,
  onDismiss,
  onFeedbackChange,
  onFeedbackClear,
  onHandledRestore,
  onHistoryRestore,
  onMarkHandled,
  onRefresh,
  onWeekAhead,
  onSnooze,
  onSnoozeRestore,
  onStartFocus,
  onUndo,
  onSearchChange,
  onToggle,
  refreshStatusDetail = '',
  undoLabel,
  searchValue = '',
  snoozedItems = [],
  statusMessage,
  suggestions,
  weekAheadButtonLabel = 'Week Ahead',
}) {
  const [isHistoryOpen, setIsHistoryOpen] = useState(false)
  const [groupCollapseState, setGroupCollapseState] = useState(loadGroupCollapseState)
  const isInsightsTab = activeSuggestionsTab === 'insights'
  const refreshTimestamp = formatRefreshTimestamp(lastRefreshedAt)
  const normalizedSearchValue = searchValue.trim()
  const isAllSearchActive = !isInsightsTab && Boolean(normalizedSearchValue)
  const PanelIcon = commonIconMap.panelTitle
  const RefreshIcon = commonIconMap.refresh
  const WeekAheadIcon = commonIconMap.weekAhead
  const ClearSearchIcon = commonIconMap.close
  const UndoIcon = commonIconMap.restore
  const HistoryIcon = commonIconMap.history
  const SearchIcon = commonIconMap.search
  const refreshDisabled = isRefreshing
  const weekAheadDisabled = isRefreshing || isWeekAheadRefreshing || typeof onWeekAhead !== 'function'
  const undoDisabled = !canUndo
  const refreshLabel = isInsightsTab
    ? isRefreshing
      ? 'Refreshing Daily AI Briefing'
      : 'Refresh Daily AI Briefing'
    : isRefreshing
      ? 'Refreshing suggestions'
      : 'Refresh suggestions'
  const sourceGroups = isInsightsTab
    ? []
    : groupSourceSuggestions(suggestions).filter((group) => group.suggestions.length)
  const insightGroups = isInsightsTab ? groupInsightSuggestions(suggestions) : []
  const isFullPanelState = (isInsightsTab && isRefreshing) || !suggestions.length

  useEffect(() => {
    saveGroupCollapseState(groupCollapseState)
  }, [groupCollapseState])

  const toggleGroupCollapsed = (groupName) => {
    const groupKey = getGroupKey(groupName)

    setGroupCollapseState((currentState) => ({
      ...currentState,
      [groupKey]: !isGroupCollapsed(groupName, currentState),
    }))
  }

  return (
    <GlassCard className="flex h-full min-h-0 flex-col overflow-hidden rounded-[34px] border-white/10 bg-white/5 p-0 shadow-[0_14px_42px_rgba(0,0,0,0.12)]">
      <div className="border-b border-white/8 px-4.5 py-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {createElement(PanelIcon, {
              className: 'h-[18px] w-[18px] text-[color:var(--icon-primary)]',
              strokeWidth: 1.8,
            })}
            <h2 className="font-[var(--font-display)] text-[1.34rem] font-semibold tracking-[-0.035em] text-[color:var(--text-primary)]">
              Suggestions
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/8 bg-white/5 text-[color:var(--icon-muted)] transition duration-200 hover:bg-white/9 hover:text-[color:var(--icon-primary)] disabled:opacity-55"
              onClick={onRefresh}
              disabled={refreshDisabled}
              aria-label={refreshLabel}
              title={refreshLabel}
            >
              {createElement(RefreshIcon, { className: 'h-4 w-4', strokeWidth: 1.8 })}
            </button>
            <button
              type="button"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/8 bg-white/5 text-[color:var(--icon-muted)] transition duration-200 hover:bg-white/9 hover:text-[color:var(--icon-primary)] disabled:opacity-45"
              onClick={onUndo}
              disabled={undoDisabled}
              aria-label={undoLabel}
              title={undoLabel}
            >
              {createElement(UndoIcon, { className: 'h-4 w-4', strokeWidth: 1.8 })}
            </button>
            <button
              type="button"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/8 bg-white/5 text-[color:var(--icon-muted)] transition duration-200 hover:bg-white/9 hover:text-[color:var(--icon-primary)]"
              onClick={() => setIsHistoryOpen((currentState) => !currentState)}
              aria-label={historyLabel}
              title={historyLabel}
            >
              {createElement(HistoryIcon, { className: 'h-4 w-4', strokeWidth: 1.8 })}
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {suggestionTabs.map((tab) => {
              const isActive = activeSuggestionsTab === tab.id

              return (
                <button
                  key={tab.id}
                  type="button"
                  className={`rounded-full border px-3 py-1.5 text-[11px] font-medium tracking-[0.01em] transition duration-200 ${
                    isActive
                      ? 'border-white/14 bg-white/10 text-[color:var(--text-primary)]'
                      : 'border-white/8 bg-white/4 text-[color:var(--text-muted)] hover:text-[color:var(--text-primary)]'
                  }`}
                  onClick={() => onSuggestionsTabChange(tab.id)}
                >
                  {tab.label}
                </button>
              )
            })}
          </div>
          {isInsightsTab ? (
            <button
              type="button"
              className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-white/10 bg-white/6 px-3 py-1.5 text-[11px] font-medium text-[color:var(--text-muted)] transition duration-200 hover:border-white/18 hover:text-[color:var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
              onClick={onWeekAhead}
              disabled={weekAheadDisabled}
              aria-label="Generate Week Ahead Forecast"
              title="Generate Week Ahead Forecast"
            >
              {createElement(WeekAheadIcon, { className: 'h-3.5 w-3.5', strokeWidth: 1.8 })}
              {isWeekAheadRefreshing ? 'Planning...' : weekAheadButtonLabel}
            </button>
          ) : null}
        </div>

        {isInsightsTab && refreshTimestamp ? (
          <p className="mt-3 text-[11px] text-[color:var(--text-soft)]">
            Refreshed {refreshTimestamp}
            {refreshStatusDetail ? ` · ${refreshStatusDetail}` : ''}
          </p>
        ) : null}

        {!isInsightsTab && refreshTimestamp ? (
          <p className="mt-3 text-[11px] text-[color:var(--text-soft)]">
            Sources refreshed {refreshTimestamp} / {suggestions.length} card{suggestions.length === 1 ? '' : 's'}
          </p>
        ) : null}

        {isInsightsTab && statusMessage ? (
          <p className="mt-2 rounded-[16px] border border-white/8 bg-black/8 px-3 py-2 text-xs leading-5 text-[color:var(--text-muted)]">
            {statusMessage}
          </p>
        ) : null}

        {actionNotice ? (
          <p className="mt-2 rounded-[16px] border border-white/8 bg-white/6 px-3 py-2 text-xs leading-5 text-[color:var(--text-muted)]">
            {actionNotice}
          </p>
        ) : null}

        {!isInsightsTab ? (
          <div className="mt-3 flex items-center justify-between gap-3">
            <label className="flex min-w-0 flex-1 items-center gap-2.5 rounded-[16px] border border-white/8 bg-black/8 px-3 py-2 backdrop-blur-xl">
              {createElement(SearchIcon, {
                className: 'h-4 w-4 shrink-0 text-[color:var(--icon-soft)]',
                strokeWidth: 1.8,
              })}
              <input
                type="text"
                value={searchValue}
                onChange={(event) => onSearchChange?.(event.target.value)}
                placeholder="Search source cards..."
                className="w-full bg-transparent text-sm text-[color:var(--text-primary)] outline-none placeholder:text-[color:var(--text-soft)]"
              />
              {normalizedSearchValue ? (
                <button
                  type="button"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/8 bg-white/5 text-[color:var(--icon-muted)] transition duration-200 hover:text-[color:var(--icon-primary)]"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onSearchChange?.('')}
                  aria-label="Clear search"
                  title="Clear search"
                >
                  {createElement(ClearSearchIcon, { className: 'h-3.5 w-3.5', strokeWidth: 1.8 })}
                </button>
              ) : null}
            </label>
          </div>
        ) : null}

      </div>

      {isHistoryOpen ? (
        <div className="border-b border-white/8 bg-black/10 px-4.5 py-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[color:var(--text-soft)]">
              {historyLabel}
            </p>
            <button
              type="button"
              className="text-xs text-[color:var(--text-muted)] transition duration-200 hover:text-[color:var(--text-primary)]"
              onClick={() => setIsHistoryOpen(false)}
            >
              Close
            </button>
          </div>
          <div className="signal-scrollbar mt-3 max-h-72 space-y-4 overflow-y-auto pr-1">
            <section>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--text-soft)]">
                Snoozed
              </p>
              <div className="mt-2 space-y-2">
                {snoozedItems.length ? (
                  snoozedItems.map((item) => (
                    <article
                      key={item.cardActionId}
                      className="rounded-[16px] border border-white/8 bg-white/5 px-3 py-2"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[color:var(--text-primary)]">
                            {item.title}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[color:var(--text-soft)]">
                            {getDisplaySource(item.source)} / until {formatActionTimestamp(item.until)}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            className="rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)]"
                            onClick={() => onSnoozeRestore(item)}
                          >
                            Restore now
                          </button>
                          <button
                            type="button"
                            className="rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)]"
                            onClick={() => onClearSnooze(item)}
                          >
                            Clear
                          </button>
                        </div>
                      </div>
                    </article>
                  ))
                ) : (
                  <p className="rounded-[16px] border border-dashed border-white/10 bg-black/8 px-3 py-3 text-center text-sm text-[color:var(--text-muted)]">
                    No snoozed cards.
                  </p>
                )}
              </div>
            </section>

            <section>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--text-soft)]">
                Handled
              </p>
              <div className="mt-2 space-y-2">
                {handledItems.length ? (
                  handledItems.map((item) => (
                    <article
                      key={item.cardActionId}
                      className="rounded-[16px] border border-white/8 bg-white/5 px-3 py-2"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[color:var(--text-primary)]">
                            {item.title}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[color:var(--text-soft)]">
                            {getDisplaySource(item.source)} / handled {formatActionTimestamp(item.handledAt)}
                          </p>
                        </div>
                        <button
                          type="button"
                          className="shrink-0 rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)]"
                          onClick={() => onHandledRestore(item)}
                        >
                          Restore
                        </button>
                      </div>
                    </article>
                  ))
                ) : (
                  <p className="rounded-[16px] border border-dashed border-white/10 bg-black/8 px-3 py-3 text-center text-sm text-[color:var(--text-muted)]">
                    No handled cards.
                  </p>
                )}
              </div>
            </section>

            <section>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--text-soft)]">
                Dismissed
              </p>
              <div className="mt-2 space-y-2">
                {dismissedHistoryItems.length ? (
                  dismissedHistoryItems.map((item) => (
                    <article
                      key={item.id}
                      className="rounded-[16px] border border-white/8 bg-white/5 px-3 py-2"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[color:var(--text-primary)]">
                            {item.title}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[color:var(--text-soft)]">
                            {getDisplaySource(item.source)} / {formatDismissedTimestamp(item.dismissedAt)}
                          </p>
                        </div>
                        <button
                          type="button"
                          className="shrink-0 rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-[color:var(--text-muted)] transition duration-200 hover:border-white/20 hover:text-[color:var(--text-primary)]"
                          onClick={() => onHistoryRestore(item)}
                        >
                          Restore
                        </button>
                      </div>
                    </article>
                  ))
                ) : (
                  <p className="rounded-[16px] border border-dashed border-white/10 bg-black/8 px-3 py-3 text-center text-sm text-[color:var(--text-muted)]">
                    {emptyHistoryLabel}
                  </p>
                )}
              </div>
            </section>
          </div>
        </div>
      ) : null}

      <div
        className="signal-scrollbar min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-3.5"
      >
        <div className={isFullPanelState ? 'min-h-full' : 'flex min-w-0 flex-col gap-2 py-3.5'}>
          {isInsightsTab && isRefreshing ? (
          <div className="flex min-h-full items-center justify-center rounded-[24px] border border-dashed border-white/12 bg-black/8 p-8 text-center">
            <div className="max-w-[18rem]">
              <p className="text-lg font-semibold text-[color:var(--text-primary)]">
                Refreshing Daily AI Briefing...
              </p>
              <p className="mt-2 text-sm leading-6 text-[color:var(--text-muted)]">
                Northline is compressing source context before asking for decision cards.
              </p>
            </div>
          </div>
          ) : suggestions.length ? (
            isInsightsTab ? (
              insightGroups.map((group) => (
                <section key={group.title} className="space-y-2">
                  <div className="px-1 pt-1">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--text-soft)]">
                      {group.title}
                    </p>
                  </div>
                  {group.suggestions.map((suggestion) => {
                    const feedbackEntry = getInsightFeedbackForCard(feedbackState, suggestion)

                    return (
                      <SuggestionCard
                        key={suggestion.id}
                        expanded={Boolean(expandedIds[suggestion.id])}
                        feedbackEntry={feedbackEntry}
                        isFocusActive={isFocusActive}
                        onDismiss={() => onDismiss(suggestion)}
                        onFeedbackChange={onFeedbackChange}
                        onFeedbackClear={onFeedbackClear}
                        onMarkHandled={onMarkHandled}
                        onSnooze={onSnooze}
                        onStartFocus={onStartFocus}
                        onToggle={() => onToggle(suggestion.id)}
                        showFeedbackControls
                        showSourceEvidence={false}
                        suggestion={suggestion}
                      />
                    )
                  })}
                </section>
              ))
            ) : (
              sourceGroups.map((group) => {
                const isCollapsed = isAllSearchActive
                  ? false
                  : isGroupCollapsed(group.name, groupCollapseState)

                return (
                  <section key={group.name} className="min-w-0 space-y-2">
                    <SourceGroupHeader
                      fallbackTimestamp={lastRefreshedAt}
                      group={group}
                      isCollapsed={isCollapsed}
                      onToggleCollapsed={() => toggleGroupCollapsed(group.name)}
                    />
                    {!isCollapsed
                      ? group.suggestions.map((suggestion) => (
                          <SuggestionCard
                            key={suggestion.id}
                            expanded={Boolean(expandedIds[suggestion.id])}
                            feedbackEntry={null}
                            isFocusActive={isFocusActive}
                            onDismiss={() => onDismiss(suggestion)}
                            onFeedbackChange={onFeedbackChange}
                            onFeedbackClear={onFeedbackClear}
                            onMarkHandled={onMarkHandled}
                            onSnooze={onSnooze}
                            onStartFocus={onStartFocus}
                            onToggle={() => onToggle(suggestion.id)}
                            showFeedbackControls={false}
                            showSourceEvidence
                            suggestion={suggestion}
                          />
                        ))
                      : null}
                  </section>
                )
              })
            )
          ) : isInsightsTab ? (
          <div className="flex min-h-full items-center justify-center rounded-[24px] border border-dashed border-white/12 bg-black/8 p-8 text-center">
            <div className="max-w-[18rem]">
              <p className="text-lg font-semibold text-[color:var(--text-primary)]">
                Refresh the Daily AI Briefing to generate insight cards.
              </p>
              <p className="mt-2 text-sm leading-6 text-[color:var(--text-muted)]">
                The All tab still holds source-derived cards; Insights is reserved for AI briefing decisions.
              </p>
            </div>
          </div>
          ) : (
          <div className="flex min-h-full items-center justify-center rounded-[24px] border border-dashed border-white/12 bg-black/8 p-8 text-center">
            <div>
              <p className="text-lg font-semibold text-[color:var(--text-primary)]">
                {isAllSearchActive ? 'No source cards match that search.' : 'No suggestions match right now.'}
              </p>
              <p className="mt-2 text-sm leading-6 text-[color:var(--text-muted)]">
                {isAllSearchActive
                  ? 'Clear the search or try another source, title, or detail.'
                  : 'Refresh sources or open history for dismissed cards.'}
              </p>
            </div>
          </div>
          )}
        </div>
      </div>
    </GlassCard>
  )
}
