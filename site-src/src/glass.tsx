// Entry for the glass islands. It stays tiny: the React island is a separate
// chunk, loaded only when the FAQ or the early-access band comes near the
// viewport. If anything here fails, the page keeps its native controls.
const start = () => {
  import('./mount').catch((error) => {
    console.warn('Glass islands did not load; the page keeps its plain controls.', error)
  })
}

let started = false
const once = () => {
  if (started) return
  started = true
  start()
}

const targets = [document.querySelector('.faq'), document.querySelector('.band')].filter(
  (target): target is Element => target !== null,
)

if (!('IntersectionObserver' in window) || targets.length === 0) {
  once()
} else {
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      observer.disconnect()
      once()
    },
    { rootMargin: '600px 0px' },
  )
  targets.forEach((target) => observer.observe(target))
}
