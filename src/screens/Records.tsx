import { useEffect, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { format, isToday } from 'date-fns'
import type { EntityTable } from 'dexie'
import { db, tz, type Appointment, type Contact } from '../db'
import { useToast } from '../App'
import { useSettings } from '../settings'
import { fmtTime, fromLocalInput, toLocalInput } from '../format'
import { store } from '../drive'
import { useNow } from '../hooks'
import type { Settings } from '../settings'

type Field = { key: string; label: string; type?: 'text' | 'tel' | 'email' | 'datetime-local' | 'textarea'; required?: boolean }
type Form = Record<string, string>

/** Expandable list + floating add button + form, shared by Appointments and Contacts. */
function Records<T extends { id?: number }>({ title, noun, table, rows, fields, toForm, fromForm, summary, detail, onSave }: {
  title: string; noun: string; table: EntityTable<T, 'id'>; rows: T[] | undefined; fields: Field[]
  toForm: (r: T) => Form; fromForm: (f: Form) => Omit<T, 'id'>
  summary: (r: T) => ReactNode; detail: (r: T) => ReactNode; onSave?: () => void
}) {
  const toast = useToast()
  const [open, setOpen] = useState<number>()
  const [edit, setEdit] = useState<T | 'new'>()
  const [form, setForm] = useState<Form>({})

  const start = (r: T | 'new') => { setEdit(r); setForm(r === 'new' ? {} : toForm(r)); scrollTo({ top: 0 }) }
  const save = async () => {
    onSave?.()
    const row = fromForm(form) as T
    if (edit === 'new') await table.add(row)
    else await table.update(edit!.id! as never, row as never)
    setEdit(undefined)
  }
  const remove = async (r: T) => {
    await table.delete(r.id! as never)
    toast({ msg: `${noun} deleted`, undo: () => table.put(r) })
  }

  if (edit) return (
    <>
      <h1>{edit === 'new' ? `New ${noun.toLowerCase()}` : `Edit ${noun.toLowerCase()}`}</h1>
      <form className="form card" onSubmit={e => { e.preventDefault(); save() }}>
        {fields.map(f => (
          <label key={f.key}>{f.label}
            {f.type === 'textarea'
              ? <textarea rows={3} value={form[f.key] ?? ''} onChange={e => setForm({ ...form, [f.key]: e.target.value })} />
              : <input type={f.type ?? 'text'} required={f.required} value={form[f.key] ?? ''} onChange={e => setForm({ ...form, [f.key]: e.target.value })} />}
          </label>
        ))}
        <div className="row">
          <button className="primary">Save</button>
          <button type="button" onClick={() => setEdit(undefined)}>Cancel</button>
        </div>
      </form>
    </>
  )

  return (
    <>
      <h1>{title}</h1>
      <section className="card">
        {rows?.length === 0 && <p className="muted">Nothing here yet.</p>}
        <ul className="list last records">
          {rows?.map(r => (
            <li key={r.id}>
              <button className="record" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? undefined : r.id)}>{summary(r)}</button>
              {open === r.id && (
                <div className="record-detail">
                  {detail(r)}
                  <div className="row">
                    <button onClick={() => start(r)}>Edit</button>
                    <button className="danger" onClick={() => remove(r)}>Delete</button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
      <button className="fab" aria-label={`New ${noun.toLowerCase()}`} onClick={() => start('new')}>+</button>
    </>
  )
}

const opt = (v: string | undefined) => v?.trim() || undefined

export function Appointments() {
  const s = useSettings()
  const rows = useLiveQuery(() => db.appointments.orderBy('at').toArray())
  return <Records<Appointment> title="Appointments" noun="Appointment" table={db.appointments} rows={rows}
    fields={[
      { key: 'at', label: 'Time', type: 'datetime-local', required: true },
      { key: 'title', label: 'Title', required: true },
      { key: 'place', label: 'Place' },
      { key: 'notes', label: 'Notes', type: 'textarea' },
    ]}
    onSave={() => { if (typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission() }}
    toForm={a => ({ at: toLocalInput(a.at), title: a.title, place: a.place ?? '', notes: a.notes ?? '' })}
    fromForm={f => ({ at: fromLocalInput(f.at), tz: tz(), title: f.title.trim(), place: opt(f.place), notes: opt(f.notes) })}
    summary={a => <>
      <time>{format(a.at, 'EEE, d MMM yyyy')} {fmtTime(a.at, s)}</time>
      <span>{a.title}{a.place && <span className="muted"> · {a.place}</span>}</span>
    </>}
    detail={a => a.notes ? <p className="pre">{a.notes}</p> : <p className="muted">No notes</p>}
  />
}

export function Contacts() {
  const rows = useLiveQuery(() => db.contacts.orderBy('name').toArray())
  return <Records<Contact> title="Contacts" noun="Contact" table={db.contacts} rows={rows}
    fields={[
      { key: 'name', label: 'Name', required: true },
      { key: 'title', label: 'Title (e.g. pediatrician)' },
      { key: 'phone', label: 'Phone', type: 'tel' },
      { key: 'email', label: 'Email', type: 'email' },
      { key: 'address', label: 'Address' },
      { key: 'hours', label: 'Office hours', type: 'textarea' },
    ]}
    toForm={c => ({ name: c.name, title: c.title ?? '', phone: c.phone ?? '', email: c.email ?? '', address: c.address ?? '', hours: c.hours ?? '' })}
    fromForm={f => ({ name: f.name.trim(), title: opt(f.title), phone: opt(f.phone), email: opt(f.email), address: opt(f.address), hours: opt(f.hours) })}
    summary={c => <>
      {c.title && <time>{c.title}</time>}
      <span>{c.name}<span className="muted">{[c.phone, c.email, c.address].filter(Boolean).map(v => ' · ' + v)}</span></span>
    </>}
    detail={c => <>
      <p className="row">
        {c.phone && <a className="chip" href={`tel:${c.phone.replace(/\s/g, '')}`}>📞 Call</a>}
        {c.email && <a className="chip" href={`mailto:${c.email}`}>✉️ Email</a>}
      </p>
      {c.hours ? <p className="pre"><strong>Office hours</strong><br />{c.hours}</p> : <p className="muted">No office hours</p>}
    </>}
  />
}

const DAY = 86_400_000

/** Appointments starting within the next 24 hours. */
export function useSoonAppointments(now: number) {
  const rows = useLiveQuery(() => db.appointments.where('at').above(Date.now()).limit(20).toArray(), [Math.floor(now / 60_000)]) ?? []
  return rows.filter(a => a.at > now && a.at <= now + DAY)
}

export const apptReminder = (a: Appointment, s: Pick<Settings, 'clock'>) =>
  `${isToday(a.at) ? 'Ma' : 'Holnap'} ${fmtTime(a.at, s)}: ${a.title}${a.place ? ` · ${a.place}` : ''}`

/**
 * Shows a system notification once per appointment (and time) when it comes within 24h.
 * shortcut: runs only while the app is open or resumed (no push server allowed); upgrade to Periodic Background Sync if that's not enough.
 */
export function ApptNotifier() {
  const s = useSettings()
  const soon = useSoonAppointments(useNow(60_000))
  useEffect(() => {
    if (!soon.length || typeof Notification === 'undefined' || Notification.permission !== 'granted') return
    const done: string[] = JSON.parse(store.get('notifiedAppts') ?? '[]')
    const fresh = soon.filter(a => !done.includes(`${a.uid}@${a.at}`))
    if (!fresh.length) return
    navigator.serviceWorker?.getRegistration().then(reg => {
      if (!reg) return // dev build: no service worker, and Android can't notify without one
      for (const a of fresh) reg.showNotification('Luca – időpont', { body: apptReminder(a, s), tag: a.uid, icon: 'icon-192.png', data: { url: '#/appointments' } })
      // keep only keys of still-upcoming appointments
      const live = new Set(soon.map(a => `${a.uid}@${a.at}`))
      store.set('notifiedAppts', JSON.stringify([...done.filter(k => live.has(k)), ...fresh.map(a => `${a.uid}@${a.at}`)]))
    })
  }, [soon.map(a => `${a.uid}@${a.at}`).join(), s])
  return null
}
