import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { CATEGORIES, PRIORITIES, SLA_HOURS, label } from '../../shared/tickets.ts'
import type { Category, Priority } from '../../shared/tickets.ts'
import { api } from '../api.ts'

const PRIORITY_HELP: Record<Priority, string> = {
  urgent: 'Many people can’t work',
  high: 'You can’t work',
  normal: 'Something is broken but there’s a workaround',
  low: 'A request or a small annoyance',
}

export function NewTicketPage() {
  const navigate = useNavigate()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState<Category>('software')
  const [priority, setPriority] = useState<Priority>('normal')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const ticket = await api.create({ title, description, category, priority })
      navigate(`/tickets/${ticket.id}`)
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <>
      <p><Link to="/">← All tickets</Link></p>
      <h1>Raise a ticket</h1>
      <form onSubmit={(event) => void submit(event)} className="card stack narrow">
        <label>
          What’s the problem?
          <input required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)}
            placeholder="For example: Outlook won’t open" />
        </label>
        <label>
          Details
          <textarea required maxLength={4000} rows={6} value={description} onChange={(e) => setDescription(e.target.value)}
            placeholder="What happened, when it started, and any error message you saw" />
        </label>
        <label>
          Category
          <select value={category} onChange={(e) => setCategory(e.target.value as Category)}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}
          </select>
        </label>
        <fieldset>
          <legend>How urgent is it?</legend>
          {PRIORITIES.map((p) => (
            <label key={p} className="check">
              <input type="radio" name="priority" value={p} checked={priority === p} onChange={() => setPriority(p)} />
              <span><strong>{label(p)}</strong>: {PRIORITY_HELP[p]} <span className="muted">(target {SLA_HOURS[p]} h)</span></span>
            </label>
          ))}
        </fieldset>
        {error && <p role="alert" className="error">{error}</p>}
        <button type="submit" disabled={busy}>{busy ? 'Sending…' : 'Raise ticket'}</button>
      </form>
    </>
  )
}
