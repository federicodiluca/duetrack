import { Copy, Share2, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Picker } from '@/components/Picker'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog,DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { addManualSession, removeRate, setAmount, setRate, setSessionNote, updateSettings } from '@/core/actions'
import { Textarea } from '@/components/ui/textarea'
import type { ClientSummary, LedgerSession } from '@/core/ledger'
import { type Client, type ReminderOptions, SINCE_ALWAYS, toIsoDate } from '@/core/model'
import { centsToInput, formatMoney, parseMoney } from '@/core/money'
import { formatDuration } from '@/core/session'
import { formatDay, formatIsoDate, pluralize } from '@/lib/format'
import { newId } from '@/lib/id'
import { useData } from '@/state/data'
import { DEFAULT_REMINDER, reminderText } from './reminder'

interface DialogProps {
  onOpenChange: (open: boolean) => void
}

function FormError({ message }: { message?: string }) {
  if (!message) return null
  return (
    <p role="alert" className="text-sm text-destructive">
      {message}
    </p>
  )
}

/** Importo concordato per una sessione, al posto di durata × tariffa. */
export function AmountDialog({ session, onOpenChange }: DialogProps & { session: LedgerSession }) {
  const { data, apply } = useData()
  const [value, setValue] = useState(centsToInput(session.amountCents ?? 0))
  const [error, setError] = useState<string>()
  const overridden = data.overrides[session.id]?.amountCents !== undefined

  function submit(event: React.FormEvent) {
    event.preventDefault()
    const cents = parseMoney(value)
    if (cents === undefined) return setError('Scrivi un importo in euro, es. 30 o 27,50')
    if (apply((d) => setAmount(d, session.id, cents))) onOpenChange(false)
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Correggi importo</DialogTitle>
            <DialogDescription>
              {formatDay(session.start)}, {formatDuration(session.durationMinutes)}.{' '}
              {session.computedCents !== undefined
                ? `Calcolato dalla tariffa: ${formatMoney(session.computedCents, data.currency)}.`
                : 'Nessuna tariffa valida per questa data.'}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="amount">Importo (€)</Label>
            <Input id="amount" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
          </div>
          <FormError message={error} />
          <DialogFooter>
            {overridden && (
              <Button
                type="button"
                variant="outline"
                onClick={() => apply((d) => setAmount(d, session.id, undefined)) && onOpenChange(false)}
              >
                Usa l’importo calcolato
              </Button>
            )}
            <Button type="submit">Salva</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Nota su una sessione, es. "fatta online" o "recupero". */
export function NoteDialog({ session, onOpenChange }: DialogProps & { session: LedgerSession }) {
  const { apply } = useData()
  const [value, setValue] = useState(session.note ?? '')

  function submit(event: React.FormEvent) {
    event.preventDefault()
    if (apply((d) => setSessionNote(d, session.id, value))) onOpenChange(false)
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Nota sulla sessione</DialogTitle>
            <DialogDescription>
              {formatDay(session.start)}, {formatDuration(session.durationMinutes)}. Resta in Duetrack: il calendario non viene
              modificato.
            </DialogDescription>
          </DialogHeader>
          <Label htmlFor="session-note" className="sr-only">
            Nota
          </Label>
          <Textarea id="session-note" value={value} onChange={(e) => setValue(e.target.value)} placeholder="es. fatta online, recupero" autoFocus />
          <DialogFooter>
            {session.note && (
              <Button type="button" variant="outline" onClick={() => apply((d) => setSessionNote(d, session.id, '')) && onOpenChange(false)}>
                Togli la nota
              </Button>
            )}
            <Button type="submit">Salva</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Quante sessioni al massimo si possono pagare in una volta: oltre le dovute sono anticipo. */
const MAX_PAID_AHEAD = 60

/**
 * "Pagate N sessioni": salda le N più vecchie tra quelle mostrate. Se N supera quelle
 * dovute, il resto è pagato in anticipo e va a credito, a un importo stimato che si può correggere.
 */
export function PayOldestDialog({
  due,
  credit,
  lessonCents,
  currency,
  onPay,
  onOpenChange,
}: DialogProps & {
  due: LedgerSession[]
  credit: number
  /** Importo stimato di una sessione futura. */
  lessonCents: number
  currency: string
  onPay: (sessions: LedgerSession[], options: { advanceCents: number; useCreditCents: number }) => void
}) {
  const [count, setCount] = useState('1')
  const [advanceText, setAdvanceText] = useState<string>()
  const n = Math.min(Math.max(0, Math.trunc(Number(count)) || 0), MAX_PAID_AHEAD)
  const picked = due.slice(0, n)
  const ahead = Math.max(0, n - due.length)
  const total = picked.reduce((sum, s) => sum + (s.amountCents ?? 0), 0)
  const minutes = picked.reduce((sum, s) => sum + s.durationMinutes, 0)
  const advanceCents = advanceText === undefined ? ahead * lessonCents : parseMoney(advanceText)
  const useCreditCents = Math.min(credit, total)

  function submit(event: React.FormEvent) {
    event.preventDefault()
    if (n === 0 || advanceCents === undefined) return
    onPay(picked, { advanceCents: ahead > 0 ? advanceCents : 0, useCreditCents })
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Pagate N sessioni</DialogTitle>
            <DialogDescription>
              Segna pagate le sessioni più vecchie, nell’ordine in cui le vedi. Se ne scrivi più di quelle da pagare, le altre
              sono lezioni anticipate e vanno a credito.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="pay-count">Quante sessioni</Label>
            <Input
              id="pay-count"
              type="number"
              min={1}
              max={MAX_PAID_AHEAD}
              value={count}
              onChange={(e) => setCount(e.target.value)}
              className="w-28"
              autoFocus
            />
          </div>
          {picked.length > 0 && (
            <p className="text-sm text-muted-foreground">
              {pluralize(picked.length, 'sessione', 'sessioni')} dal {formatDay(picked[0].start)} al{' '}
              {formatDay(picked[picked.length - 1].start)}: {formatDuration(minutes)},{' '}
              <span className="font-semibold text-foreground">{formatMoney(total, currency)}</span>
              {useCreditCents > 0 && ` (${formatMoney(useCreditCents, currency)} dal credito)`}
            </p>
          )}
          {ahead > 0 && (
            <div className="grid gap-2">
              <Label htmlFor="pay-ahead">
                {pluralize(ahead, 'lezione anticipata', 'lezioni anticipate')}: importo (€)
              </Label>
              <Input
                id="pay-ahead"
                inputMode="decimal"
                value={advanceText ?? centsToInput(ahead * lessonCents)}
                onChange={(e) => setAdvanceText(e.target.value)}
                className="w-40"
              />
              <p className="text-sm text-muted-foreground">
                Stimato in base alle altre sessioni ({formatMoney(lessonCents, currency)} l’una): correggilo se serve.
              </p>
            </div>
          )}
          <DialogFooter>
            <Button type="submit" disabled={n === 0 || advanceCents === undefined}>
              Segna pagate
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Un anticipo senza sessioni da saldare: soldi dati prima, che restano come credito. */
export function AdvanceDialog({
  clientName,
  onPay,
  onOpenChange,
}: DialogProps & { clientName: string; onPay: (cents: number) => void }) {
  const [value, setValue] = useState('')
  const [error, setError] = useState<string>()

  function submit(event: React.FormEvent) {
    event.preventDefault()
    const cents = parseMoney(value)
    if (!cents) return setError('Scrivi un importo in euro, es. 30 o 27,50')
    onPay(cents)
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Registra un anticipo</DialogTitle>
            <DialogDescription>
              Soldi che {clientName} ha già dato per le prossime sessioni: restano come credito.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="advance">Importo (€)</Label>
            <Input id="advance" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder="es. 60" className="w-40" autoFocus />
          </div>
          <FormError message={error} />
          <DialogFooter>
            <Button type="submit">Registra anticipo</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

const DURATIONS = [30, 45, 60, 75, 90, 105, 120, 150, 180]

/** Una sessione fatta ma non in calendario. */
export function ManualSessionDialog({ client, onOpenChange }: DialogProps & { client: Client }) {
  const { apply } = useData()
  const [date, setDate] = useState(toIsoDate(new Date()))
  const [time, setTime] = useState('15:00')
  const [duration, setDuration] = useState('60')
  const [note, setNote] = useState('')

  function submit(event: React.FormEvent) {
    event.preventDefault()
    const start = new Date(`${date}T${time}`)
    const session = {
      id: newId(),
      clientId: client.id,
      start: start.toISOString(),
      durationMinutes: Number(duration),
      ...(note.trim() && { note: note.trim() }),
    }
    if (apply((d) => addManualSession(d, session))) onOpenChange(false)
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Sessione a mano</DialogTitle>
            <DialogDescription>Per una sessione con {client.name} che non è in calendario.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-4">
            <div className="grid gap-2">
              <Label htmlFor="manual-date">Giorno</Label>
              <Input id="manual-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="manual-time">Ora</Label>
              <Input id="manual-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="manual-duration">Durata</Label>
              <Picker
                id="manual-duration"
                labelled
                title="Durata"
                value={duration}
                onValueChange={setDuration}
                choices={DURATIONS.map((m) => ({ value: String(m), label: formatDuration(m) }))}
                className="w-28"
              />
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="manual-note">Nota (facoltativa)</Label>
            <Input id="manual-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="es. recupero" />
          </div>
          <DialogFooter>
            <Button type="submit">Aggiungi</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Il promemoria di pagamento: testo pronto da copiare o condividere (dal telefono apre il
 * menu di condivisione, quindi anche WhatsApp). Si può modificare prima di mandarlo.
 * Le spunte scelgono cosa scrivere accanto a ogni sessione e restano salvate per la volta dopo.
 */
export function ReminderDialog({ summary, currency, onOpenChange }: DialogProps & { summary: ClientSummary; currency: string }) {
  const { data, apply } = useData()
  const [options, setOptions] = useState<ReminderOptions>(() => data.settings.reminder ?? DEFAULT_REMINDER)
  const [text, setText] = useState(() => reminderText(summary, currency, options))
  const canShare = typeof navigator.share === 'function'

  // Cambiare una spunta riscrive il testo: le modifiche a mano vanno fatte dopo aver scelto.
  function toggle(key: keyof ReminderOptions, on: boolean) {
    const next = { ...options, [key]: on }
    setOptions(next)
    setText(reminderText(summary, currency, next))
    apply((d) => updateSettings(d, { reminder: next }))
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      toast.success('Promemoria copiato')
      onOpenChange(false)
    } catch {
      toast.error('Non riesco a copiare: seleziona il testo e copialo a mano')
    }
  }

  async function share() {
    try {
      await navigator.share({ text })
      onOpenChange(false)
    } catch (e) {
      // Chiudere il menu di condivisione non è un errore.
      if (!(e instanceof DOMException && e.name === 'AbortError')) toast.error('Condivisione non riuscita')
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Promemoria per {summary.client.name}</DialogTitle>
          <DialogDescription>Il riepilogo delle sessioni da saldare. Modificalo come preferisci prima di mandarlo.</DialogDescription>
        </DialogHeader>
        <fieldset className="flex flex-wrap gap-x-5 gap-y-2">
          <legend className="sr-only">Per ogni sessione mostra</legend>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <Checkbox checked={options.duration} onCheckedChange={(on) => toggle('duration', on === true)} />
            Durata di ogni sessione
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <Checkbox checked={options.amount} onCheckedChange={(on) => toggle('amount', on === true)} />
            Costo di ogni sessione
          </label>
        </fieldset>
        <Label htmlFor="reminder-text" className="sr-only">
          Testo del promemoria
        </Label>
        <Textarea id="reminder-text" value={text} onChange={(e) => setText(e.target.value)} className="max-h-80 font-mono text-sm" />
        <DialogFooter>
          {canShare && (
            <Button variant="outline" onClick={share}>
              <Share2 /> Condividi
            </Button>
          )}
          <Button onClick={copy}>
            <Copy /> Copia
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Storico delle tariffe: ognuna vale dalla sua data fino alla successiva. */
export function RatesDialog({ client, onOpenChange }: DialogProps & { client: Client }) {
  const { data, apply } = useData()
  const [amount, setAmountText] = useState('')
  const [from, setFrom] = useState(toIsoDate(new Date()))
  const [error, setError] = useState<string>()

  function submit(event: React.FormEvent) {
    event.preventDefault()
    const cents = parseMoney(amount)
    if (cents === undefined) return setError('Scrivi la tariffa oraria in euro, es. 25')
    if (apply((d) => setRate(d, client.id, { from, centsPerHour: cents }))) {
      setAmountText('')
      setError(undefined)
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Tariffe di {client.name}</DialogTitle>
          <DialogDescription>
            Un aumento vale dalla sua data in poi: le sessioni precedenti mantengono la tariffa di allora.
          </DialogDescription>
        </DialogHeader>
        <ul className="divide-y rounded-lg border">
          {client.rates.length === 0 && <li className="p-3 text-sm text-muted-foreground">Nessuna tariffa.</li>}
          {client.rates.map((rate) => (
            <li key={rate.from} className="flex items-center gap-3 p-3 text-sm">
              <span className="flex-1">{rate.from === SINCE_ALWAYS ? 'Da sempre' : `Dal ${formatIsoDate(rate.from)}`}</span>
              <span className="font-medium tabular-nums">{formatMoney(rate.centsPerHour, data.currency)}/h</span>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Elimina tariffa"
                onClick={() => apply((d) => removeRate(d, client.id, rate.from))}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
        <form onSubmit={submit} className="grid gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="grid gap-2">
              <Label htmlFor="rate-amount">Nuova tariffa (€/h)</Label>
              <Input id="rate-amount" inputMode="decimal" value={amount} onChange={(e) => setAmountText(e.target.value)} className="w-28" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="rate-from">Valida dal</Label>
              <Input id="rate-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} required />
            </div>
            <Button type="submit" variant="outline">
              Aggiungi
            </Button>
          </div>
          <FormError message={error} />
        </form>
      </DialogContent>
    </Dialog>
  )
}
