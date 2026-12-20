<script setup lang="ts">
import { computed } from 'vue'
import { useData, withBase } from 'vitepress'
const { page } = useData()
const twin = computed(() => page.value.relativePath)
</script>
<template>
  <p class="nw-outline-md"><a :href="withBase('/' + twin)" target="_self" title="This page as Markdown">{{ twin.split('/').pop() }}</a></p>
</template>
