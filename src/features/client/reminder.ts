import type { ClientSummary } from '@/core/ledger'
import type { ReminderOptions } from '@/core/model'
import { formatMoney } from '@/core/money'
import { formatDuration } from '@/core/session'

// Senza anno: nel promemoria le date sono sempre recenti, e il testo resta corto.
const day = new Intl.DateTimeFormat('it-IT', { weekday: 'short', day: '2-digit', month: '2-digit' })

/**
 * Il messaggio da mandare al cliente con le sessioni da saldare. È solo una base: l'utente
 * lo modifica prima di copiarlo o condividerlo.
 */
export const DEFAULT_REMINDER: ReminderOptions = { duration: true, amount: true }

export function reminderText(
  summary: ClientSummary,
  currency: string,
  options: ReminderOptions = DEFAULT_REMINDER,
  word = { one: 'lezione', many: 'lezioni' },
): string {
  const { due, dueMinutes, dueCents, creditCents, netCents } = summary
  const lines = due.map((s) => {
    const parts = [day.format(s.start)]
    if (options.duration) parts.push(formatDuration(s.durationMinutes))
    if (options.amount && s.amountCents !== undefined) parts.push(formatMoney(s.amountCents, currency))
    return `- ${parts.join(' · ')}`
  })
  const count = `${due.length} ${due.length === 1 ? word.one : word.many}`
  return [
    `Ciao! Ti mando il riepilogo delle ${word.many} ancora da saldare:`,
    '',
    ...lines,
    '',
    `Totale: ${count}, ${formatDuration(dueMinutes)}, ${formatMoney(dueCents, currency)}.`,
    ...(creditCents > 0
      ? [`Hai già anticipato ${formatMoney(Math.min(creditCents, dueCents), currency)}: restano ${formatMoney(netCents, currency)}.`]
      : []),
    'Grazie!',
  ]
    .join('\n')
    .replace(/ /g, ' ')
}
