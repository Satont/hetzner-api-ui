<script setup lang="ts">
import { Moon, Sun } from 'lucide-vue-next'
import AppSidebar from '@/components/AppSidebar.vue'
import NoProjectState from '@/components/NoProjectState.vue'
import { Button } from '@/components/ui/button'
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar'
import { Toaster } from '@/components/ui/sonner'
import { useProjectsStore } from '@/stores/projects'
import { usePricing } from '@/composables/usePricing'
import { useTheme } from '@/composables/useTheme'

const store = useProjectsStore()
const { vatRate, taxMode, toggleTaxMode } = usePricing()
const { theme, toggleTheme } = useTheme()
</script>

<template>
  <SidebarProvider>
    <AppSidebar />
    <SidebarInset>
      <header class="flex h-12 items-center gap-2 border-b px-4">
        <SidebarTrigger />
        <span v-if="store.activeProject" class="text-sm text-muted-foreground">
          {{ store.activeProject.name }}
        </span>
        <div class="ml-auto flex items-center gap-1">
          <Button
            v-if="store.activeProject && vatRate > 0"
            variant="ghost"
            size="sm"
            class="h-8 px-2 text-xs text-muted-foreground"
            :title="taxMode === 'gross' ? 'Switch to net prices (excl. VAT)' : `Switch to gross prices (incl. ${vatRate}% VAT)`"
            @click="toggleTaxMode"
          >
            {{ taxMode === 'gross' ? `Incl. ${vatRate}% VAT` : 'Excl. VAT' }}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            :title="theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'"
            @click="toggleTheme"
          >
            <Sun v-if="theme === 'dark'" class="size-4" />
            <Moon v-else class="size-4" />
          </Button>
        </div>
      </header>
      <main class="flex-1 p-6">
        <NoProjectState v-if="!store.activeProject" />
        <RouterView v-else />
      </main>
    </SidebarInset>
    <Toaster rich-colors position="top-right" />
  </SidebarProvider>
</template>
