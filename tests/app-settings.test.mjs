import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { formatRegistry } from '../formats/index.js'
import { QrCore } from '../libs/QRcore.js'
import { QrSvgRenderer } from '../libs/QRsvg.js'

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const source = readFileSync(new URL('../app.js', import.meta.url), 'utf8')
  .replace(/^import .*\r?\n/gm, '')

function element(tagName) {
  const classes = new Set()
  const listeners = new Map()
  return {
    tagName,
    value: '',
    textContent: '',
    innerHTML: '',
    dataset: {},
    style: {},
    children: [],
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      contains: (name) => classes.has(name),
      toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name),
    },
    addEventListener(name, callback) { listeners.set(name, callback) },
    dispatchEvent(event) { listeners.get(event.type)?.({ target: this }) },
    setAttribute(name, value) { this[name] = value },
    appendChild(child) { this.children.push(child) },
    replaceChildren(...children) { this.children = children },
    querySelector(selector) {
      const field = /^\[data-format-(field|option)="([^"]+)"\]$/.exec(selector)
      return this.children.find((child) => field
        ? child.dataset[field[1] === 'field' ? 'formatField' : 'formatOption'] === field[2]
        : child.tagName === selector)
    },
  }
}

function setup(search = '') {
  // Read IDs from the shipped HTML and use the actual format adapters and renderers.
  const elements = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => [id, element()]))
  let pendingRender
  const context = vm.createContext({
    formatRegistry, URLSearchParams, Event, console,
    window: { location: { search } },
    document: {
      getElementById: (id) => elements.get(id) ?? null,
      createElement: element,
      addEventListener() {},
      activeElement: null,
    },
    setTimeout(callback) { pendingRender = callback; return 1 },
    clearTimeout() { pendingRender = null },
  })
  vm.runInContext(`${source}\nthis.app = new QRPlaygroundApp()`, context)
  return { app: context.app, get: (id) => elements.get(id), flush: () => pendingRender?.() }
}

function assertRenderedQr(app, content, level) {
  const qr = new QrCore(content, { errorCorrectionLevel: level }).generate()
  const expected = new QrSvgRenderer(qr, { size: 300, ...app.state.options }).render()
  const normalize = (svg) => svg.replace(/qr-gradient-[a-z0-9]+/g, 'gradient')
  assert.equal(normalize(app.state.currentSvg), normalize(expected))
}

test('opening an encoded URL renders the complete target immediately', () => {
  const target = 'https://example.test/a?x=a+b&y=2#top'
  const { app, get, flush } = setup(`?url=${encodeURIComponent(target)}`)

  assert.equal(get('primary-input').value, target)
  assert.equal(app.hasCode(), true)
  assert.equal(get('download-buttons').classList.contains('hidden'), false)
  assertRenderedQr(app, target, 'Q')
  flush()
  assert.equal(get('primary-input').value, target)
  assertRenderedQr(app, target, 'Q')
})
