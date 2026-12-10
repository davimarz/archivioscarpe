'use strict';
/*
 * Verifica il collegamento Publisher API (transazioni) e aggrega ordini e
 * commissioni. In CLI stampa SOLO l'esito del collegamento: importi e conteggi
 * finanziari non vanno nei log di un repository pubblico. I dati reali per
 * periodo restano nell'admin, letti dalla funzione Supabase protetta da login.
 *
 * Uso: node riepilogo-transazioni-awin.cjs [--giorni 30]
 * Env: AWIN_API_TOKEN, AWIN_PUBLISHER_ID (3150312)
 */
const PUBLISHER = process.env.AWIN_PUBLISHER_ID || '3150312';

function summarizeTransactions(rows) {
  const byStatus = {};
  const commissions = {};
  let orders = 0;
  for (const row of rows) {
    const status = String(row.commissionStatus || 'other').toLowerCase();
    byStatus[status] = (byStatus[status] ?? 0) + 1;
    if (/^(sale|mobile sale|mobile app purchase)$/i.test(String(row.type || '')) && status !== 'deleted') orders++;
    const currency = row.commissionAmount?.currency;
    const amount = row.commissionAmount?.amount;
    if (/^[A-Z]{3}$/.test(currency || '') && Number.isFinite(amount)) {
      commissions[currency] ??= { approved: 0, pending: 0, declined: 0, other: 0 };
      commissions[currency][['approved', 'pending', 'declined'].includes(status) ? status : 'other'] += amount;
    }
  }
  return { transactions: rows.length, orders, byStatus, commissions };
}

async function fetchTransactions(token, days) {
  const end = new Date();
  const start = new Date(end.getTime() - days * 86400000);
  const rows = new Map();
  for (let from = start; from < end;) {
    const to = new Date(Math.min(end.getTime(), from.getTime() + 30 * 86400000 - 1000));
    const url = new URL('https://api.awin.com/publishers/' + PUBLISHER + '/transactions/');
    url.search = new URLSearchParams({
      startDate: from.toISOString().slice(0, 19),
      endDate: to.toISOString().slice(0, 19),
      timezone: 'UTC', dateType: 'transaction',
    }).toString();
    let response;
    for (let attempt = 1; attempt <= 3; attempt++) {
      response = await fetch(url, {
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
        redirect: 'error', signal: AbortSignal.timeout(60000),
      });
      if (response.status !== 429 && response.status < 500) break;
      if (attempt < 3) await new Promise(resolve => setTimeout(resolve, attempt * 5000));
    }
    if (response.status === 401 || response.status === 403) {
      const error = new Error('transazioni Awin: token rifiutato (HTTP ' + response.status + '). Controlla AWIN_API_TOKEN (scadenza 2027-03-10).');
      error.code = 'AWIN_AUTH';
      throw error;
    }
    if (!response.ok) throw new Error('transazioni Awin: HTTP ' + response.status);
    const batch = await response.json().catch(() => null);
    if (!Array.isArray(batch)) throw new Error('transazioni Awin: risposta non riconosciuta');
    for (const row of batch) if (row?.id != null) rows.set(String(row.id), row);
    from = new Date(to.getTime() + 1000);
  }
  return [...rows.values()];
}

async function main() {
  const token = process.env.AWIN_API_TOKEN;
  if (!token) throw new Error('Segreto AWIN_API_TOKEN mancante');
  const daysArg = process.argv.indexOf('--giorni');
  const days = daysArg >= 0 ? Number(process.argv[daysArg + 1]) : 30;
  if (!Number.isInteger(days) || days < 1 || days > 367) throw new Error('--giorni deve essere tra 1 e 367');
  const rows = await fetchTransactions(token, days);
  summarizeTransactions(rows); // valida la forma dei dati senza stamparli
  console.log('Transazioni Awin: collegamento OK (ultimi ' + days + ' giorni interrogati). ' +
    'Ordini e commissioni si vedono nell\'amministrazione, non nei log pubblici.');
}

if (require.main === module) {
  main().catch(error => { console.error('Verifica transazioni interrotta: ' + error.message); process.exitCode = 1; });
}

module.exports = { summarizeTransactions };
