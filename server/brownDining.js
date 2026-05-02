import crypto from 'node:crypto'

const POSITIVE_FOOD_KEYWORDS = [
  { keyword: 'chicken', score: 4 },
  { keyword: 'turkey', score: 4 },
  { keyword: 'fish', score: 4 },
  { keyword: 'salmon', score: 4 },
  { keyword: 'egg', score: 3 },
  { keyword: 'eggs', score: 3 },
  { keyword: 'tofu', score: 3 },
  { keyword: 'beans', score: 3 },
  { keyword: 'lentils', score: 3 },
  { keyword: 'yogurt', score: 3 },
  { keyword: 'vegetables', score: 3 },
  { keyword: 'broccoli', score: 2 },
  { keyword: 'greens', score: 2 },
  { keyword: 'salad', score: 2 },
  { keyword: 'rice', score: 2 },
  { keyword: 'fruit', score: 2 },
  { keyword: 'sandwich', score: 2 },
  { keyword: 'lean', score: 2 },
  { keyword: 'grilled', score: 2 },
]

const PROTEIN_KEYWORDS = [
  'chicken',
  'turkey',
  'fish',
  'salmon',
  'egg',
  'eggs',
  'tofu',
  'beans',
  'lentils',
  'yogurt',
  'lean',
  'beef',
  'pork',
]

const LESS_IDEAL_KEYWORDS = [
  { keyword: 'fried', score: -4 },
  { keyword: 'fries', score: -3 },
  { keyword: 'dessert', score: -3 },
  { keyword: 'cake', score: -3 },
  { keyword: 'cookie', score: -3 },
  { keyword: 'brownie', score: -3 },
  { keyword: 'pasta', score: -2 },
  { keyword: 'cream', score: -2 },
  { keyword: 'alfredo', score: -2 },
  { keyword: 'pizza', score: -2 },
]

function startOfLocalDay(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function getDateKey(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function textMatchesKeyword(searchText, keyword) {
  return new RegExp(`(^|[^a-z0-9])${escapeRegExp(keyword)}([^a-z0-9]|$)`, 'i').test(searchText)
}

function normalizeText(value) {
  if (value === undefined || value === null) {
    return ''
  }

  return String(value).trim()
}

function normalizeStringArray(value) {
  if (Array.isArray(value)) {
    return value.map((item) => normalizeText(item)).filter(Boolean)
  }

  if (typeof value === 'string') {
    return value
      .split(/[,;\n]/)
      .map((item) => item.trim())
      .filter(Boolean)
  }

  return []
}

function normalizeItemDetails(value) {
  if (!Array.isArray(value)) {
    return []
  }

  return value
    .map((item) => {
      if (typeof item === 'string') {
        return {
          item: normalizeText(item),
          station: '',
          icons: [],
          allergens: [],
          description: '',
          itemType: '',
        }
      }

      return {
        item: normalizeText(item.item ?? item.name ?? item.title),
        station: normalizeText(item.station),
        icons: normalizeStringArray(item.icons),
        allergens: normalizeStringArray(item.allergens),
        description: normalizeText(item.description),
        itemType: normalizeText(item.itemType ?? item.type),
      }
    })
    .filter((item) => item.item)
}

function parseDate(value) {
  if (!value) {
    return startOfLocalDay().toISOString()
  }

  const normalizedValue = String(value).trim()
  const dateOnlyMatch = normalizedValue.match(/^(\d{4})-(\d{2})-(\d{2})$/)

  if (dateOnlyMatch) {
    return new Date(
      Number(dateOnlyMatch[1]),
      Number(dateOnlyMatch[2]) - 1,
      Number(dateOnlyMatch[3]),
    ).toISOString()
  }

  const parsedDate = new Date(normalizedValue)

  if (!Number.isNaN(parsedDate.getTime())) {
    return parsedDate.toISOString()
  }

  return startOfLocalDay().toISOString()
}

function getStableMealId(meal) {
  if (meal.id) {
    return String(meal.id)
  }

  return crypto
    .createHash('sha1')
    .update(`${meal.diningHall}-${meal.meal}-${meal.date}-${meal.items.join('|')}`)
    .digest('hex')
    .slice(0, 16)
}

function scoreItems(items, itemDetails = []) {
  return items.map((item) => {
    const detail = itemDetails.find((itemDetail) => itemDetail.item === item)
    const searchText = [item, detail?.station, detail?.description].filter(Boolean).join(' ').toLowerCase()
    const positiveScore = POSITIVE_FOOD_KEYWORDS.reduce(
      (score, { keyword, score: keywordScore }) =>
        textMatchesKeyword(searchText, keyword) ? score + keywordScore : score,
      0,
    )
    const lessIdealScore = LESS_IDEAL_KEYWORDS.reduce(
      (score, { keyword, score: keywordScore }) =>
        textMatchesKeyword(searchText, keyword) ? score + keywordScore : score,
      0,
    )
    const hasProteinKeyword = PROTEIN_KEYWORDS.some((keyword) =>
      textMatchesKeyword(searchText, keyword),
    )
    const isProteinOption = hasProteinKeyword && lessIdealScore > -3

    return {
      item,
      score: positiveScore + lessIdealScore,
      isProteinOption,
      isLessIdeal: lessIdealScore < 0 && positiveScore <= 4,
    }
  })
}

function normalizeMeal(rawMeal) {
  const itemDetails = normalizeItemDetails(rawMeal.itemDetails)
  const rawItems =
    rawMeal.items ??
    (itemDetails.length > 0 ? itemDetails.map((item) => item.item) : undefined) ??
    rawMeal.menuItems ??
    rawMeal.menu_items ??
    rawMeal.description ??
    rawMeal.summary
  const items = normalizeStringArray(rawItems)
  const scoredItems = scoreItems(items, itemDetails)
  const recommendedItems = scoredItems
    .filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, 5)
    .map(({ item }) => item)
  const avoidItems = scoredItems
    .filter((item) => item.isLessIdeal)
    .sort((left, right) => left.score - right.score)
    .slice(0, 4)
    .map(({ item }) => item)
  const proteinOptions = scoredItems
    .filter((item) => item.isProteinOption)
    .slice(0, 5)
    .map(({ item }) => item)
  const fitScore =
    scoredItems.reduce((score, item) => score + item.score, 0) +
    proteinOptions.length * 2 +
    recommendedItems.length

  const normalizedMeal = {
    id: normalizeText(rawMeal.id),
    diningHall:
      normalizeText(rawMeal.diningHall ?? rawMeal.hall ?? rawMeal.location ?? rawMeal.venue) ||
      'Brown dining',
    meal: normalizeText(rawMeal.meal ?? rawMeal.name ?? rawMeal.period) || 'Meal',
    date: parseDate(rawMeal.date ?? rawMeal.startsAt ?? rawMeal.start),
    locationId: normalizeText(rawMeal.locationId),
    address: normalizeText(rawMeal.address),
    menuName: normalizeText(rawMeal.menuName),
    hoursStart: normalizeText(rawMeal.hoursStart),
    hoursEnd: normalizeText(rawMeal.hoursEnd),
    items,
    itemDetails,
    recommendedItems,
    avoidItems,
    proteinOptions,
    notes:
      recommendedItems.length > 0
        ? 'Better fit for simple, protein-forward preferences.'
        : avoidItems.length > 0
          ? 'Less ideal fit for simple, protein-forward preferences.'
          : 'Menu fit is unclear; review before choosing.',
    source: 'Brown Dining',
    fitScore,
  }

  return {
    ...normalizedMeal,
    id: getStableMealId(normalizedMeal),
  }
}

function flattenJsonMeals(payload) {
  if (Array.isArray(payload) && payload.some((item) => item?.meals && !Array.isArray(item.meals))) {
    return payload.flatMap((location) => flattenBrownDiningLocation(location))
  }

  if (Array.isArray(payload)) {
    return payload.filter((meal) => Array.isArray(meal.items) || meal.menu || meal.description)
  }

  if (Array.isArray(payload?.meals)) {
    return payload.meals
  }

  if (Array.isArray(payload?.menus)) {
    return payload.menus
  }

  if (Array.isArray(payload?.halls)) {
    return payload.halls.flatMap((hall) =>
      (hall.meals ?? hall.menus ?? []).map((meal) => ({
        ...meal,
        diningHall: meal.diningHall ?? hall.name ?? hall.title,
      })),
    )
  }

  if (Array.isArray(payload?.locations)) {
    return payload.locations.flatMap((location) =>
      location?.meals && !Array.isArray(location.meals)
        ? flattenBrownDiningLocation(location)
        : (location.meals ?? location.menus ?? []).map((meal) => ({
            ...meal,
            diningHall: meal.diningHall ?? location.name ?? location.title,
          })),
    )
  }

  return []
}

function flattenBrownDiningLocation(location) {
  return Object.entries(location.meals ?? {}).flatMap(([dateKey, mealEntries]) => {
    if (!Array.isArray(mealEntries)) {
      return []
    }

    return mealEntries
      .map((mealEntry) => {
        const stations = Array.isArray(mealEntry.menu?.stations)
          ? mealEntry.menu.stations
          : []
        const itemDetails = stations.flatMap((station) =>
          (station.items ?? []).map((item) => ({
            item: item.item,
            station: station.name,
            icons: item.icons,
            allergens: item.allergens,
            description: item.description,
            itemType: item.itemType,
          })),
        )

        return {
          id: `${location.locationId ?? location.name}-${dateKey}-${mealEntry.meal ?? mealEntry.name}`,
          diningHall: location.name,
          locationId: location.locationId,
          address: location.locationAddress,
          meal: mealEntry.meal,
          menuName: mealEntry.name,
          date: dateKey || mealEntry.menu?.date,
          hoursStart: mealEntry.menu?.hours?.start,
          hoursEnd: mealEntry.menu?.hours?.end,
          items: itemDetails.map((item) => item.item),
          itemDetails,
        }
      })
      .filter((meal) => meal.items.length > 0)
  })
}

function decodeXmlText(value = '') {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim()
}

function getXmlTagValue(block, tagName) {
  const match = block.match(new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i'))

  return match ? decodeXmlText(match[1]) : ''
}

function stripHtml(value = '') {
  return value.replace(/<[^>]+>/g, ' ')
}

function parseRssMeals(xmlText) {
  const itemBlocks = [...xmlText.matchAll(/<item[^>]*>([\s\S]*?)<\/item>/gi)].map(
    (match) => match[1],
  )

  return itemBlocks.map((block) => {
    const title = getXmlTagValue(block, 'title')
    const description = stripHtml(getXmlTagValue(block, 'description'))
    const pubDate = getXmlTagValue(block, 'pubDate')
    const category = getXmlTagValue(block, 'category')
    const titleParts = title.split(/\s[-|]\s/)

    return {
      id: getXmlTagValue(block, 'guid') || title,
      diningHall: titleParts[0] || category || 'Brown dining',
      meal: titleParts[1] || 'Meal',
      date: pubDate,
      items: description,
    }
  })
}

function isJsonResponse(sourceUrl, contentType) {
  return contentType.includes('application/json') || sourceUrl.toLowerCase().endsWith('.json')
}

function isRssResponse(sourceUrl, contentType, bodyText) {
  const loweredSourceUrl = sourceUrl.toLowerCase()

  return (
    contentType.includes('application/rss+xml') ||
    contentType.includes('application/xml') ||
    contentType.includes('text/xml') ||
    loweredSourceUrl.endsWith('.rss') ||
    loweredSourceUrl.endsWith('.xml') ||
    bodyText.includes('<rss') ||
    bodyText.includes('<feed')
  )
}

function getTodayMeals(meals) {
  const todayKey = getDateKey()

  return meals.filter((meal) => getDateKey(new Date(meal.date)) === todayKey)
}

function getBestMeal(meals) {
  return (
    meals
      .slice()
      .sort((left, right) => {
        if (right.fitScore !== left.fitScore) {
          return right.fitScore - left.fitScore
        }

        return left.diningHall.localeCompare(right.diningHall)
      })[0] ?? null
  )
}

function getBestHallToday(todayMeals) {
  const hallScores = todayMeals.reduce((scores, meal) => {
    const currentScore = scores.get(meal.diningHall) ?? {
      mealCount: 0,
      fitScore: 0,
    }

    scores.set(meal.diningHall, {
      mealCount: currentScore.mealCount + 1,
      fitScore: currentScore.fitScore + meal.fitScore,
    })
    return scores
  }, new Map())

  return (
    Array.from(hallScores.entries()).sort((left, right) => {
      if (right[1].fitScore !== left[1].fitScore) {
        return right[1].fitScore - left[1].fitScore
      }

      return right[1].mealCount - left[1].mealCount
    })[0]?.[0] ?? null
  )
}

function getTopRecommendedItems(todayMeals) {
  return [
    ...new Set(
      todayMeals.flatMap((meal) => meal.recommendedItems).filter(Boolean),
    ),
  ].slice(0, 6)
}

function buildSnapshot({ mode, meals, syncedAt, message = '', sourceNote = '' }) {
  const hallsLoaded = new Set(meals.map((meal) => meal.diningHall)).size
  const todayMeals = getTodayMeals(meals)
  const bestMealToday = getBestMeal(todayMeals)

  return {
    mode,
    meals,
    syncedAt,
    message,
    summary: {
      hallsLoaded,
      mealsLoaded: meals.length,
      bestHallToday: getBestHallToday(todayMeals),
      bestMealToday,
      topRecommendedItems: getTopRecommendedItems(todayMeals),
      sourceNote,
    },
  }
}

function buildMockDiningMeals() {
  const today = startOfLocalDay()

  return [
    normalizeMeal({
      id: 'mock-ratty-lunch',
      diningHall: 'Sharpe Refectory',
      meal: 'Lunch',
      date: today,
      items: [
        'Grilled chicken',
        'Brown rice',
        'Roasted vegetables',
        'Greek yogurt',
        'Fruit',
        'Pasta bake',
      ],
    }),
    normalizeMeal({
      id: 'mock-vdub-dinner',
      diningHall: 'Verney-Woolley',
      meal: 'Dinner',
      date: today,
      items: [
        'Turkey sandwich',
        'Vegetable soup',
        'Salad greens',
        'Fried chicken tenders',
        'Cookies',
      ],
    }),
    normalizeMeal({
      id: 'mock-ivy-breakfast',
      diningHall: 'Ivy Room',
      meal: 'Breakfast',
      date: today,
      items: ['Egg sandwich', 'Fruit cup', 'Yogurt parfait', 'Fried potatoes'],
    }),
  ]
}

function isMockSourceFallbackEnabled() {
  return ['1', 'true', 'yes', 'on'].includes(
    String(process.env.ENABLE_MOCK_SOURCE_FALLBACKS ?? '').toLowerCase(),
  )
}

async function fetchLiveDiningMeals(sourceUrl) {
  const response = await fetch(sourceUrl, {
    headers: {
      Accept: 'application/json, application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.4',
    },
  })

  if (!response.ok) {
    throw new Error(`Brown Dining request failed with ${response.status}`)
  }

  const contentType = response.headers.get('content-type') ?? ''
  const bodyText = await response.text()

  if (isJsonResponse(sourceUrl, contentType)) {
    const payload = JSON.parse(bodyText)
    return flattenJsonMeals(payload).map((meal) => normalizeMeal(meal))
  }

  if (isRssResponse(sourceUrl, contentType, bodyText)) {
    return parseRssMeals(bodyText).map((meal) => normalizeMeal(meal))
  }

  return null
}

export async function getBrownDiningSnapshot() {
  const sourceUrl = process.env.BROWN_DINING_SOURCE_URL

  if (!sourceUrl) {
    if (isMockSourceFallbackEnabled()) {
      return buildSnapshot({
        mode: 'mock',
        meals: buildMockDiningMeals(),
        syncedAt: new Date().toISOString(),
        message: 'BROWN_DINING_SOURCE_URL is not configured; explicit mock source fallback is enabled',
        sourceNote: 'Explicit mock Brown Dining menus are enabled.',
      })
    }

    return buildSnapshot({
      mode: 'not_connected',
      meals: [],
      syncedAt: new Date().toISOString(),
      message: 'BROWN_DINING_SOURCE_URL is not configured',
      sourceNote: 'Brown Dining source is not connected.',
    })
  }

  try {
    const liveMeals = await fetchLiveDiningMeals(sourceUrl)

    if (!liveMeals) {
      if (isMockSourceFallbackEnabled()) {
        return buildSnapshot({
          mode: 'mock',
          meals: buildMockDiningMeals(),
          syncedAt: new Date().toISOString(),
          message:
            'Configured Brown Dining source is not a supported JSON or RSS/XML feed. Explicit mock source fallback is enabled.',
          sourceNote:
            'Live menu parsing is deferred until a stable public Brown Dining menu source is available.',
        })
      }

      return buildSnapshot({
        mode: 'unavailable',
        meals: [],
        syncedAt: new Date().toISOString(),
        message:
          'Configured Brown Dining source is not a supported JSON or RSS/XML feed.',
        sourceNote:
          'Live menu parsing is deferred until a stable public Brown Dining menu source is available.',
      })
    }

    return buildSnapshot({
      mode: 'live',
      meals: liveMeals,
      syncedAt: new Date().toISOString(),
      sourceNote: 'Parsed configured public Brown Dining source.',
    })
  } catch (error) {
    return buildSnapshot({
      mode: 'error',
      meals: [],
      syncedAt: new Date().toISOString(),
      message:
        error instanceof Error
          ? error.message
          : 'Unable to load Brown Dining menus.',
      sourceNote: 'Configured Brown Dining source failed.',
    })
  }
}
