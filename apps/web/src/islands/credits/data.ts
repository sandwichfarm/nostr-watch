// What the credits modal says: who made nostr.watch, where it came from, and what else they build.
export type Credit = { id: string; name: string; pubkey: string; line: string }
export const PEOPLE: Credit[] = [
  {
    id: 'sandwich',
    name: 'sandwich',
    pubkey: 'e771af0b05c8e95fcdf6feb3500544d2fb1ccd384788e9f490bb3ee28e8ed66f',
    line: 'Follow the maintainer',
  },
  {
    id: 'nostr-watch',
    name: 'nostr.watch',
    pubkey: '9bbabc5e36297b6f7d15dd21b90ef85b2f1cb80e15c37fcc0c7f6c05acfd0019',
    line: 'Follow project updates',
  },
]

export const TIMELINE: [year: string, what: string][] = [
  ['2021', 'rsbondi first commits nostr-relay-registry'],
  ['2022', 'October: nostr.watch is born'],
  ['2023', 'Rebuilt from scratch as an open monitoring stack'],
  ['2024', 'NIP-66: monitors publish relay checks to nostr'],
  ['2025', 'rstate: relay history and state as a service'],
  ['2026', 'This site, rebuilt static and local-first'],
]

export type Project = { id: string; name: string; href: string; line: string }
export type ProjectTab = { id: string; projects: Project[] }
export const TABS: ProjectTab[] = [
  {
    id: 'nostr',
    projects: [
      {
        id: 'nsyte',
        name: 'nsyte',
        href: 'https://nsyte.run',
        line: 'Publish websites to nostr and Blossom',
      },
      {
        id: 'notemine',
        name: 'notemine',
        href: 'https://github.com/sandwichfarm/notemine',
        line: 'Proof-of-work note miner in Rust and WASM',
      },
      {
        id: 'kernl',
        name: 'kernl',
        href: 'https://kernl.run',
        line: 'A shell for applets you don’t have to trust',
      },
      {
        id: 'kehto',
        name: 'kehto',
        href: 'https://kehto.github.io/web/',
        line: 'Runtime for sandboxed nostr napplets',
      },
      { id: 'napplet', name: 'napplet', href: 'https://napplet.run', line: 'Apps that travel' },
      {
        id: 'myrelay',
        name: 'myrelay.page',
        href: 'https://myrelay.page',
        line: 'A home page for your relay',
      },
      { id: 'wubl', name: 'wubl', href: 'https://wubl.one', line: 'Malleable music workstation' },
    ],
  },
  {
    id: 'linux',
    projects: [
      {
        id: 'hyprexpo',
        name: 'hyprexpo',
        href: 'https://hyprexpo.lol',
        line: 'Exposé workspace overview for Hyprland',
      },
      { id: 'hyprlax', name: 'hyprlax', href: 'https://hyprlax.com', line: 'Parallax wallpaper for Wayland' },
      {
        id: 'hyprflow',
        name: 'hyprflow',
        href: 'https://hyprflow.fyi',
        line: 'Cover Flow for Hyprland workspaces',
      },
      { id: 'loopwire', name: 'loopwire', href: 'https://loopwire.app', line: 'A virtual audio patch bay' },
      {
        id: 'hyprfx',
        name: 'hyprfx',
        href: 'https://sandwichfarm.github.io/hyprfx/',
        line: 'GPU window effects for Hyprland',
      },
    ],
  },
  {
    id: 'other',
    projects: [
      {
        id: 'runfob',
        name: 'runfob',
        href: 'https://runfob.sandwich.farm/',
        line: 'GitHub Actions runners from a USB drive',
      },
      {
        id: 'wirepivot',
        name: 'wirepivot',
        href: 'https://wirepivot.sandwich.farm/',
        line: 'One proxy for many WireGuard exits',
      },
      {
        id: 'hedproxy',
        name: 'hedproxy',
        href: 'https://github.com/sandwichfarm/hedproxy',
        line: 'SOCKS router for clearnet, Tor, I2P and more',
      },
    ],
  },
]
