import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import Contact from '../../apps/web/src/site/Contact'
import { pendingRequest, server } from './server'

const endpoint = 'https://contact.test/inquiries'

async function contactForm(address = 'sam@example.test') {
  const user = userEvent.setup()
  const view = render(<Contact onClose={() => view.unmount()}/>)
  const name = screen.getByRole('textbox', {name: 'Name'})
  const email = screen.getByRole('textbox', {name: 'Work email'})
  const size = screen.getByRole('combobox', {name: 'Company size'})
  const job = screen.getByRole('textbox', {name: 'Job title'})
  await user.type(name, '  Sam Lee ')
  await user.type(email, address)
  await user.selectOptions(size, '11–50')
  await user.type(job, ' Manager ')
  return {user, name, email, size, job}
}

test('contact validates before sending, preserves failed entries and submits edits by keyboard', async () => {
  const {user, name, email, size, job} = await contactForm('invalid')
  await user.keyboard('{Enter}')
  expect(email.matches(':invalid')).toBe(true)
  expect(screen.queryByRole('status')).toBeNull()

  const pending = pendingRequest()
  server.use(http.post(endpoint, pending.handle, {once: true}))
  await user.clear(email)
  await user.type(email, 'sam@example.test{Enter}')
  const request = await pending.request
  const details = {name: 'Sam Lee', email: 'sam@example.test', companySize: '11–50', jobTitle: 'Manager'}
  expect(request.url).toBe(endpoint)
  expect(request.headers.get('Content-Type')).toBe('application/json')
  expect(await request.json()).toEqual(details)
  const sending = screen.getByRole('button', {name: 'Sending…'})
  for (const control of [name, email, size, job, sending]) expect(control.matches(':disabled')).toBe(true)
  await user.click(sending)

  pending.respond(new HttpResponse(null, {status: 503}))
  expect((await screen.findByRole('alert')).textContent).toContain('try again')
  expect(name).toHaveProperty('value', '  Sam Lee ')
  expect(size).toHaveProperty('value', '11–50')
  expect(job).toHaveProperty('value', ' Manager ')
  await user.clear(job)
  expect(screen.queryByRole('alert')).toBeNull()
  const retry = pendingRequest()
  server.use(http.post(endpoint, retry.handle, {once: true}))
  await user.type(job, 'Buyer{Enter}')
  expect(await (await retry.request).json()).toEqual({...details, jobTitle: 'Buyer'})
  retry.respond(new HttpResponse(null, {status: 204}))
  expect((await screen.findByRole('status')).textContent).toContain('Thanks for reaching out')
  expect(screen.queryAllByRole('textbox')).toHaveLength(0)
  await user.click(screen.getByRole('button', {name: 'Done'}))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('closing the contact dialog cancels the in-flight submission', async () => {
  const {user} = await contactForm()
  const pending = pendingRequest()
  server.use(http.post(endpoint, pending.handle, {once: true}))
  await user.click(screen.getByRole('button', {name: 'Get in touch'}))
  const request = await pending.request
  expect(request.signal.aborted).toBe(false)
  await user.click(screen.getByRole('button', {name: 'Close'}))
  expect(screen.queryByRole('dialog')).toBeNull()
  await waitFor(() => expect(request.signal.aborted).toBe(true))
  pending.respond(new HttpResponse(null, {status: 204}))
})
