<script setup lang="ts">
// "guide / pick relays" above the title: the same trail as the page's BreadcrumbList JSON-LD.
import { computed } from 'vue'
import { useData, withBase } from 'vitepress'
const { theme, page } = useData()
const section = computed(() => {
  const slug = page.value.relativePath.replace(/\.md$/, '').replace(/(^|\/)index$/, '$1')
  for (const g of theme.value.nw.sections) for (const l of g.links) {
    const link = String(l).replace(/^\//, '')
    if (link === slug || `${link}/` === slug) return g.text
  }
  return ''
})
const suite = computed(() => (theme.value.nw.suite === 'dev' ? 'developers' : theme.value.nw.suite))
</script>
<template>
  <p v-if="page.relativePath !== 'index.md'" class="nw-crumbs"><a :href="withBase('/')">{{ suite }}</a><template v-if="section"> / {{ section.toLowerCase() }}</template></p>
</template>
