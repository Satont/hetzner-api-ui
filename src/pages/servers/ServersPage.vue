<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Plus, RefreshCw } from 'lucide-vue-next'
import { useApi } from '@/composables/useApi'
import { usePagedResource } from '@/composables/usePagedResource'
import { usePricing } from '@/composables/usePricing'
import {
  calculateServerPrice,
  formatHourly,
  formatMonthly,
  formatServerPriceTooltip,
  serverPriceAddonNames,
} from '@/lib/price'
import type { Server } from './types'
import PageHeader from '@/components/shared/PageHeader.vue'
import PaginationBar from '@/components/shared/PaginationBar.vue'
import ErrorState from '@/components/shared/ErrorState.vue'
import StatusBadge from '@/components/shared/StatusBadge.vue'
import MaskedValue from '@/components/shared/MaskedValue.vue'
import LabelsBadges from '@/components/shared/LabelsBadges.vue'
import CreateServerDialog from './CreateServerDialog.vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

const { client, unwrap } = useApi()
const router = useRouter()
const { pricing, vatRate, taxMode, load: loadPricing } = usePricing()

const { items, loading, error, pageInfo, reload } = usePagedResource<Server>(async ({ page, per_page }) => {
  const data = unwrap(
    await client().GET('/servers', { params: { query: { page, per_page, sort: ['id:desc'] } } }),
  )
  return { items: data.servers ?? [], pagination: data.meta?.pagination ?? {} }
})

onMounted(() => void loadPricing())

function refreshAll() {
  void loadPricing(true)
  void reload()
}

const createOpen = ref(false)

const rows = computed(() =>
  items.value.map((server) => {
    const price = calculateServerPrice(server, pricing.value)
    const addons = price ? serverPriceAddonNames(price) : []
    return {
      server,
      price,
      addonsHint: addons.length ? `+${addons.join(', ')}` : null,
    }
  }),
)
</script>

<template>
  <div class="space-y-4">
    <PageHeader title="Servers" description="Virtual servers running in your Hetzner Cloud project.">
      <Button variant="outline" size="sm" :disabled="loading" @click="refreshAll()">
        <RefreshCw class="mr-2 size-4" />
        Refresh
      </Button>
      <Button size="sm" @click="createOpen = true">
        <Plus class="mr-2 size-4" />
        Create server
      </Button>
    </PageHeader>

    <ErrorState v-if="error" :error="error" @retry="refreshAll()" />

    <div class="rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Public IPv4</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>
              Price
              <span v-if="vatRate > 0" class="font-normal text-muted-foreground">
                ({{ taxMode === 'gross' ? 'gross' : 'net' }})
              </span>
            </TableHead>
            <TableHead>Location</TableHead>
            <TableHead>Labels</TableHead>
            <TableHead>Created</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <template v-if="loading">
            <TableRow v-for="i in 5" :key="i">
              <TableCell colspan="8"><Skeleton class="h-5 w-full" /></TableCell>
            </TableRow>
          </template>
          <TableRow v-else-if="!items.length">
            <TableCell colspan="8" class="py-8 text-center text-muted-foreground">No servers.</TableCell>
          </TableRow>
          <TableRow
            v-for="{ server, price, addonsHint } in rows"
            v-else
            :key="server.id"
            class="cursor-pointer"
            @click="router.push(`/servers/${server.id}`)"
          >
            <TableCell class="font-medium">{{ server.name }}</TableCell>
            <TableCell><StatusBadge :status="server.status" /></TableCell>
            <TableCell><MaskedValue :value="server.public_net.ipv4?.ip" /></TableCell>
            <TableCell>{{ server.server_type.name }}</TableCell>
            <TableCell>
              <template v-if="price">
                <Tooltip>
                  <TooltipTrigger as-child>
                    <div class="inline-block">
                      <div>
                        {{ formatHourly(price.total.hourly[taxMode], price.currency) }}/h
                      </div>
                      <div class="text-xs text-muted-foreground">
                        {{ formatMonthly(price.total.monthly[taxMode], price.currency) }}/mo
                        <span v-if="addonsHint">· {{ addonsHint }}</span>
                      </div>
                    </div>
                  </TooltipTrigger>
                  <TooltipContent class="whitespace-pre-line">
                    {{ formatServerPriceTooltip(price, taxMode) }}
                  </TooltipContent>
                </Tooltip>
              </template>
              <span v-else class="text-muted-foreground">—</span>
            </TableCell>
            <TableCell>{{ server.location.name }}</TableCell>
            <TableCell><LabelsBadges :labels="server.labels" /></TableCell>
            <TableCell class="text-muted-foreground">
              {{ server.created ? new Date(server.created).toLocaleString() : '—' }}
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>

    <PaginationBar :page-info="pageInfo" :loading="loading" @change="reload" />

    <CreateServerDialog v-model:open="createOpen" @created="reload()" />
  </div>
</template>
