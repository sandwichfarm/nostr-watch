<script setup lang="ts">
// The app's 24 px status strip: suites, this page as Markdown, the suite's llms.txt, the app, the code.
import { computed } from 'vue'
import { useData, withBase } from 'vitepress'
import { suiteLinks } from './nav'
const { theme, page } = useData()
const links = computed(() => suiteLinks(theme.value.nw.suite, page.value.relativePath))
const twin = computed(() => withBase('/' + (page.value.isNotFound ? 'index.md' : page.value.relativePath)))
</script>
<template>
  <footer class="nw-statusbar" aria-label="Docs status">
    <a class="seg hide-sm" href="/" target="_self"><i class="live" aria-hidden="true"></i><b>docs</b></a>
    <nav class="sb-switch" aria-label="Suites">
      <template v-for="(l, i) in links" :key="l.id">
        <span v-if="i" class="sep" aria-hidden="true">·</span>
        <a :href="l.href" target="_self" :data-k="l.id" :aria-current="l.current ? 'true' : undefined"><span class="dot" aria-hidden="true"></span>{{ l.short }}</a>
      </template>
    </nav>
    <a class="seg hide-sm" :href="twin" target="_self" title="This page as Markdown">md</a>
    <a class="seg hide-sm" :href="withBase('/llms.txt')" target="_self" title="This suite for LLMs">llms.txt</a>
    <a class="seg end" :href="theme.nw.app">open nostr.watch ↗</a>
    <a class="seg" :href="theme.nw.repo">github</a>
  </footer>
</template>
