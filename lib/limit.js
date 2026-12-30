// A setting that is not a whole number of at least 1 falls back, so a typing mistake can neither
// switch a cap off nor lock every visitor out.
const cap = (value, fallback) => (/^\d+$/.test(String(value ?? '').trim()) && Number(value) >= 1 ? Number(value) : fallback)

export const BUSY = 'Too many questions, try again in a minute'
export const SPENT = 'This page has answered all its questions for today, try again tomorrow'

// Counts questions per caller and for everyone together. The shared caps hold even when a caller keeps changing address.
export class Limiter {
  constructor({ perCaller = 12, perMinute, perDay } = {}) {
    Object.assign(this, { perCaller, perMinute: cap(perMinute, 60), perDay: cap(perDay, 3000), hits: new Map(), everyone: [], today: { day: '', asked: 0 } })
  }

  // Returns null when the question may go, or the words to refuse it with.
  refusal(who, now = Date.now()) {
    const recent = (this.hits.get(who) ?? []).filter((at) => now - at < 60000)
    this.everyone = this.everyone.filter((at) => now - at < 60000)
    const day = new Date(now).toISOString().slice(0, 10)
    if (this.today.day !== day) this.today = { day, asked: 0 }
    if (this.today.asked >= this.perDay) return SPENT
    if (recent.length >= this.perCaller || this.everyone.length >= this.perMinute) return BUSY
    this.today.asked += 1
    this.everyone.push(now)
    this.hits.set(who, [...recent, now])
    if (this.hits.size > 5000) this.hits.clear()
    return null
  }
}
