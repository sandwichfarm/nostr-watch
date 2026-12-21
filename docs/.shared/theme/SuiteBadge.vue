<script setup lang="ts">
import { useData } from 'vitepress'
const { theme } = useData()
</script>
<template><span class="nw-badge">{{ theme.nw.badge }}</span></template>
