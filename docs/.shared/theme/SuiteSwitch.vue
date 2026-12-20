<script setup lang="ts">
// Guide · Developers · Protocol. Plain links (target="_self"): each suite is its own site.
import { computed } from 'vue'
import { useData } from 'vitepress'
import { suiteLinks } from './nav'
const { theme, page } = useData()
const links = computed(() => suiteLinks(theme.value.nw.suite, page.value.relativePath))
</script>
<template>
  <nav class="nw-switch" aria-label="Docs suites">
    <a v-for="l in links" :key="l.id" :href="l.href" target="_self" :data-k="l.id" :aria-current="l.current ? 'true' : undefined"><span class="dot" aria-hidden="true"></span>{{ l.label }}</a>
  </nav>
</template>
