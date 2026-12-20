// The docs.nostr.watch theme, shared by the guide, the developer docs and the protocol reference.
// It extends the default VitePress theme; the look comes from the approved design (theme.css).
import type { Theme } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import { h } from 'vue'
import Crumbs from './Crumbs.vue'
import Lockup from './Lockup.vue'
import OutlineMd from './OutlineMd.vue'
import StatusBar from './StatusBar.vue'
import SuiteBadge from './SuiteBadge.vue'
import SuiteSwitch from './SuiteSwitch.vue'
import './fonts.css'
import './theme.css'

export default {
  extends: DefaultTheme,
  Layout: () =>
    h(DefaultTheme.Layout, null, {
      'nav-bar-title-before': () => h(Lockup),
      'nav-bar-title-after': () => h(SuiteBadge),
      'nav-bar-content-before': () => h(SuiteSwitch),
      'doc-before': () => h(Crumbs),
      'aside-outline-after': () => h(OutlineMd),
      'layout-bottom': () => h(StatusBar),
    }),
} satisfies Theme
