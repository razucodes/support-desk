/** The gap between a time and now, rounded for people: "45 min", "3 h", "2 days". */
export function timeLeft(iso: string, now: Date): string {
  const minutes = Math.round(Math.abs(new Date(iso).getTime() - now.getTime()) / 60_000)
  if (minutes < 60) return `${Math.max(minutes, 1)} min`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `${hours} h`
  return `${Math.round(hours / 24)} days`
}

export function dateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })
}
