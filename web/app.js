import * as THREE from './vendor/three.module.min.js'

const IDEAS = ['What is 50,000 worth in Tokyo, and will it rain?', 'Tell me about Reykjavik and its weather', 'Companies and research in Zurich', 'Open source and weather in Nairobi']
const SHADES = { idle: 0xffd23f, found: 0xffffff, try: 0xffe98a, answer: 0x46e39a, fail: 0xff6b6b, skip: 0x6f7896 }
const $ = (id) => document.getElementById(id)
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches

const renderer = new THREE.WebGLRenderer({ canvas: $('sky'), antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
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

function paintEarth(rings) {
  const [width, height] = [2048, 1024]
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const pen = canvas.getContext('2d')
  const sea = pen.createLinearGradient(0, 0, 0, height)
  sea.addColorStop(0, '#0b2a5c'); sea.addColorStop(0.5, '#0f3d7a'); sea.addColorStop(1, '#0b2a5c')
  pen.fillStyle = sea
  pen.fillRect(0, 0, width, height)
  pen.fillStyle = '#2fae7a'
  pen.strokeStyle = '#8ff0c4'
  pen.lineWidth = 1.2
  for (const ring of rings) {
    pen.beginPath()
    ring.forEach(([lon, lat], index) => pen[index ? 'lineTo' : 'moveTo'](((lon + 180) / 360) * width, ((90 - lat) / 180) * height))
    pen.closePath()
    pen.fill()
    pen.stroke()
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

function duckSatellite() {
  const duck = new THREE.Group()
  const skin = new THREE.MeshStandardMaterial({ color: SHADES.idle, roughness: 0.45, emissive: 0x000000 })
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), skin)
  body.scale.set(1.25, 0.95, 1)
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.62, 16, 12), skin)
  head.position.set(0.85, 0.95, 0)
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.6, 10), new THREE.MeshStandardMaterial({ color: 0xff8a3d }))
  beak.rotation.z = -Math.PI / 2
  beak.position.set(1.6, 0.9, 0)
  const panel = new THREE.MeshStandardMaterial({ color: 0x4aa3ff, metalness: 0.4, roughness: 0.3 })
  const wings = [-1, 1].map((side) => {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.06, 1.5), panel)
    wing.position.set(-0.1, 0.1, side * 1.75)
    return wing
  })
  duck.add(body, head, beak, ...wings)
  duck.userData.skin = skin
  return duck
}

const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48), new THREE.MeshStandardMaterial({ color: 0x1b4f9c, roughness: 0.85 }))
const glow = new THREE.Mesh(new THREE.SphereGeometry(1.07, 48, 32), new THREE.MeshBasicMaterial({ color: 0x5aa9ff, transparent: true, opacity: 0.13, side: THREE.BackSide }))
const pin = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 12), new THREE.MeshBasicMaterial({ color: 0xffffff }))
pin.visible = false
scene.add(earth, glow, pin)

const starSpots = Float32Array.from({ length: 2400 }, () => (Math.random() - 0.5) * 60)
const stars = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(starSpots, 3)), new THREE.PointsMaterial({ color: 0xffffff, size: 0.05 }))
scene.add(stars)

const ducks = new Map()
const beams = []
let spot = null
let view = { lon: 100, lat: 18, distance: 5.4 }
let aim = null
let held = null

function launch(services) {
  services.forEach((service, index) => {
    const duck = duckSatellite()
    duck.scale.setScalar(0.04)
    const tilt = new THREE.Group()
    tilt.rotation.set((index * 2.399963) % Math.PI, 0, ((index * 1.618) % 1) * Math.PI)
    tilt.add(duck)
    scene.add(tilt)
    const tag = Object.assign(document.createElement('div'), { className: 'tag', textContent: service.name, hidden: true })
    $('tags').append(tag)
    ducks.set(service.id, { ...service, duck, tag, radius: 1.5 + (index % 4) * 0.17, speed: 0.1 + ((index * 7) % 5) * 0.022, angle: index * 0.7, state: 'idle' })
  })
  $('count').textContent = `${services.length} services in orbit`
}

function mark(id, state) {
  const sat = ducks.get(id)
  if (!sat) return
  sat.state = state
  sat.duck.userData.skin.color.setHex(SHADES[state])
  sat.duck.userData.skin.emissive.setHex(state === 'answer' || state === 'fail' || state === 'try' ? SHADES[state] : 0x000000)
  sat.duck.userData.skin.emissiveIntensity = 0.55
  sat.duck.scale.setScalar(state === 'idle' || state === 'skip' ? 0.04 : 0.062)
  sat.tag.hidden = state === 'idle' || state === 'skip' || state === 'found'
  sat.tag.className = `tag ${state}`
}

function beam(id) {
  const sat = ducks.get(id)
  if (!sat || !spot) return
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: SHADES.answer, transparent: true, opacity: 0.9 }))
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
  if (renderer.domElement.width !== Math.floor(width * renderer.getPixelRatio())) {
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
  }
  if (aim) { view.lon += (((aim.lon - view.lon + 540) % 360) - 180) * 0.05; view.lat += (aim.lat - view.lat) * 0.05 }
  else if (!held && !calm) view.lon += 0.03
  camera.position.copy(onGlobe(view.lat, view.lon, view.distance))
  camera.lookAt(width > 760 ? -0.55 : 0, width > 760 ? 0 : -0.5, 0)
  for (const sat of ducks.values()) {
    const angle = sat.angle + (calm ? 0 : time * 0.0002 * sat.speed * 10)
    sat.duck.position.set(Math.cos(angle) * sat.radius, 0, Math.sin(angle) * sat.radius)
    sat.duck.rotation.y = -angle - Math.PI / 2
    if (!sat.tag.hidden) {
      sat.duck.getWorldPosition(here).project(camera)
      sat.tag.style.left = `${((here.x + 1) / 2) * width}px`
      sat.tag.style.top = `${((1 - here.y) / 2) * height}px`
      sat.tag.style.opacity = here.z < 1 ? 1 : 0
    }
  }
  for (const { line, sat } of beams) {
    sat.duck.getWorldPosition(here)
    line.geometry.setFromPoints([here.clone(), spot])
    line.material.opacity = 0.55 + 0.35 * Math.sin(time * 0.006)
  }
  if (pin.visible) pin.scale.setScalar(1 + 0.5 * Math.sin(time * 0.006))
  renderer.render(scene, camera)
  requestAnimationFrame(frame)
}

const sky = $('sky')
sky.addEventListener('pointerdown', (event) => { held = { x: event.clientX, y: event.clientY }; aim = null; sky.setPointerCapture(event.pointerId) })
sky.addEventListener('pointermove', (event) => {
  if (!held) return
  view.lon -= (event.clientX - held.x) * 0.3
  view.lat = Math.max(-75, Math.min(75, view.lat + (event.clientY - held.y) * 0.3))
  held = { x: event.clientX, y: event.clientY }
})
sky.addEventListener('pointerup', () => { held = null })
sky.addEventListener('wheel', (event) => { view.distance = Math.max(3.2, Math.min(8, view.distance + event.deltaY * 0.003)) }, { passive: true })

const make = (tag, text, className) => Object.assign(document.createElement(tag), { textContent: text, className: className ?? '' })
const nameOf = (id) => ducks.get(id)?.name ?? id
const labels = {}

function card(label, text, via, none) {
  const article = make('article', '', none ? 'none' : '')
  article.append(make('h2', label), make('p', text))
  if (via) {
    const small = make('small', 'Answered by ')
    small.append(make('b', via.name), ` · ${(via.ms / 1000).toFixed(1)} s`)
    article.append(small)
  }
  $('answers').append(article)
}

const say = (text, kind) => { $('log').append(make('li', text, kind)); $('log').scrollTop = 1e6 }

const SHOW = {
  found: (e) => { labels[e.job] = e.label; e.services.forEach((s) => ducks.get(s.id)?.state === 'idle' && mark(s.id, 'found')); say(`${e.label}: Produck suggests ${e.services.map((s) => s.name).join(', ') || 'nobody'}`) },
  skip: (e) => { mark(e.service, 'skip'); say(`${nameOf(e.service)} skipped: ${e.why}`) },
  try: (e) => { mark(e.service, 'try'); say(`Flying ${nameOf(e.service)}…`) },
  fail: (e) => { mark(e.service, 'fail'); say(`${nameOf(e.service)} failed: ${e.why}`, 'fail') },
  spot: (e) => { spot = onGlobe(e.lat, e.lon, 1.01); pin.position.copy(spot); pin.visible = true; aim = { lat: Math.max(-60, Math.min(60, e.lat)), lon: e.lon + (innerWidth > 760 ? 22 : 0) } },
  answer: (e) => { mark(e.service, 'answer'); if (e.job !== 'place') { beam(e.service); card(e.label, e.text, e) } say(`${e.label} answered by ${e.name}`, 'answer') },
  nobody: (e) => { if (e.job !== 'place') card(labels[e.job] ?? e.job, e.why, null, true); else card('Location', 'I could not find that place. Check the spelling and try again.', null, true); say(e.why, 'nobody') },
  stopped: (e) => card('Not sent', e.why, null, true),
  done: (e) => { $('tally').textContent = `${e.requests} requests through Produck` }
}

async function ask(question) {
  reset()
  $('answers').replaceChildren()
  $('log').replaceChildren()
  $('tally').textContent = ''
  $('go').disabled = true
  try {
    const response = await fetch('/api/ask', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question }) })
    if (!response.ok) return card('Not sent', (await response.json().catch(() => ({}))).error ?? 'The server did not answer. Try again.', null, true)
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    let rest = ''
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      const lines = (rest + value).split('\n')
      rest = lines.pop()
      for (const line of lines.filter(Boolean)) { const event = JSON.parse(line); SHOW[event.type]?.(event) }
    }
  } catch {
    card('Not sent', 'The connection dropped. Try again.', null, true)
  } finally {
    $('go').disabled = false
  }
}

$('ask').addEventListener('submit', (event) => { event.preventDefault(); const question = $('question').value.trim(); if (question) ask(question) })
for (const idea of IDEAS) {
  const chip = make('button', idea)
  chip.type = 'button'
  chip.addEventListener('click', () => { $('question').value = idea; ask(idea) })
  $('ideas').append(chip)
}

const [services, rings] = await Promise.all(['data/services.json', 'data/land.json'].map((file) => fetch(file).then((reply) => reply.json())))
earth.material = new THREE.MeshStandardMaterial({ map: paintEarth(rings), roughness: 0.85 })
launch(services)
requestAnimationFrame(frame)
