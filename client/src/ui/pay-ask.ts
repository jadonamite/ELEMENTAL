import './pay-ask.css';

let open: Promise<boolean> | null = null;

/**
 * Asks the player in the game whether to pay `amount` CHROMA from their purse. Enter or the Pay button says yes;
 * Escape or Keep it says no. One ask at a time: a second waits on the first's answer.
 */
export function askToPay(amount: number, doc: Document = document): Promise<boolean> {
  if (open) return open.then(() => askToPay(amount, doc));
  open = new Promise<boolean>((resolve) => {
    const panel = doc.createElement('div');
    panel.className = 'pay-ask';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', `Pay ${amount} CHROMA`);
    const title = doc.createElement('h3');
    title.textContent = `Pay ${amount} CHROMA?`;
    const note = doc.createElement('p');
    note.textContent = 'This comes from your purse.';
    const row = doc.createElement('div');
    row.className = 'pay-ask-row';
    const yes = doc.createElement('button');
    yes.type = 'button'; yes.className = 'primary'; yes.textContent = 'Pay'; yes.dataset.action = 'pay';
    const no = doc.createElement('button');
    no.type = 'button'; no.textContent = 'Keep it'; no.dataset.action = 'keep';
    row.append(yes, no);
    panel.append(title, note, row);
    const done = (answer: boolean) => {
      doc.removeEventListener('keydown', onKey, true);
      panel.remove();
      open = null;
      resolve(answer);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); done(true); }
    };
    yes.addEventListener('click', () => done(true));
    no.addEventListener('click', () => done(false));
    doc.addEventListener('keydown', onKey, true);
    doc.body.appendChild(panel);
    yes.focus();
  });
  return open;
}
