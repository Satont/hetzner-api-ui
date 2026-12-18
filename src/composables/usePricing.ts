import { computed, ref, watch } from 'vue'
import { useApi } from '@/composables/useApi'
import { useProjectsStore } from '@/stores/projects'
import type { TaxMode } from '@/lib/price'
import type { ResponseItem } from '@/api/client'
import type { operations } from '@/api/schema'

export type Pricing = ResponseItem<operations['get_pricing'], 'pricing'>

// /pricing is identical for every call within a project token — share a reactive cache.
const cache = ref<Record<string, Pricing>>({})
const inFlight = new Map<string, Promise<Pricing | undefined>>()

const TAX_MODE_KEY = 'hetzner-ui:tax-mode'

function initialTaxMode(): TaxMode {
  try {
    const stored = localStorage.getItem(TAX_MODE_KEY)
    if (stored === 'net' || stored === 'gross') return stored
  } catch {
    // ignore storage errors
  }
  return 'net'
}

const taxMode = ref<TaxMode>(initialTaxMode())

watch(taxMode, (value) => {
  try {
    localStorage.setItem(TAX_MODE_KEY, value)
  } catch {
    // ignore storage errors
  }
})

/**
 * Lazily fetches and caches GET /pricing for the active project.
 * Safe to call from multiple components — requests are deduped and state is shared.
 */
export function usePricing() {
  const { client, unwrap } = useApi()
  const store = useProjectsStore()

  const pricing = computed<Pricing | null>(() => {
    const token = store.activeProject?.token
    if (!token) return null
    return cache.value[token] ?? null
  })

  const currency = computed<string>(() => pricing.value?.currency || 'EUR')
  const vatRate = computed<number>(() => {
    const rate = Number(pricing.value?.vat_rate ?? 0)
    return Number.isFinite(rate) ? rate : 0
  })

  const loading = ref(false)
  const error = ref<string | null>(null)

  async function load(force = false): Promise<Pricing | undefined> {
    const token = store.activeProject?.token
    if (!token) return undefined

    if (!force) {
      const cached = cache.value[token]
      if (cached) return cached
    }

    loading.value = true
    error.value = null

    let promise = force ? undefined : inFlight.get(token)
    if (!promise) {
      const request = (async () => {
        try {
          const data = unwrap(await client().GET('/pricing'))
          const value = data.pricing
          if (value) {
            cache.value = { ...cache.value, [token]: value }
          }
          return value
        } catch {
          return undefined
        }
      })()
      promise = request.finally(() => {
        if (inFlight.get(token) === promise) {
          inFlight.delete(token)
        }
      })
      inFlight.set(token, promise)
    }

    const value = await promise
    loading.value = false
    if (value === undefined) error.value = 'Failed to load pricing.'
    return value
  }

  function toggleTaxMode() {
    taxMode.value = taxMode.value === 'net' ? 'gross' : 'net'
  }

  return { pricing, currency, vatRate, taxMode, toggleTaxMode, loading, error, load }
}
