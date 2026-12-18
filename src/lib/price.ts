/**
 * Price helpers for Hetzner resources. All prices and currency come from the
 * Hetzner Cloud API (/pricing and resource endpoints) — nothing is hardcoded.
 */
export type TaxMode = 'net' | 'gross'

export interface PriceAmount {
  net: string
  gross: string
}

export interface LocationPrice {
  location: string
  price_hourly: PriceAmount
  price_monthly: PriceAmount
}

export interface PricePair {
  hourly: { net: number; gross: number }
  monthly: { net: number; gross: number }
}

export interface ServerForPricing {
  server_type: {
    id?: number
    name: string
    prices?: LocationPrice[] | null
  }
  location: {
    name: string
  }
  public_net?: {
    ipv4?: { ip?: string } | null
    ipv6?: { ip?: string } | null
  } | null
  backup_window?: string | null
}

export interface PricingCatalog {
  currency?: string
  vat_rate?: string
  primary_ips?: {
    type: 'ipv4' | 'ipv6'
    prices: LocationPrice[]
  }[]
  server_backup?: {
    percentage: string
  }
  server_types?: {
    id: number
    name: string
    prices: LocationPrice[]
  }[]
}

export interface ServerPriceBreakdown {
  currency: string
  location: string
  vatRate: number
  base: PricePair
  ipv4: PricePair | null
  ipv6: PricePair | null
  backups: (PricePair & { percentage: number }) | null
  total: PricePair
  pricingLoaded: boolean
}

const hourlyFormatters = new Map<string, Intl.NumberFormat>()
const monthlyFormatters = new Map<string, Intl.NumberFormat>()

function getHourlyFormatter(currency: string): Intl.NumberFormat {
  const code = currency || 'EUR'
  let formatter = hourlyFormatters.get(code)
  if (!formatter) {
    formatter = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 4,
      maximumFractionDigits: 4,
    })
    hourlyFormatters.set(code, formatter)
  }
  return formatter
}

function getMonthlyFormatter(currency: string): Intl.NumberFormat {
  const code = currency || 'EUR'
  let formatter = monthlyFormatters.get(code)
  if (!formatter) {
    formatter = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
    monthlyFormatters.set(code, formatter)
  }
  return formatter
}

export function formatHourly(value: string | number, currency = 'EUR'): string {
  const num = typeof value === 'string' ? Number(value) : value
  return Number.isFinite(num) ? getHourlyFormatter(currency).format(num) : '—'
}

export function formatMonthly(value: string | number, currency = 'EUR'): string {
  const num = typeof value === 'string' ? Number(value) : value
  return Number.isFinite(num) ? getMonthlyFormatter(currency).format(num) : '—'
}

export function pickTaxAmount(amount: PriceAmount, mode: TaxMode = 'net'): string {
  return mode === 'gross' ? amount.gross : amount.net
}

function toPricePair(entry: LocationPrice): PricePair {
  return {
    hourly: {
      net: Number(entry.price_hourly.net) || 0,
      gross: Number(entry.price_hourly.gross) || 0,
    },
    monthly: {
      net: Number(entry.price_monthly.net) || 0,
      gross: Number(entry.price_monthly.gross) || 0,
    },
  }
}

function hasPositivePrice(pair: PricePair | null | undefined): pair is PricePair {
  if (!pair) return false
  return pair.hourly.net > 0 || pair.monthly.net > 0 || pair.hourly.gross > 0 || pair.monthly.gross > 0
}

/**
 * Picks the exact price entry for a location, or null if not found.
 */
export function exactPriceForLocation(
  prices: LocationPrice[] | null | undefined,
  location: string | null | undefined,
): LocationPrice | null {
  if (!prices?.length || !location) return null
  return prices.find((p) => p.location === location) ?? null
}

/**
 * Picks the price entry for a location. Falls back to the cheapest
 * location when the location is unknown or not priced.
 */
export function priceForLocation(
  prices: LocationPrice[] | null | undefined,
  location: string | null | undefined,
): LocationPrice | null {
  if (!prices?.length) return null
  const exact = exactPriceForLocation(prices, location)
  if (exact) return exact
  return prices.reduce((min, p) => (Number(p.price_hourly.net) < Number(min.price_hourly.net) ? p : min))
}

/**
 * Looks up Primary IP pricing (IPv4 or IPv6) for a location from GET /pricing.
 */
export function primaryIpPriceForLocation(
  pricing: PricingCatalog | null | undefined,
  type: 'ipv4' | 'ipv6',
  location: string | null | undefined,
): LocationPrice | null {
  const prices = pricing?.primary_ips?.find((entry) => entry.type === type)?.prices
  if (!prices?.length) return null
  return priceForLocation(prices, location)
}

/**
 * Computes the effective server price from live Hetzner API data:
 * base server type price + attached Primary IPv4 / IPv6 + enabled backups surcharge.
 *
 * Prefers server type prices from GET /pricing (kept in lockstep with Primary IPs,
 * backup percentage, currency, and VAT rate) and falls back to server.server_type.prices
 * when /pricing has not loaded yet or omits a deprecated server type.
 */
export function calculateServerPrice(
  server: ServerForPricing,
  pricing: PricingCatalog | null | undefined,
): ServerPriceBreakdown | null {
  const location = server.location.name
  const pricingServerType = pricing?.server_types?.find(
    (st) => (server.server_type.id !== undefined && st.id === server.server_type.id) || st.name === server.server_type.name,
  )

  const baseEntry =
    exactPriceForLocation(pricingServerType?.prices, location) ??
    exactPriceForLocation(server.server_type.prices, location) ??
    priceForLocation(pricingServerType?.prices, location) ??
    priceForLocation(server.server_type.prices, location)

  if (!baseEntry) return null

  const resolvedLocation = baseEntry.location
  const base = toPricePair(baseEntry)

  const ipv4Entry = server.public_net?.ipv4 ? primaryIpPriceForLocation(pricing, 'ipv4', resolvedLocation) : null
  const ipv4 = ipv4Entry ? toPricePair(ipv4Entry) : null

  const ipv6Entry = server.public_net?.ipv6 ? primaryIpPriceForLocation(pricing, 'ipv6', resolvedLocation) : null
  const ipv6 = ipv6Entry ? toPricePair(ipv6Entry) : null

  let backups: (PricePair & { percentage: number }) | null = null
  if (server.backup_window && pricing?.server_backup?.percentage) {
    const percentage = Number(pricing.server_backup.percentage)
    if (Number.isFinite(percentage) && percentage > 0) {
      const factor = percentage / 100
      backups = {
        percentage,
        hourly: {
          net: base.hourly.net * factor,
          gross: base.hourly.gross * factor,
        },
        monthly: {
          net: base.monthly.net * factor,
          gross: base.monthly.gross * factor,
        },
      }
    }
  }

  const total: PricePair = {
    hourly: {
      net: base.hourly.net + (ipv4?.hourly.net ?? 0) + (ipv6?.hourly.net ?? 0) + (backups?.hourly.net ?? 0),
      gross: base.hourly.gross + (ipv4?.hourly.gross ?? 0) + (ipv6?.hourly.gross ?? 0) + (backups?.hourly.gross ?? 0),
    },
    monthly: {
      net: base.monthly.net + (ipv4?.monthly.net ?? 0) + (ipv6?.monthly.net ?? 0) + (backups?.monthly.net ?? 0),
      gross: base.monthly.gross + (ipv4?.monthly.gross ?? 0) + (ipv6?.monthly.gross ?? 0) + (backups?.monthly.gross ?? 0),
    },
  }

  const vatRate = Number(pricing?.vat_rate ?? 0)

  return {
    currency: pricing?.currency || 'EUR',
    location: resolvedLocation,
    vatRate: Number.isFinite(vatRate) ? vatRate : 0,
    base,
    ipv4,
    ipv6,
    backups,
    total,
    pricingLoaded: pricing != null,
  }
}

/**
 * Short list of paid add-ons included in the server total (e.g. "IPv4", "backups").
 */
export function serverPriceAddonNames(breakdown: ServerPriceBreakdown): string[] {
  const addons: string[] = []
  if (hasPositivePrice(breakdown.ipv4)) addons.push('IPv4')
  if (hasPositivePrice(breakdown.ipv6)) addons.push('IPv6')
  if (hasPositivePrice(breakdown.backups)) addons.push(`backups +${breakdown.backups.percentage}%`)
  return addons
}

/**
 * Formats component parts of a server price breakdown, e.g.
 * "server €8.49 + IPv4 €0.50".
 */
export function formatServerPriceComponents(breakdown: ServerPriceBreakdown, mode: TaxMode = 'net'): string[] {
  const { currency } = breakdown
  const parts = [`server ${formatMonthly(breakdown.base.monthly[mode], currency)}`]
  if (hasPositivePrice(breakdown.ipv4)) {
    parts.push(`IPv4 ${formatMonthly(breakdown.ipv4.monthly[mode], currency)}`)
  }
  if (hasPositivePrice(breakdown.ipv6)) {
    parts.push(`IPv6 ${formatMonthly(breakdown.ipv6.monthly[mode], currency)}`)
  }
  if (hasPositivePrice(breakdown.backups)) {
    parts.push(`backups ${formatMonthly(breakdown.backups.monthly[mode], currency)} (+${breakdown.backups.percentage}%)`)
  }
  return parts
}

/**
 * Human-readable breakdown lines for tooltips / details.
 */
export function formatServerPriceTooltip(breakdown: ServerPriceBreakdown, mode: TaxMode = 'net'): string {
  const { currency, vatRate, location } = breakdown
  const taxSuffix = mode === 'gross' && vatRate > 0 ? `incl. ${vatRate}% VAT` : 'net'
  const components = formatServerPriceComponents(breakdown, mode).join(' + ')
  const lines = [
    `${formatHourly(breakdown.total.hourly[mode], currency)}/h · ${formatMonthly(breakdown.total.monthly[mode], currency)}/mo (${taxSuffix}, ${location})`,
    components,
  ]
  if (vatRate > 0) {
    const altMode: TaxMode = mode === 'net' ? 'gross' : 'net'
    const altLabel = altMode === 'gross' ? `incl. ${vatRate}% VAT` : 'net'
    lines.push(
      `${formatHourly(breakdown.total.hourly[altMode], currency)}/h · ${formatMonthly(breakdown.total.monthly[altMode], currency)}/mo (${altLabel})`,
    )
  }
  return lines.join('\n')
}
