// A setting that is not a whole number of at least 1 falls back, so a typing mistake can neither
// switch a cap off nor lock every visitor out.
const cap = (value, fallback) => (/^\d+$/.test(String(value ?? '').trim()) && Number(value) >= 1 ? Number(value) : fallback)

export const BUSY = 'Too many requests. Try again in a minute'
export const SPENT = 'This page has reached its limit for today. It opens again at midnight UTC'
export const YOURS = 'You have reached the limit for today. It opens again at midnight UTC'

// Counts questions per caller and for everyone together. The shared caps hold even when a caller keeps changing address.
export class Limiter {
  constructor({ perCaller = 12, perCallerDay = 150, perMinute, perDay } = {}) {
    Object.assign(this, { perCaller, perCallerDay: cap(perCallerDay, 150), perMinute: cap(perMinute, 60), perDay: cap(perDay, 3000), hits: new Map(), everyone: [], today: { day: '', asked: 0, by: new Map() } })
  }

  // Returns null when the question may go, or the words to refuse it with.
  refusal(who, now = Date.now()) {
    const recent = (this.hits.get(who) ?? []).filter((at) => now - at < 60000)
    this.everyone = this.everyone.filter((at) => now - at < 60000)
    const day = new Date(now).toISOString().slice(0, 10)
    if (this.today.day !== day) this.today = { day, asked: 0, by: new Map() }
    if (this.today.asked >= this.perDay) return SPENT
    // One caller cannot use up the day for everyone else.
    if ((this.today.by.get(who) ?? 0) >= this.perCallerDay) return YOURS
    if (recent.length >= this.perCaller || this.everyone.length >= this.perMinute) return BUSY
    this.today.asked += 1
    this.today.by.set(who, (this.today.by.get(who) ?? 0) + 1)
    if (this.today.by.size > 20000) this.today.by.clear()
    this.everyone.push(now)
    this.hits.set(who, [...recent, now])
    if (this.hits.size > 5000) this.hits.clear()
    return null
  }
}
