import { describe, expect, test } from 'bun:test'
import {
  calculateServerPrice,
  formatHourly,
  formatMonthly,
  formatServerPriceComponents,
  formatServerPriceTooltip,
  serverPriceAddonNames,
  type PricingCatalog,
  type ServerForPricing,
} from '../src/lib/price'

const samplePricing: PricingCatalog = {
  currency: 'EUR',
  vat_rate: '19.00',
  server_backup: { percentage: '20.00' },
  primary_ips: [
    {
      type: 'ipv4',
      prices: [
        {
          location: 'nbg1',
          price_hourly: { net: '0.0008', gross: '0.000952' },
          price_monthly: { net: '0.5000', gross: '0.5950' },
        },
        {
          location: 'ash',
          price_hourly: { net: '0.0008', gross: '0.000952' },
          price_monthly: { net: '0.5000', gross: '0.5950' },
        },
      ],
    },
    {
      type: 'ipv6',
      prices: [
        {
          location: 'nbg1',
          price_hourly: { net: '0.0000', gross: '0.0000' },
          price_monthly: { net: '0.0000', gross: '0.0000' },
        },
      ],
    },
  ],
  server_types: [
    {
      id: 105,
      name: 'cx33',
      prices: [
        {
          location: 'nbg1',
          price_hourly: { net: '0.0136', gross: '0.016184' },
          price_monthly: { net: '8.4900', gross: '10.1031' },
        },
      ],
    },
  ],
}

const baseServer: ServerForPricing = {
  server_type: {
    id: 105,
    name: 'cx33',
    prices: [
      {
        location: 'nbg1',
        price_hourly: { net: '0.0136', gross: '0.016184' },
        price_monthly: { net: '8.4900', gross: '10.1031' },
      },
    ],
  },
  location: { name: 'nbg1' },
  public_net: {
    ipv4: null,
    ipv6: { ip: '2a01:4f8::/64' },
  },
  backup_window: null,
}

describe('calculateServerPrice', () => {
  test('returns base server price when no IPv4 or backups are attached', () => {
    const result = calculateServerPrice(baseServer, samplePricing)
    expect(result).not.toBeNull()
    expect(result!.currency).toBe('EUR')
    expect(result!.location).toBe('nbg1')
    expect(result!.total.hourly.net).toBeCloseTo(0.0136, 6)
    expect(result!.total.monthly.net).toBeCloseTo(8.49, 4)
    expect(result!.total.monthly.gross).toBeCloseTo(10.1031, 4)
    expect(result!.ipv4).toBeNull()
    expect(serverPriceAddonNames(result!)).toEqual([])
  })

  test('adds Primary IPv4 price from /pricing when public IPv4 is attached', () => {
    const serverWithIpv4: ServerForPricing = {
      ...baseServer,
      public_net: {
        ipv4: { ip: '1.2.3.4' },
        ipv6: { ip: '2a01:4f8::/64' },
      },
    }
    const result = calculateServerPrice(serverWithIpv4, samplePricing)
    expect(result).not.toBeNull()
    expect(result!.total.hourly.net).toBeCloseTo(0.0144, 6)
    expect(result!.total.monthly.net).toBeCloseTo(8.99, 4)
    expect(result!.total.hourly.gross).toBeCloseTo(0.017136, 6)
    expect(result!.total.monthly.gross).toBeCloseTo(10.6981, 4)
    expect(serverPriceAddonNames(result!)).toEqual(['IPv4'])
    expect(formatServerPriceComponents(result!, 'net')).toHaveLength(2)
  })

  test('applies backup percentage strictly to base server price (not IPv4)', () => {
    const serverWithAll: ServerForPricing = {
      ...baseServer,
      public_net: {
        ipv4: { ip: '1.2.3.4' },
        ipv6: null,
      },
      backup_window: '22-02',
    }
    const result = calculateServerPrice(serverWithAll, samplePricing)
    expect(result).not.toBeNull()
    // Base 8.49 * 0.2 = 1.698; total = 8.49 + 0.50 + 1.698 = 10.688
    expect(result!.backups?.percentage).toBe(20)
    expect(result!.backups?.monthly.net).toBeCloseTo(1.698, 4)
    expect(result!.total.monthly.net).toBeCloseTo(10.688, 4)
    expect(serverPriceAddonNames(result!)).toEqual(['IPv4', 'backups +20%'])
  })

  test('prefers live /pricing server_types prices over stale server.server_type.prices', () => {
    const staleServer: ServerForPricing = {
      ...baseServer,
      server_type: {
        id: 105,
        name: 'cx33',
        prices: [
          {
            location: 'nbg1',
            price_hourly: { net: '0.0100', gross: '0.0119' },
            price_monthly: { net: '6.0000', gross: '7.1400' },
          },
        ],
      },
    }
    const result = calculateServerPrice(staleServer, samplePricing)
    expect(result!.base.monthly.net).toBeCloseTo(8.49, 4)
  })

  test('falls back to server.server_type.prices when pricing is not loaded yet', () => {
    const result = calculateServerPrice(baseServer, null)
    expect(result).not.toBeNull()
    expect(result!.pricingLoaded).toBe(false)
    expect(result!.base.monthly.net).toBeCloseTo(8.49, 4)
    expect(result!.total.monthly.net).toBeCloseTo(8.49, 4)
    expect(result!.currency).toBe('EUR')
  })

  test('respects non-EUR currency from /pricing', () => {
    const usdPricing: PricingCatalog = {
      ...samplePricing,
      currency: 'USD',
      vat_rate: '0.00',
    }
    const result = calculateServerPrice(baseServer, usdPricing)
    expect(result!.currency).toBe('USD')
    expect(formatMonthly(result!.total.monthly.net, result!.currency)).toContain('$')
    expect(formatHourly(result!.total.hourly.net, result!.currency)).toContain('$')
    const tooltip = formatServerPriceTooltip(result!, 'net')
    expect(tooltip).not.toContain('VAT')
  })
})
