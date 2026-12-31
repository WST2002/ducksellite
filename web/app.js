import * as THREE from './vendor/three.module.min.js'

// What a developer can check. The services behind each need are found through Produck when the ducks are sent.
const NEEDS = [
  { id: 'rate', label: 'Currency rate', sample: '1,000 INR in JPY' }, { id: 'stock', label: 'Stock quote', sample: 'AAPL' }, { id: 'crypto', label: 'Crypto price', sample: 'bitcoin in USD' },
  { id: 'search', label: 'Web search', sample: 'What is the population of Tokyo?' }, { id: 'companies', label: 'Company lookup', sample: 'Infosys' }, { id: 'weather', label: 'Weather forecast', sample: 'Tokyo' },
  { id: 'place', label: 'Find a place', sample: 'Tokyo' }, { id: 'about', label: 'Encyclopedia', sample: 'Tokyo' }, { id: 'research', label: 'Research papers', sample: 'Tokyo' },
  { id: 'code', label: 'Code repositories', sample: 'Tokyo' }, { id: 'packages', label: 'Package vulnerabilities', sample: 'lodash 4.17.20' }
]
// One duck per service Produck lists for the need, up to five.
const CREW = ['one', 'two', 'three', 'four', 'five']
const SHADES = { part: 0xb7e36a, care: 0xff9d2e, idle: 0xffd84a, found: 0xffe27a, try: 0xff7a1a, answer: 0x46e39a, fail: 0xff6b6b }
const $ = (id) => document.getElementById(id)
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches

// Without WebGL the page still answers: the cards and the flight log do not need the 3D view.
let renderer = null
try {
  renderer = new THREE.WebGLRenderer({ canvas: $('sky'), antialias: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
} catch {
  $('tags').hidden = true
}
const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100)
scene.add(new THREE.AmbientLight(0xffffff, 0.75))
const sun = new THREE.DirectionalLight(0xffffff, 1.6)
sun.position.set(4, 3, 5)
scene.add(sun)

const onGlobe = (lat, lon, radius = 1) => {
  const phi = ((90 - lat) * Math.PI) / 180
  const theta = ((lon + 180) * Math.PI) / 180
  return new THREE.Vector3(-radius * Math.sin(phi) * Math.cos(theta), radius * Math.cos(phi), radius * Math.sin(phi) * Math.sin(theta))
}

// Land is drawn as a grid of small marks on a dark sea.
function paintEarth(rings) {
  const [width, height, step] = [2048, 1024, 9]
  const mask = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true })
  mask.fillStyle = '#fff'
  for (const ring of rings) {
    mask.beginPath()
    ring.forEach(([lon, lat], index) => mask[index ? 'lineTo' : 'moveTo'](((lon + 180) / 360) * width, ((90 - lat) / 180) * height))
    mask.closePath()
    mask.fill()
  }
  const land = mask.getImageData(0, 0, width, height).data
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const pen = canvas.getContext('2d')
  pen.fillStyle = '#101216'
  pen.fillRect(0, 0, width, height)
  for (let y = step; y < height - step; y += step) {
    for (let x = 0; x < width; x += step) {
      const isLand = land[(y * width + x) * 4] > 128
      pen.fillStyle = isLand ? '#c9ccd3' : '#1b1e25'
      pen.fillRect(x, y, isLand ? 5 : 2, isLand ? 5 : 2)
    }
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

function duckSatellite() {
  const duck = new THREE.Group()
  const skin = new THREE.MeshStandardMaterial({ color: SHADES.idle, roughness: 0.45, emissive: SHADES.idle, emissiveIntensity: 0.3 })
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), skin)
  body.scale.set(1.25, 0.95, 1)
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.62, 16, 12), skin)
  head.position.set(0.85, 0.95, 0)
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.6, 10), new THREE.MeshStandardMaterial({ color: 0xff7a1a, emissive: 0xff7a1a, emissiveIntensity: 0.4 }))
  beak.rotation.z = -Math.PI / 2
  beak.position.set(1.6, 0.9, 0)
  const panel = new THREE.MeshStandardMaterial({ color: 0x3a3f4b, metalness: 0.5, roughness: 0.35 })
  const wings = [-1, 1].map((side) => {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.06, 1.5), panel)
    wing.position.set(-0.1, 0.1, side * 1.75)
    return wing
  })
  duck.add(body, head, beak, ...wings)
  duck.userData.skin = skin
  return duck
}

// The planet is a duck: the world map is its body, so every place keeps its true spot, and its head turns to watch you.
const face = new THREE.Group()
function planetDuck() {
  const yellow = new THREE.MeshStandardMaterial({ color: 0xffd84a, roughness: 0.5, emissive: 0xffd84a, emissiveIntensity: 0.28 })
  const orange = new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.5, emissive: 0xff7a1a, emissiveIntensity: 0.3 })
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.46, 40, 28), yellow)
  const beak = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 16), orange)
  beak.scale.set(1.1, 0.4, 1.5)
  beak.position.set(0, -0.06, 0.46)
  const eyes = [-1, 1].map((side) => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.05, 14, 10), new THREE.MeshBasicMaterial({ color: 0x101216 }))
    eye.position.set(side * 0.19, 0.14, 0.4)
    return eye
  })
  face.add(head, beak, ...eyes)
  face.position.set(0, 1.2, 0)
  return face
}

const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48), new THREE.MeshStandardMaterial({ color: 0x1b4f9c, roughness: 0.85 }))
const glow = new THREE.Mesh(new THREE.SphereGeometry(1.07, 48, 32), new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.07, side: THREE.BackSide }))
scene.add(earth, glow, planetDuck())

const starSpots = Float32Array.from({ length: 2400 }, () => (Math.random() - 0.5) * 60)
const stars = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(starSpots, 3)), new THREE.PointsMaterial({ color: 0xffffff, size: 0.05 }))
scene.add(stars)

const ducks = new Map()
let view = { lon: 100, lat: 14, distance: 6.6 }
let held = null

function launch() {
  CREW.forEach((id, index) => {
    const label = ''
    const duck = duckSatellite()
    const ring = new THREE.Group()
    ring.rotation.set(0.42, 0, 0.16)
    ring.add(duck)
    scene.add(ring)
    const tag = make('div', label, 'tag')
    $('tags').append(tag)
    ducks.set(id, { id, label, duck, tag, radius: 2.05, orbit: 2.05, size: 0.085, grow: 0.085, away: false, speed: 0.12, angle: (index / CREW.length) * Math.PI * 2, state: 'idle' })
    mark(id, 'idle')
  })
  $('count').textContent = 'A preflight check for the APIs your agent depends on'
  $('count').title = `Produck is a router that lets an agent find and call many services with one key`
}

function mark(id, state) {
  const sat = ducks.get(id)
  if (!sat) return
  sat.state = state
  sat.duck.userData.skin.color.setHex(SHADES[state])
  sat.duck.userData.skin.emissive.setHex(SHADES[state])
  sat.duck.userData.skin.emissiveIntensity = state === 'idle' ? 0.3 : 0.7
  sat.grow = sat.away ? 0 : state === 'idle' ? 0.085 : 0.11
  sat.tag.textContent = sat.label
  sat.tag.className = `tag ${state}`
  sat.tag.hidden = !sat.label || sat.away
}

function reset() {
  for (const sat of ducks.values()) { sat.label = ''; mark(sat.id, 'idle') }
}

const here = new THREE.Vector3()
const centre = new THREE.Vector3()
const side = new THREE.Vector3()
const sight = new THREE.Vector3()
function frame(time) {
  const [width, height] = [innerWidth, innerHeight]
  if (renderer.domElement.width !== Math.floor(width * renderer.getPixelRatio()) || renderer.domElement.height !== Math.floor(height * renderer.getPixelRatio())) {
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
  }
  if (!held && !calm) view.lon += 0.03
  const small = width <= 900
  camera.position.copy(onGlobe(view.lat, view.lon, view.distance * (small ? 1.75 : 1)))
  face.rotation.y = Math.atan2(camera.position.x, camera.position.z)
  camera.lookAt(0, small ? -1.7 : 0.3, 0)
  if (width > 900) camera.setViewOffset(width, height, width * 0.14, 0, width, height)
  else camera.clearViewOffset()
  // Ducks stay where they can be seen: the orbit is kept inside the free part of the screen, beside the panel.
  camera.updateMatrixWorld()
  const middle = centre.set(0, 0, 0).project(camera)
  const edge = side.setFromMatrixColumn(camera.matrixWorld, 0).project(camera)
  const perUnit = Math.max(1, (Math.abs(edge.x - middle.x) / 2) * width)
  const midX = ((middle.x + 1) / 2) * width
  const free = Math.min(midX, (width > 900 ? document.querySelector('main').offsetLeft : width) - midX) - 46
  const reach = Math.max(1.22, free / perUnit)
  for (const sat of ducks.values()) {
    // A duck is born at the planet and grows into its orbit; one that is sent away shrinks as it leaves.
    sat.radius += (sat.orbit - sat.radius) * (calm ? 1 : sat.away ? 0.02 : 0.06)
    sat.size += (sat.grow - sat.size) * (calm ? 1 : sat.away ? 0.03 : 0.08)
    sat.duck.scale.setScalar(Math.max(sat.size, 0.0001))
    sat.duck.visible = sat.size > 0.004
    const angle = sat.angle + (calm ? 0 : time * 0.0002 * sat.speed * 10)
    const far = sat.away ? sat.radius : Math.min(sat.radius, reach)
    sat.duck.position.set(Math.cos(angle) * far, 0, Math.sin(angle) * far)
    sat.duck.rotation.y = -angle - Math.PI / 2
    // A duck behind the planet has no label: the line of sight to it passes through the planet.
    sat.duck.getWorldPosition(here)
    const toDuck = sight.copy(here).sub(camera.position)
    const along = -camera.position.dot(toDuck) / toDuck.lengthSq()
    const hiddenByPlanet = along > 0 && along < 1 && sight.copy(camera.position).addScaledVector(toDuck, along).length() < 1
    here.project(camera)
    const half = sat.tag.offsetWidth / 2 + 6
    sat.tag.style.left = `${Math.max(half, Math.min((innerWidth > 900 ? document.querySelector('main').offsetLeft : width) - half, ((here.x + 1) / 2) * width))}px`
    sat.at = { x: parseFloat(sat.tag.style.left), y: ((1 - here.y) / 2) * height, half }
    sat.tag.style.opacity = here.z < 1 && sat.duck.visible && !hiddenByPlanet ? 1 : 0
  }
  // Two labels never sit on top of each other: the lower one is moved down a line.
  const placed = []
  for (const sat of [...ducks.values()].filter((each) => !each.tag.hidden && each.at).sort((a, b) => a.at.y - b.at.y)) {
    let y = sat.at.y
    while (placed.some((other) => Math.abs(other.x - sat.at.x) < other.half + sat.at.half && Math.abs(other.y - y) < 24)) y += 24
    placed.push({ x: sat.at.x, y, half: sat.at.half })
    sat.tag.style.top = `${y}px`
  }
  renderer.render(scene, camera)
  requestAnimationFrame(frame)
}

const sky = $('sky')
sky.addEventListener('pointerdown', (event) => { held = { x: event.clientX, y: event.clientY }; sky.setPointerCapture(event.pointerId) })
sky.addEventListener('pointermove', (event) => {
  if (!held) return
  view.lon -= (event.clientX - held.x) * 0.3
  view.lat = Math.max(-60, Math.min(60, view.lat + (event.clientY - held.y) * 0.3))
  held = { x: event.clientX, y: event.clientY }
})
sky.addEventListener('pointerup', () => { held = null })
sky.addEventListener('wheel', (event) => { view.distance = Math.max(4.2, Math.min(9, view.distance + event.deltaY * 0.003)) }, { passive: true })

const make = (tag, text, className) => Object.assign(document.createElement(tag), { textContent: text, className: className ?? '' })
const names = new Map()
const nameOf = (id) => names.get(id) ?? id
const seats = new Map()
let busy = false
let finished = false
let need = NEEDS[0]
let shown = null
let replayed = false

const say = (text, kind) => { $('log').append(make('li', text, kind)); $('log').scrollTop = 1e6 }
const ACCESS = { public: ['Free', 'free'], instant: ['Costs credits', 'credits'], locked: ['Needs your own key', 'locked'], none: ['No sample yet', 'locked'], unlisted: ['Not listed', 'locked'] }
const seconds = (ms) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`)
const few = (list) => list.slice(0, 4).map((name) => name.replace(/^\[\]\./, '')).join(', ') + (list.length > 4 ? '…' : '')

// What the live reply looked like next to what the catalog declares for the route.
function shapeLine(shape) {
  if (shape.verdict === 'undeclared') return ['The catalog declares no reply shape for this route, so there is nothing to hold the reply against.', 'plain']
  const counted = `${shape.present} of ${shape.declared} declared fields`
  if (shape.verdict === 'match') return [`Reply matches the catalog: ${shape.declared === 1 ? 'the 1 declared field is' : `all ${shape.declared} declared fields are`} there.`, 'good']
  if (shape.verdict === 'partly') return [`Reply mostly matches the catalog: ${counted}. Not in this reply: ${few(shape.missing)}.${shape.extra.length ? ` Not declared: ${few(shape.extra)}.` : ''}`, 'plain']
  return [`Reply does not match the catalog: ${shape.wrong[0] ?? counted}.${shape.missing.length ? ` Declared but absent: ${few(shape.missing)}.` : ''}${shape.extra.length ? ` Sent instead: ${few(shape.extra)}.` : ''}`, 'bad']
}

const STATUS = { verified: ['Verified', 'good', ''], 'partial match': ['Partial match', 'part', ''], unverified: ['Unverified', 'warn', 'care'], 'schema mismatch': ['Schema mismatch', 'warn', 'care'], failed: ['Failed', 'bad', 'none'], 'not flown': ['Not flown', 'locked', 'calm'] }
function serviceCard(e) {
  const [word, tone, kind] = STATUS[e.status]
  const article = make('article', '', kind)
  const head = make('h2', e.name)
  head.append(make('span', ACCESS[e.access][0], `badge ${ACCESS[e.access][1]}`), make('span', word, `badge state ${tone}`))
  article.append(head)
  if (!e.flown) article.append(make('p', `Not flown: ${e.why.replace(/^it /, "")}.`))
  else if (!e.ok) article.append(make('p', `Flown, and it failed: ${e.why}.`))
  else {
    article.append(make('p', `Answered in ${seconds(e.ms)}${e.agoMs === undefined ? '' : ` · flown ${Math.max(1, Math.round(e.agoMs / 60000))} min ago and kept, so credits are not spent twice`}.`))
    const [line, tone] = shapeLine(e.shape)
    article.append(make('p', line, `shape ${tone}`))
    if (e.answer) article.append(make('p', `Its answer: ${e.answer}`, 'note'))
    if (e.answer === false) article.append(make('p', 'The reply arrived, but it held no usable answer to the sample question.', 'shape bad'))
  }
  if (e.route) article.append(make('small', `${e.route}${e.proven ? ` · the catalog counts ${e.proven.toLocaleString('en-US')} good calls` : ''}`))
  article.dataset.order = String(e.access === 'none' ? 5 : { verified: 1, 'partial match': 1, unverified: 2, 'schema mismatch': 2, failed: 3, 'not flown': 4 }[e.status])
  const later = [...$('answers').querySelectorAll('article')].find((other) => Number(other.dataset.order) > Number(article.dataset.order))
  if (later) later.before(article)
  else $('answers').append(article)
}

function verdictCard(e) {
  const article = make('article', '', 'verdict')
  article.dataset.order = '0'
  article.append(make('h2', `Decision · ${e.label}`))
  if (e.recorded) replayed = true
  if (e.recorded) article.append(make('p', `Recorded run of ${e.recorded.slice(0, 10)}, ${e.recorded.slice(11, 16)} UTC: real replies from Produck, saved and judged again now. Nothing was sent.`, 'recorded'))
  article.append(make('p', e.line, 'line'))
  if (e.why.length) { const list = make('ul', '', 'why'); for (const each of e.why) list.append(make('li', each)); article.append(list) }
  if (e.pick) article.append(make('p', !e.plan.length ? 'Look at both answers yourself before you choose one.' : e.backup ? 'Use them in this order. If the first one fails, your agent moves to the next.' : 'Only one service passed, so your agent has nothing to move to if it fails.', 'hint'))
  for (const each of e.care) article.append(make('p', `${each.kind === 'partial' ? `${each.name}: the catalog declares ${few(each.declared)}, which ${each.declared.length === 1 ? 'is' : 'are'} not in the live reply; the reply has ${few(each.sent)}, which the catalog does not declare. Check the field your code reads.` : `${each.name}: the catalog declares ${few(each.declared)}, the live reply sends ${few(each.sent)}. Read it by the names it sends.`}`, 'shape warn'))
  for (const each of e.avoid) article.append(make('p', `Avoid ${each.name} for now: ${each.why}.`, 'shape bad'))
  if (e.plan.length) {
    const plan = JSON.stringify({ [e.job === 'route' ? 'checked' : 'need']: e.job === 'route' ? 'your route' : e.job, order: e.plan.map((step) => (step.readLive ? { route: step.route, read: 'live field names' } : step.route)) }, null, 2)
    article.append(make('pre', plan))
    const copy = make('button', 'Copy this order', 'ground')
    copy.type = 'button'
    // Without clipboard access the order is selected instead, so the button never claims a copy that did not happen.
    copy.addEventListener('click', async () => {
      const done = navigator.clipboard ? await navigator.clipboard.writeText(plan).then(() => true, () => false) : false
      if (!done) getSelection().selectAllChildren(article.querySelector('pre'))
      copy.textContent = done ? 'Copied' : 'Selected: press Ctrl+C'
    })
    article.append(copy)
  }
  if (e.caveat) article.append(make('p', e.caveat, 'hint'))
  const down = e.unflown.filter((each) => /credits/.test(each.why)).map((each) => each.name)
  if (down.length) article.append(make('p', `${down.join(' and ')} ${down.length === 1 ? 'was' : 'were'} not flown because ${down.length === 1 ? 'it costs' : 'they cost'} credits. ${e.unflown.some((each) => /switched off/.test(each.why)) ? 'Paid checks are switched off on this server.' : `Tick "Also fly services that cost credits" to include ${down.length === 1 ? 'it' : 'them'}.`}`, 'note'))
  $('answers').prepend(article)
}

const ACCESS_WORD = { public: 'free', instant: 'costs credits', locked: 'needs own key' }
const PACE = { look: 450, found: 1100, checked: 350, landed: 120 }
const seatOf = (service) => seats.get(service)
const fly = (seat) => { const sat = ducks.get(seat); if (!sat) return; Object.assign(sat, { away: true, orbit: 9, grow: 0 }); sat.tag.hidden = true }
const SHOW = {
  look: (e) => { for (const sat of ducks.values()) { Object.assign(sat, { away: false, orbit: 1.02, grow: 0 }); sat.tag.hidden = true } replayed = false; say(e.job === 'route' ? 'Produck search · looking up your route in the catalog' : `Produck search · who can do "${e.label}"? · sample: ${e.sample}`) },
  found: (e) => {
    seats.clear()
    const free = [...ducks.keys()]
    for (const service of e.services) { names.set(service.id, service.name); const seat = free.shift(); if (seat) { seats.set(service.id, seat); const sat = ducks.get(seat); Object.assign(sat, { label: service.name, away: false, orbit: 2.05, radius: 1.02, size: 0 }); mark(seat, 'found') } }
    for (const seat of free) fly(seat)
    if (e.job !== 'route') say(e.services.length ? `Produck search lists ${e.services.map((service) => `${service.name}${ACCESS_WORD[service.access] ? ` (${ACCESS_WORD[service.access]})` : ''}`).join(', ')}` : 'Produck search lists no service')
  },
  try: (e) => { mark(seatOf(e.service), 'try'); say(`Produck execute · ${e.route}`) },
  landed: (e) => { if (e.flown) mark(seatOf(e.service), 'found'); say(e.flown ? `${nameOf(e.service)} replied` : `${nameOf(e.service)} was not tested`) },
  checked: (e) => {
    const sound = ['verified', 'partial match', 'unverified', 'schema mismatch'].includes(e.status)
    mark(seatOf(e.service), !e.flown ? 'idle' : e.status === 'verified' ? 'answer' : e.status === 'partial match' ? 'part' : sound ? 'care' : 'fail')
    // A duck whose service cannot do this job, or failed it, leaves the orbit. One that only waits for credits stays.
    if (e.access === 'none' || e.access === 'unlisted' || e.access === 'locked' || (e.flown && !sound)) setTimeout(() => fly(seatOf(e.service)), e.flown ? 2200 : 1200)
    serviceCard(e)
    say(!e.flown ? `${e.name} not flown: ${e.why}` : !e.ok ? `${e.name} failed: ${e.why}` : `${e.name} answered in ${seconds(e.ms)} · ${STATUS[e.status][0].toLowerCase()}`, !e.flown ? '' : sound ? 'answer' : 'fail')
  },
  verdict: (e) => { verdictCard(e); say(e.line, e.pick ? 'answer' : 'nobody'); if (matchMedia('(max-width: 900px)').matches) $('answers').scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' }) },
  nobody: (e) => { notice('No check', e.why); say(e.why, 'nobody') },
  stopped: (e) => notice('Not sent', e.why),
  done: (e) => { finished = true; $('tally').textContent = replayed ? 'recorded run · nothing sent' : e.requests ? `${e.requests} new ${e.requests === 1 ? 'call' : 'calls'} to Produck` : 'no new call: list and replies kept from a moment ago' }
}
function notice(label, text) {
  const article = make('article', '', 'none')
  article.append(make('h2', label), make('p', text))
  $('answers').prepend(article)
}

const lock = (on) => {
  busy = on
  document.body.classList.toggle('busy', on)
  for (const control of document.querySelectorAll('main button, main input, main select, main textarea')) control.disabled = on
}

async function check(own = null) {
  replayed = false
  if (busy) return
  lock(true)
  $('what').open = false
  shown = own ? null : need.id
  finished = false
  reset()
  $('answers').replaceChildren()
  $('log').replaceChildren()
  $('tally').textContent = 'working…'
  let reached = false
  try {
    const response = await fetch('/api/ask', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(own ? { ...own, paid: $('paid').checked } : { need: need.id, paid: $('paid').checked }), signal: AbortSignal.timeout(60000) })
    reached = true
    if (!response.ok) {
      finished = true
      notice('Not sent', (await response.json().catch(() => ({}))).error ?? 'The server did not answer. Try again.')
      return
    }
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    let rest = ''
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      const lines = (rest + value).split('\n')
      rest = lines.pop()
      // Replies can land within one frame of each other; each step is given a moment on screen so the orbit reads as a story.
      for (const line of lines.filter(Boolean)) { const event = JSON.parse(line); SHOW[event.type]?.(event); if (!calm && PACE[event.type]) await new Promise((next) => setTimeout(next, PACE[event.type])) }
    }
    if (!finished) throw new Error('ended early')
  } catch (error) {
    const waited = error?.name === 'TimeoutError'
    notice(reached ? 'Stopped early' : 'Not sent', reached ? 'The connection dropped before every duck was back. Send them again.' : waited ? 'No answer after a minute. Wait a little and send the ducks again.' : 'The server could not be reached. Check the connection and send the ducks again.')
  } finally {
    for (const sat of ducks.values()) if (sat.state === 'try' || sat.state === 'found') mark(sat.id, 'idle')
    lock(false)
    if ($('tally').textContent === 'working…') $('tally').textContent = ''
    $('answers').focus({ preventScroll: true })
  }
}

for (const each of NEEDS) {
  const button = make('button', each.label)
  Object.assign(button, { type: 'button', value: each.id })
  button.setAttribute('aria-pressed', String(each === need))
  button.addEventListener('click', () => {
    need = each
    for (const other of $('needs').querySelectorAll('button')) other.setAttribute('aria-pressed', String(other === button))
    $('sample').textContent = each.sample
    // Once a result is on screen, choosing another need checks it at once, so the cards never show a need that is not the chosen one.
    if (shown && shown !== each.id && !$('paid').checked) check()
    // With the paid box ticked nothing is sent without the button: the old result is cleared instead.
    else if (shown && shown !== each.id) { shown = null; $('answers').replaceChildren(); $('log').replaceChildren(); $('tally').textContent = ''; reset() }
    // A result of another kind (a recorded run, a route of your own) does not belong to the need picked now.
    else if (!shown && !busy && $('answers').children.length) { $('answers').replaceChildren(); $('log').replaceChildren(); $('tally').textContent = ''; reset() }
  })
  $('needs').append(button)
}
$('sample').textContent = need.sample
$('ask').addEventListener('submit', (event) => { event.preventDefault(); check() })

try {
  const rings = await fetch('data/land.json').then((reply) => reply.json())
  earth.material = new THREE.MeshStandardMaterial({ map: paintEarth(rings), roughness: 0.85 })
  launch()
  if (!renderer) $('count').textContent = 'The 3D view needs WebGL. Checks still work.'
  else requestAnimationFrame(frame)
} catch {
  $('count').textContent = 'The orbit could not load. Checks still work.'
}

// A route of the developer's own, with their own request.
// Enter in the route box tests that route. It never starts the check of the chosen need, which could cost credits.
$('route').addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); $('probe').click() } })
$('probe').addEventListener('click', () => {
  if (busy) return
  const route = $('route').value.trim()
  const raw = $('request').value.trim()
  let request = {}
  $('answers').replaceChildren()
  $('log').replaceChildren()
  $('tally').textContent = ''
  reset()
  if (!route) return notice('Not sent', 'Write the route first, the way Produck names it, for example frankfurter:get:/rates')
  try {
    if (raw) request = JSON.parse(raw)
  } catch {
    return notice('Not sent', 'The request is not valid JSON. Example: {"query":{"base":"INR","quotes":"JPY"}}')
  }
  check({ route, request })
})

// The recorded real run exists for the needs that have a second, paid service.
const RECORDED = ['rate', 'stock', 'crypto', 'search', 'companies']
const offer = () => ($('seen').hidden = !RECORDED.includes(need.id))
$('needs').addEventListener('change', offer)
$('needs').addEventListener('click', offer)
offer()
$('recorded').addEventListener('click', () => check({ need: need.id, recorded: true }))
