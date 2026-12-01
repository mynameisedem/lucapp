import { useState, type CSSProperties, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { addEvent, db, EVENT_META, nextBreastSide, runningTimers, startFeed, sideMs, startTimer, stopTimer, switchSide, type BabyEvent, type Child, type EventType } from '../db'
import { go, useChild, useToast } from '../App'
import { setSetting, useSettings } from '../settings'
import { fmtClock, fmtTime } from '../format'
import { useNow } from '../hooks'
import { suggestNap } from '../logic'
import { describe } from './Timeline'
import { syncNow, useSyncStatus } from '../drive'
import { apptReminder, useSoonAppointments } from './Records'
import { answeredCount, dueSurvey } from '../surveys'
import { isToday } from 'date-fns'
import { fmtDate, vaccineDue, vaccineReminder } from '../vaccines'

const DAY = 86_400_000
type Panel = 'SLEEP' | 'BREAST' | 'DIAPER' | null

export function Home({ kids }: { kids: Child[] }) {
  const child = useChild()
  const s = useSettings()
  const toast = useToast()
  const now = useNow()
  const cid = child.id!
  const [open, setOpen] = useState<Panel>(null)
  const running = useLiveQuery(() => runningTimers(cid), [cid]) ?? []
  const recent = useLiveQuery(
    () => db.events.where('[childId+startTime]').between([cid, Date.now() - 8 * DAY], [cid, Infinity]).toArray(), [cid]) ?? []
  const runningOf = (t: EventType) => running.find(e => e.type === t)
  const toggle = (p: Panel) => setOpen(open === p ? null : p)

  const logDiaper = async (kind: 'wet' | 'dirty' | 'both') => {
    const id = await addEvent(cid, 'DIAPER', { payload: { kind } })
    setOpen(null)
    toast({ msg: `Diaper (${kind === 'dirty' ? 'poop' : kind}) logged`, undo: () => db.events.delete(id) })
  }
  const nextSide = useLiveQuery(() => nextBreastSide(cid), [cid]) ?? 'L'
  const sideName = (sd: 'L' | 'R') => (sd === 'L' ? 'Left' : 'Right')

  const sleepPanel = () => {
    const ev = runningOf('SLEEP')
    return ev ? <TimerBanner ev={ev} now={now} onStopped={() => setOpen(null)} />
      : <button className="primary huge" onClick={() => startTimer(cid, 'SLEEP')}>Start sleep</button>
  }
  const feedPanel = () => {
    const ev = runningOf('BREAST')
    return ev ? <TimerBanner ev={ev} now={now} onStopped={() => setOpen(null)} /> : (
      <div className="sides">
        {(['L', 'R'] as const).map(sd => (
          <button key={sd} className={sd === nextSide ? 'primary huge' : 'huge'} onClick={() => startFeed(cid, sd)}>
            Start {sideName(sd)}{sd === nextSide && <small>next side</small>}
          </button>
        ))}
      </div>
    )
  }
  const panel = (p: Panel, body: () => ReactNode) => open === p && <div className="panel">{body()}</div>

  const survey = dueSurvey(child.birthDate, now)
  const vaccine = vaccineReminder(child, now)
  const soonAppts = useSoonAppointments(now)
  const nap = suggestNap(recent.filter(e => e.type === 'SLEEP'), child, now)
  const breast = <>
    <Big type="BREAST" label={s.feedDefault === 'BREAST' ? 'Feed' : 'Breastfeed'} active={!!runningOf('BREAST')} onClick={() => toggle('BREAST')} />
    {panel('BREAST', feedPanel)}
  </>
  const bottle = <Big type="BOTTLE" label="Bottle" onClick={() => go('/event/new/BOTTLE')} />

  return (
    <>
      {kids.length > 1 ? (
        <select aria-label="Child" value={cid} onChange={e => setSetting('childId', +e.target.value)}>
          {kids.map(k => <option key={k.id} value={k.id}>{k.name}</option>)}
        </select>
      ) : <h1>{child.name}</h1>}

      {running.filter(ev => ev.type !== open).map(ev => <TimerBanner key={ev.id} ev={ev} now={now} />)}

      <section className="grid" aria-label="Quick log">
        <Big type="SLEEP" label="Sleep" active={!!runningOf('SLEEP')} onClick={() => toggle('SLEEP')} />
        {panel('SLEEP', sleepPanel)}
        {s.feedDefault === 'BREAST' ? breast : bottle}
        <Big type="DIAPER" label="Diaper" onClick={() => toggle('DIAPER')} />
        {panel('DIAPER', () => (
          <div className="sides three">
            <button className="huge" onClick={() => logDiaper('wet')}>Wet</button>
            <button className="huge" onClick={() => logDiaper('dirty')}>Poop</button>
            <button className="huge" onClick={() => logDiaper('both')}>Both</button>
          </div>
        ))}
        {s.feedDefault === 'BREAST' ? bottle : breast}
        <Big type="PUMP" label="Pump" active={!!runningOf('PUMP')} onClick={() => startTimer(cid, 'PUMP')} />
        <Big type="SOLIDS" label="Solids" onClick={() => go('/event/new/SOLIDS')} />
        <Big type="MED" label="Medication" onClick={() => go('/event/new/MED')} />
        <Big type="ACTIVITY" label="Activity" onClick={() => go('/event/new/ACTIVITY')} />
      </section>

      {nap && !nap.sleeping && nap.to > now && (
        <div className="big-btn nap" aria-label="Next nap">
          <span aria-hidden className="icon">💤</span>
          <span>Next nap {fmtTime(nap.from, s)} – {fmtTime(nap.to, s)}</span>
          <small>wake window ~{nap.windowMin} min ({nap.basis === 'own' ? 'from recent days' : 'typical for age'})</small>
        </div>
      )}

      {soonAppts.map(a => <p key={a.id}><a href="#/appointments">📅 {apptReminder(a, s)}</a></p>)}

      {survey && answeredCount(child.surveys?.[survey.month]) < survey.questions.length && (
        <p><a href={`#/surveys/${survey.month}`}>📝 Védőnői kérdőív esedékes: {survey.title}</a></p>
      )}

      {vaccine && (
        <p><a href="#/vaccines">💉 {vaccine.at
          ? `Oltás ${isToday(vaccine.at) ? 'ma' : 'holnap'} ${fmtTime(vaccine.at, s)} (${vaccine.row.age})`
          : `Oltás esedékes (${vaccine.row.age}, ${fmtDate(vaccineDue(child.birthDate, vaccine.row.month))})`
        }: {vaccine.row.doses.filter(d => (vaccine.at || !d.optional) && !child.vaccines?.[d.id]).map(d => d.name).join(', ')}</a></p>
      )}

      <section className="card">
        <h2>Last</h2>
        {recent.length === 0 && <p className="muted">Nothing logged yet.</p>}
        <ul className="list last">
          {recent.slice(-10).reverse().map(e => (
            <li key={e.id}>
              <a href={`#/event/${e.id}`} style={{ '--c': EVENT_META[e.type].color } as CSSProperties}>
                <time>{fmtTime(e.startTime, s)}{e.endTime && e.endTime > e.startTime ? `–${fmtTime(e.endTime, s)}` : ''}</time>
                <span aria-hidden>{EVENT_META[e.type].icon}</span>
                <span>{EVENT_META[e.type].label} <span className="muted">{describe(e, now, s)}</span></span>
              </a>
            </li>
          ))}
        </ul>
      </section>
      <p><a href="#/backup">Export</a></p>
      <p className="version muted small">Luca v{__APP_VERSION__}</p>
    </>
  )
}

/** Top-right of Home: sync cloud (green synced, grey syncing/off, red error). */
export function HomeActions() {
  const st = useSyncStatus()
  const state = !st.signedIn ? 'off' : st.syncing ? 'syncing' : st.error ? 'error' : st.lastSync ? 'ok' : 'off'
  const label = !st.signedIn ? 'Sync off' : st.syncing ? 'Syncing' : st.error || 'Synced – sync now'
  return (
    <button className={`icon-btn cloud ${state}`} aria-label={label} title={label} onClick={() => st.signedIn ? syncNow() : go('/settings')}>
      <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden><path fill="currentColor" d="M19.35 10.04A7.49 7.49 0 0 0 12 4C9.11 4 6.6 5.64 5.35 8.04A5.994 5.994 0 0 0 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96z" /></svg>
    </button>
  )
}

function Big({ type, label, active, onClick }: { type: EventType; label: string; active?: boolean; onClick: () => void }) {
  return (
    <button className="big-btn" aria-pressed={active} style={{ '--c': EVENT_META[type].color } as CSSProperties} onClick={onClick}>
      <span aria-hidden className="icon">{EVENT_META[type].icon}</span>{label}
    </button>
  )
}

function TimerBanner({ ev, now, onStopped }: { ev: BabyEvent; now: number; onStopped?: () => void }) {
  const m = EVENT_META[ev.type]
  const toast = useToast()
  const stop = async () => {
    await stopTimer(ev)
    onStopped?.()
    toast({ msg: `${m.label} saved`, undo: () => db.events.update(ev.id!, { endTime: null, running: 1, payload: ev.payload }) })
  }
  const side = (sd: 'L' | 'R') => {
    if (ev.type !== 'BREAST') return
    const next = ev.payload.side === sd ? null : sd
    db.events.update(ev.id!, { payload: switchSide(ev.payload, next) })
  }
  return (
    <section className="banner timer" style={{ '--c': m.color } as CSSProperties} aria-live="off">
      <a href={`#/event/${ev.id}`} className="timer-main">
        <span aria-hidden>{m.icon}</span> {m.label} <strong className="clock">{fmtClock(ev.type === 'BREAST' ? sideMs(ev.payload, 'L', now) + sideMs(ev.payload, 'R', now) : now - ev.startTime)}</strong>
      </a>
      {ev.type === 'BREAST' && (
        <div className="sides">
          {(['L', 'R'] as const).map(sd => (
            <button key={sd} className="huge" aria-pressed={ev.payload.side === sd} onClick={() => side(sd)}>
              {sd === 'L' ? 'Left' : 'Right'}<small>{fmtClock(sideMs(ev.payload, sd, now))}</small>
            </button>
          ))}
        </div>
      )}
      {ev.type === 'BREAST' && (ev.payload.side
        ? <button className="pause" onClick={() => side(ev.payload.side!)}>Pause</button>
        : ev.payload.lastSide && <button className="continue" onClick={() => side(ev.payload.lastSide!)}>Continue</button>)}
      <button className="primary stop" onClick={stop}>Stop</button>
    </section>
  )
}
