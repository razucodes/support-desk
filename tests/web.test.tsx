// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { DueLabel, StatusBadge } from '../src/web/components/Badges.tsx'
import { LoginPage } from '../src/web/pages/LoginPage.tsx'

afterEach(() => vi.unstubAllGlobals())

function answer(status: number, body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))
}

describe('sign-in page', () => {
  test('shows the server’s error and keeps the user on the page', async () => {
    vi.stubGlobal('fetch', answer(401, { error: 'Wrong email or password' }))
    const onSignIn = vi.fn()
    render(<MemoryRouter><LoginPage onSignIn={onSignIn} /></MemoryRouter>)

    await userEvent.type(screen.getByLabelText('Email'), 'staff@demo.test')
    await userEvent.type(screen.getByLabelText('Password'), 'wrong')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email or password')
    expect(onSignIn).not.toHaveBeenCalled()
  })

  test('the demo buttons fill in a sample account, and signing in passes the user up', async () => {
    const user = { id: 1, name: 'Alex Agent', email: 'agent@demo.test', role: 'agent' }
    const fetch = answer(200, user)
    vi.stubGlobal('fetch', fetch)
    const onSignIn = vi.fn()
    render(<MemoryRouter><LoginPage onSignIn={onSignIn} /></MemoryRouter>)

    await userEvent.click(screen.getByRole('button', { name: 'Fill in IT agent' }))
    expect(screen.getByLabelText('Email')).toHaveValue('agent@demo.test')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    await vi.waitFor(() => expect(onSignIn).toHaveBeenCalledWith(user))
    expect(fetch).toHaveBeenCalledWith('/api/login', expect.objectContaining({ method: 'POST' }))
  })
})

describe('badges', () => {
  const now = new Date('2026-12-01T09:00:00Z')

  test('status labels are readable', () => {
    render(<StatusBadge status="in_progress" />)
    expect(screen.getByText('In progress')).toBeInTheDocument()
  })

  test('due label says overdue, due soon, or finished', () => {
    const { rerender } = render(<DueLabel ticket={{ status: 'open', dueAt: '2026-12-01T07:00:00Z' }} now={now} />)
    expect(screen.getByText('Overdue by 2 h')).toHaveClass('overdue')
    rerender(<DueLabel ticket={{ status: 'waiting', dueAt: '2026-12-01T09:30:00Z' }} now={now} />)
    expect(screen.getByText('Due in 30 min')).not.toHaveClass('overdue')
    rerender(<DueLabel ticket={{ status: 'resolved', dueAt: '2026-12-01T07:00:00Z' }} now={now} />)
    expect(screen.getByText('Resolved')).toBeInTheDocument()
  })
})
