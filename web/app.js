import * as THREE from './vendor/three.module.min.js'

const IDEAS = ['Tokyo', 'Reykjavik', 'Nairobi', 'Zurich']
const HOMES = ['INR', 'USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'SGD']
const FIRST = ['weather', 'money', 'about']
// One duck per job. The services behind each job are found through Produck when a question comes in.
const CREW = [['place', 'Location'], ['weather', 'Weather'], ['money', 'Money'], ['about', 'About'], ['companies', 'Companies'], ['research', 'Research'], ['code', 'Open source']]
const SHADES = { idle: 0xffd84a, found: 0xffffff, try: 0xff7a1a, answer: 0x46e39a, fail: 0xff6b6b }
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
const pin = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 12), new THREE.MeshBasicMaterial({ color: 0xff7a1a }))
pin.visible = false
scene.add(earth, glow, pin, planetDuck())

const starSpots = Float32Array.from({ length: 2400 }, () => (Math.random() - 0.5) * 60)
const stars = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(starSpots, 3)), new THREE.PointsMaterial({ color: 0xffffff, size: 0.05 }))
scene.add(stars)

const ducks = new Map()
const beams = []
let spot = null
let view = { lon: 100, lat: 14, distance: 6.6 }
let aim = null
let held = null

function launch() {
  CREW.forEach(([id, label], index) => {
    const duck = duckSatellite()
    const ring = new THREE.Group()
    ring.rotation.set(0.42, 0, 0.16)
    ring.add(duck)
    scene.add(ring)
    const tag = make('div', label, 'tag')
    $('tags').append(tag)
    ducks.set(id, { id, label, duck, tag, radius: 2.05, speed: 0.12, angle: (index / CREW.length) * Math.PI * 2, state: 'idle' })
    mark(id, 'idle')
  })
  $('count').textContent = `${CREW.length} ducks, one per job · each service found through Produck`
  $('count').title = `Produck is a router that lets an agent find and call many services with one key`
}

function mark(id, state, doing) {
  const sat = ducks.get(id)
  if (!sat) return
  sat.state = state
  sat.duck.userData.skin.color.setHex(SHADES[state])
  sat.duck.userData.skin.emissive.setHex(SHADES[state])
  sat.duck.userData.skin.emissiveIntensity = state === 'idle' ? 0.3 : 0.7
  sat.duck.scale.setScalar(state === 'idle' ? 0.085 : 0.11)
  // On a narrow screen the colour of the tag tells the state; the service name is on the card below.
  sat.tag.textContent = doing && innerWidth >= 600 ? `${sat.label}: ${doing}` : sat.label
  sat.tag.className = `tag ${state}`
}

function beam(id) {
  const sat = ducks.get(id)
  if (!sat || !spot) return
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0xb8ffd9, transparent: true, opacity: 0.9 }))
  scene.add(line)
  beams.push({ line, sat })
}

function reset() {
  for (const id of ducks.keys()) mark(id, 'idle')
  for (const { line } of beams.splice(0)) { scene.remove(line); line.geometry.dispose() }
  pin.visible = false
  spot = null
}

const here = new THREE.Vector3()
function frame(time) {
  const [width, height] = [innerWidth, innerHeight]
  if (renderer.domElement.width !== Math.floor(width * renderer.getPixelRatio()) || renderer.domElement.height !== Math.floor(height * renderer.getPixelRatio())) {
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
  }
  const ease = calm ? 1 : 0.05
  if (aim) { view.lon += (((aim.lon - view.lon + 540) % 360) - 180) * ease; view.lat += (aim.lat - view.lat) * ease }
  else if (!held && !calm) view.lon += 0.03
  const small = width <= 900
  camera.position.copy(onGlobe(view.lat, view.lon, view.distance * (small ? 1.75 : 1)))
  face.rotation.y = Math.atan2(camera.position.x, camera.position.z)
  camera.lookAt(0, small ? -1.7 : 0.3, 0)
  if (width > 900) camera.setViewOffset(width, height, width * 0.14, 0, width, height)
  else camera.clearViewOffset()
  for (const sat of ducks.values()) {
    const angle = sat.angle + (calm ? 0 : time * 0.0002 * sat.speed * 10)
    sat.duck.position.set(Math.cos(angle) * sat.radius, 0, Math.sin(angle) * sat.radius)
    sat.duck.rotation.y = -angle - Math.PI / 2
    sat.duck.getWorldPosition(here).project(camera)
    const half = sat.tag.offsetWidth / 2 + 6
    sat.tag.style.left = `${Math.max(half, Math.min((innerWidth > 900 ? document.querySelector('main').offsetLeft : width) - half, ((here.x + 1) / 2) * width))}px`
    sat.tag.style.top = `${((1 - here.y) / 2) * height}px`
    sat.tag.style.opacity = here.z < 1 ? 1 : 0
  }
  for (const { line, sat } of beams) {
    sat.duck.getWorldPosition(here)
    line.geometry.setFromPoints([here.clone(), spot])
    line.material.opacity = calm ? 0.9 : 0.55 + 0.35 * Math.sin(time * 0.006)
  }
  if (pin.visible && !calm) pin.scale.setScalar(1 + 0.5 * Math.sin(time * 0.006))
  renderer.render(scene, camera)
  requestAnimationFrame(frame)
}

const sky = $('sky')
sky.addEventListener('pointerdown', (event) => { held = { x: event.clientX, y: event.clientY }; aim = null; sky.setPointerCapture(event.pointerId) })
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
const labels = {}
const grounded = new Map()
let asked = null
let busy = false

function card(label, text, via, none, fixed, tried = [], left = []) {
  const article = make('article', '', none ? 'none' : via ? '' : 'calm')
  article.append(make('h2', label), make('p', text))
  if (tried.length) article.append(make('p', `${via ? 'Tried first:' : 'Tried:'} ${tried.map((line) => (line.includes(': ') ? `${line.replace(': ', ' (')})` : line)).join(' · ')}`, 'note'))
  if (left.length) article.append(make('p', `Left out by you: ${left.join(', ')}`, 'note'))
  article.dataset.order = String(ORDER.indexOf(label))
  if (via) {
    const small = make('small', 'Answered by ')
    small.append(make('b', via.name), make('span', ` · ${(via.ms / 1000).toFixed(1)} s`, 'took'))
    if (via.note) article.append(make('p', via.note, 'note'))
    article.append(small)
    if (!fixed) {
      const ground = make('button', `Try without ${via.name}`, 'ground')
      ground.type = 'button'
      ground.title = 'Ask again with this service left out, to see who answers instead'
      ground.addEventListener('click', () => { grounded.set(via.service, via.name); ask(asked, true) })
      ground.disabled = busy
      article.append(ground)
      if (via.value) {
        const second = make('button', 'Get a second opinion', 'second')
        second.type = 'button'
        second.title = 'Ask another service the same question and compare the two answers'
        second.addEventListener('click', () => opinion(article, via, second))
        second.disabled = busy
        article.append(second)
      }
    }
  }
  // Cards keep the order of the ducks, whichever answer lands first.
  const later = [...$('answers').querySelectorAll('article')].find((other) => Number(other.dataset.order) > Number(article.dataset.order))
  $('answers').insertBefore(article, later ?? null)
  // On a small screen the first answer is brought into view as it lands, not when everything is finished.
  if (busy && !shown && matchMedia('(max-width: 900px)').matches) { shown = true; $('answers').scrollIntoView({ block: 'start', behavior: 'auto' }) }
}

const ORDER = ['Not sent', 'Stopped early', ...CREW.map(([, label]) => label)]
const say = (text, kind) => { $('log').append(make('li', text, kind)); $('log').scrollTop = 1e6 }

const SHOW = {
  look: (e) => mark(e.job, 'found', 'asking Produck'),
  found: (e) => { labels[e.job] = e.label; for (const service of e.services) names.set(service.id, service.name); mark(e.job, 'found', 'choosing a service'); say(`${e.label}: ${e.remembered ? 'Produck listed earlier' : 'Produck lists'} ${e.services.map((s) => s.name).join(', ') || 'no service'}`) },
  skip: (e) => say(`${nameOf(e.service)} skipped: ${e.why}`),
  try: (e) => { mark(e.job, 'try', `flying ${nameOf(e.service)}`); say(`Flying ${nameOf(e.service)} · ${e.route}`) },
  fail: (e) => { mark(e.job, 'fail', `${nameOf(e.service)} failed`); say(`${nameOf(e.service)} failed: ${e.why}`, 'fail') },
  spot: (e) => { spot = onGlobe(e.lat, e.lon, 1.01); pin.position.copy(spot); pin.visible = true; aim = { lat: Math.max(-35, Math.min(30, e.lat)), lon: e.lon }; for (const { id } of ducks.values()) if (ducks.get(id).state === 'answer') beam(id) },
  answer: (e) => { mark(e.job, 'answer', e.name); if (spot) beam(e.job); card(e.label, e.text, e, false, e.job === 'place' || !e.spare, e.tried ?? []); say(`${e.label} answered by ${e.name}`, 'answer') },
  nobody: (e) => { mark(e.job, e.calm ? 'idle' : 'fail', e.calm ? '' : 'no answer'); card(e.label ?? labels[e.job] ?? e.job, e.why, null, !e.calm, false, e.tried ?? [], e.left ?? []); say(`${e.label ?? e.job}: ${e.why}`, e.calm ? '' : 'nobody') },
  stopped: (e) => card('Not sent', e.why, null, true),
  done: (e) => { finished = true; $('tally').textContent = `${e.requests} ${e.requests === 1 ? 'call' : 'calls'} to Produck` }
}

const settle = () => { for (const sat of ducks.values()) if (sat.state === 'try' || sat.state === 'found') mark(sat.id, 'idle') }
// The same question to the next service Produck lists, and how far the two answers are apart.
async function opinion(article, first, button) {
  if (busy) return
  lock(true)
  button.remove()
  const line = make('p', `Asking another service than ${first.name}…`, 'opinion')
  article.append(line)
  let other = null
  let why = 'No other service could answer this right now'
  try {
    const response = await fetch('/api/ask', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...asked, jobs: [first.job], grounded: [...new Set([...grounded.keys(), first.service])] }) })
    if (!response.ok) why = (await response.json().catch(() => ({}))).error ?? why
    else {
      for (const row of (await response.text()).split('\n').filter(Boolean)) {
        const event = JSON.parse(row)
        if (event.job !== first.job) continue
        if (event.type === 'try') say(`${first.label}: second opinion from ${event.service}`, 'try')
        if (event.type === 'answer') other = event
        if (event.type === 'nobody') why = event.why
      }
    }
  } catch {
    why = 'The server could not be reached'
  }
  if (other?.value && other.value.unit === first.value.unit && first.value.n > 0 && other.value.n > 0) {
    const apart = (Math.abs(other.value.n - first.value.n) / Math.max(other.value.n, first.value.n)) * 100
    const shown = apart < 0.01 ? 'less than 0.01%' : `${apart.toFixed(2)}%`
    line.textContent = `Second opinion from ${other.name}: ${other.text}. `
    line.append(make('b', apart <= 1 ? `The two services agree (${shown} apart).` : `The two services differ by ${shown}.`, apart <= 1 ? 'agree' : 'differ'))
    say(`${first.label}: ${first.name} and ${other.name} are ${shown} apart`, apart <= 1 ? 'answer' : 'fail')
  } else {
    line.textContent = other ? `Second opinion from ${other.name}: ${other.text}` : `No second opinion: ${why}`
  }
  lock(false)
  purse()
}

const lock = (on) => {
  busy = on
  document.body.classList.toggle('busy', on)
  for (const control of document.querySelectorAll('main button, main input, main select')) control.disabled = on
}
let finished = false
let shown = false

// One question at a time: the form is locked until the answer has finished streaming.
async function ask(wanted, keepGrounded = false) {
  if (busy) return
  const focused = document.activeElement
  lock(true)
  finished = false
  shown = false
  if (!keepGrounded) grounded.clear()
  asked = wanted
  reset()
  $('answers').replaceChildren()
  $('log').replaceChildren()
  $('tally').textContent = 'working…'
  if (grounded.size) {
    const row = make('p', `Asked without: ${[...grounded.values()].join(', ')}. `, 'grounded')
    const free = make('button', 'Ask with every service')
    free.type = 'button'
    free.disabled = true
    free.addEventListener('click', () => ask(asked))
    row.append(free)
    $('answers').append(row)
  }
  // The answers are below the form on a small screen, so the view goes there as soon as the ducks leave.
  const small = matchMedia('(max-width: 900px)').matches
  const waiting = make('p', 'The ducks are out. Answers land here as they come back.', 'waiting')
  $('answers').append(waiting)
  if (small) $('answers').scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' })
  let reached = false
  try {
    const response = await fetch('/api/ask', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...wanted, grounded: [...grounded.keys()] }) })
    reached = true
    if (!response.ok) {
      finished = true
      card('Not sent', (await response.json().catch(() => ({}))).error ?? 'The server did not answer. Try again.', null, true)
      return
    }
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    let rest = ''
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      const lines = (rest + value).split('\n')
      rest = lines.pop()
      for (const line of lines.filter(Boolean)) { const event = JSON.parse(line); SHOW[event.type]?.(event) }
    }
    if (!finished) throw new Error('ended early')
  } catch {
    settle()
    card(reached ? 'Stopped early' : 'Not sent', reached ? 'The connection dropped before every duck was back. Send them again.' : 'The server could not be reached. Check the connection and send the ducks again.', null, true)
  } finally {
    lock(false)
    purse()
    if ($('tally').textContent === 'working…') $('tally').textContent = ''
    // Keyboard and screen-reader users continue from where they were, or from the answers if that control is gone.
    waiting.remove()
    if (!small && focused?.isConnected && focused !== document.body) focused.focus({ preventScroll: true })
    else $('answers').focus({ preventScroll: true })
    // On a small screen the form is scrolled away by now, so one button leads back to it.
    const again = make('button', 'Ask about another place', 'again')
    again.type = 'button'
    again.addEventListener('click', () => { $('ask').scrollIntoView({ block: 'start' }); $('place').focus(); $('place').select() })
    $('answers').append(again)
    // The view was already brought here when the first answer landed; it is not moved again under the reader.
    if (!shown && (small || $('answers').getBoundingClientRect().top > innerHeight - 80)) $('answers').scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' })
  }
}

let soon
const chosen = () => [...document.querySelectorAll('#jobs button[aria-pressed="true"]')].map((button) => button.value)
const wantedNow = () => ({ place: $('place').value.trim(), jobs: chosen(), ...(chosen().includes('money') ? { amount: Number($('amount').value), currency: $('currency').value } : {}) })
const purse = () => { $('purse').hidden = !chosen().includes('money'); $('amount').disabled = $('purse').hidden }
const refuse = (why) => { reset(); $('answers').replaceChildren(); $('log').replaceChildren(); $('tally').textContent = ''; card('Not sent', why, null, true); if (matchMedia('(max-width: 900px)').matches) $('answers').scrollIntoView({ block: 'start' }) }

for (const [id, label] of CREW.slice(1)) {
  const button = make('button', label)
  Object.assign(button, { type: 'button', value: id })
  button.setAttribute('aria-pressed', String(FIRST.includes(id)))
  button.addEventListener('click', () => {
    button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'))
    purse()
    // After an answer, changing what you want to know asks again about the same place, once the ticking stops.
    clearTimeout(soon)
    if (asked && $('place').value.trim() === asked.place) soon = setTimeout(() => { if (!busy && chosen().length && ($('amount').disabled || $('amount').checkValidity())) ask(wantedNow()) }, 900)
  })
  $('jobs').append(button)
}
for (const code of HOMES) $('currency').append(Object.assign(make('option', code), { value: code }))
$('ask').addEventListener('submit', (event) => {
  event.preventDefault()
  if (!$('place').value.trim()) return refuse('Name a place, like Tokyo')
  if (!chosen().length) return refuse('Tick at least one thing you need to know')
  ask(wantedNow())
})
for (const idea of IDEAS) {
  const chip = make('button', idea)
  chip.type = 'button'
  chip.addEventListener('click', () => {
    // A budget the form will refuse is pointed out first, so the place and the cards never disagree.
    if (!$('amount').disabled && !$('amount').checkValidity()) return $('amount').reportValidity()
    $('place').value = idea
    $('ask').requestSubmit()
  })
  $('ideas').append(chip)
}

try {
  const rings = await fetch('data/land.json').then((reply) => reply.json())
  earth.material = new THREE.MeshStandardMaterial({ map: paintEarth(rings), roughness: 0.85 })
  launch()
  if (!renderer) $('count').textContent = 'The 3D view needs WebGL. Answers still work.'
  else requestAnimationFrame(frame)
} catch {
  $('count').textContent = 'The orbit could not load. Answers still work.'
}
