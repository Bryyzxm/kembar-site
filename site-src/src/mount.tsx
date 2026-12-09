import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'

import {
  GlassAccordion,
  GlassAccordionContent,
  GlassAccordionItem,
  GlassAccordionTrigger,
} from './components/liquid-glass/glass-accordion'
import { GlassButton } from './components/liquid-glass/glass-button'
import { GlassInput } from './components/liquid-glass/glass-input'
import './styles.css'

const lang = () => document.documentElement.lang.toLowerCase().startsWith('id')

/** The FAQ: native <details> stay as the no-script fallback; the glass tiles replace them. */
function mountFaq() {
  const faq = document.querySelector<HTMLElement>('.faq')
  if (!faq) return

  const items = Array.from(faq.querySelectorAll('details')).flatMap((details, index) => {
    const question = details.querySelector('summary')?.textContent?.trim() ?? ''
    const answer = details.querySelector('p')
    if (!question || !answer) return []
    return [{ value: `faq-${index}`, question, answer }]
  })
  if (items.length === 0) return

  const host = document.createElement('div')
  host.className = 'glass-faq'
  faq.before(host)

  const root = createRoot(host)
  try {
    flushSync(() =>
      root.render(
        <GlassAccordion variant="tiles" keepMounted hiddenUntilFound>
          {items.map((item) => (
            <GlassAccordionItem key={item.value} value={item.value}>
              <GlassAccordionTrigger>{item.question}</GlassAccordionTrigger>
              <GlassAccordionContent>
                <p>{item.answer.textContent}</p>
              </GlassAccordionContent>
            </GlassAccordionItem>
          ))}
        </GlassAccordion>,
      ),
    )
    faq.hidden = true
  } catch (error) {
    host.remove()
    root.unmount()
    console.warn('Glass FAQ did not mount; keeping the plain one.', error)
  }
}

/** The early-access form: keep the real form and its submit handler, swap the field and button. */
function mountWaitlist() {
  document.querySelectorAll<HTMLFormElement>('form.waitlist').forEach((form) => {
    const input = form.querySelector<HTMLInputElement>('input[type="email"]')
    const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')
    if (!input || !button) return

    const tag = form.querySelector<HTMLInputElement>('input[name="tag"]')
    const props = {
      id: input.id,
      name: input.name,
      placeholder: input.placeholder,
      autoComplete: input.autocomplete,
      required: input.required,
      buttonLabel: button.textContent?.trim() || 'Request early access',
      tag: tag?.value ?? 'site',
    }

    const host = document.createElement('div')
    host.className = 'glass-form'
    form.append(host)
    const root = createRoot(host)

    const restore = () => {
      host.remove()
      try {
        root.unmount()
      } catch {}
    }

    try {
      // Render first, then take the native field and button out, so a failure
      // leaves the form exactly as it was.
      flushSync(() =>
        root.render(
          <>
            <div className="glass-field">
              <GlassInput
                id={props.id}
                name={props.name}
                type="email"
                size="lg"
                required={props.required}
                autoComplete={props.autoComplete}
                placeholder={props.placeholder}
                clearLabel={lang() ? 'Hapus email' : 'Clear email'}
                className="w-full"
              />
            </div>
            <input type="hidden" name="tag" defaultValue={props.tag} />
            {/* No w-full: in the row layout the button sizes to its label and the
                field takes the rest. Full width on a narrow screen comes from
                the page's own column layout (button[type="submit"] in styles.css). */}
            <GlassButton type="submit" size="lg">
              {props.buttonLabel}
            </GlassButton>
          </>,
        ),
      )
      input.remove()
      button.remove()
      tag?.remove()
      form.classList.add('is-glass')
    } catch (error) {
      restore()
      console.warn('Glass form did not mount; keeping the plain one.', error)
    }
  })
}

export function mountGlass() {
  mountFaq()
  mountWaitlist()
}

mountGlass()
