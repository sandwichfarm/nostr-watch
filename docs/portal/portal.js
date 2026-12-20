// The portal's header: theme toggle and a search over the page lists of all three suites (their llms.txt).
const root = document.documentElement
const KEY = 'vitepress-theme-appearance'
document.querySelector('[data-theme-toggle]')?.addEventListener('click', () => {
  const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
  root.dataset.theme = dark ? 'light' : 'dark'
  localStorage.setItem(KEY, root.dataset.theme)
})

const form = document.querySelector('[data-search]')
const input = form?.querySelector('input')
const list = document.getElementById('results')
const SUITES = { guide: 'guide', dev: '</>', protocol: 'protocol' }
let pages = null
async function load() {
  if (pages) return pages
  const all = await Promise.all(Object.keys(SUITES).map(async (suite) => {
    const text = await fetch(`/${suite}/llms.txt`).then((r) => (r.ok ? r.text() : ''), () => '')
    return [...text.matchAll(/^- \[([^\]]+)\]\(([^)]+)\): (.*)$/gm)].map(([, title, md, description]) => ({
      suite, title, description,
      href: new URL(md).pathname.replace(/\/index\.md$/, '/').replace(/\.md$/, '.html'),
    }))
  }))
  pages = all.flat()
  return pages
}
function render(found) {
  list.replaceChildren(...found.map((p) => {
    const li = document.createElement('li')
    const a = document.createElement('a')
    a.href = p.href
    a.dataset.k = p.suite
    const tag = document.createElement('small')
    tag.textContent = SUITES[p.suite]
    const strong = document.createElement('strong')
    strong.textContent = p.title
    const span = document.createElement('span')
    span.textContent = p.description
    a.append(tag, strong, span)
    li.append(a)
    return li
  }))
  list.hidden = found.length === 0
  input.setAttribute('aria-expanded', String(!list.hidden))
}
if (form && input && list) {
  input.addEventListener('input', async () => {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return render([])
    const all = await load()
    const score = (p) => words.reduce((n, w) => n + (p.title.toLowerCase().includes(w) ? 3 : 0) + (p.description.toLowerCase().includes(w) ? 1 : 0), 0)
    render(all.map((p) => [score(p), p]).filter(([s, p]) => s > 0 && words.every((w) => `${p.title} ${p.description}`.toLowerCase().includes(w))).sort((a, b) => b[0] - a[0]).slice(0, 8).map(([, p]) => p))
  })
  input.addEventListener('focus', load, { once: true })
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    const first = list.querySelector('a')
    if (first) location.href = first.href
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement !== input) { e.preventDefault(); input.focus() }
    if (e.key === 'Escape') render([])
  })
  document.addEventListener('click', (e) => { if (!form.contains(e.target)) render([]) })
}
