import { coinPurseFromBronze } from '@orchard/sim';
import type { Offer, Reply } from '../../sim/src/living/shortage-contracts.js';

const verbs = {
  delivery: 'Deliver',
  gathering: 'Gather',
  manufacturing: 'Make',
  construction: 'Build',
};
const labels = {
  accept: 'Accept job',
  pickup: 'Collect cargo',
  complete: 'Hand over work',
  cancel: 'Cancel job',
  return: 'Return cargo',
};
export function contractDialogue(offer: Offer, name: (id: string) => string) {
  const coins = coinPurseFromBronze(BigInt(offer.budgetBronze));
  const fee = [
    coins.gold && coins.gold + ' gold',
    coins.silver && coins.silver + ' silver',
    coins.bronze && coins.bronze + ' bronze',
  ]
    .filter(Boolean)
    .join(' ');
  const work =
    verbs[offer.kind] +
    ' ' +
    offer.quantity +
    ' × ' +
    name(offer.item) +
    (offer.pickupSite ? ' from ' + name(offer.pickupSite) : '') +
    ' to ' +
    name(offer.destination);
  const terms =
    offer.status === 'returning'
      ? 'Return ' +
        offer.quantity +
        ' × ' +
        name(offer.item) +
        ' to ' +
        name(offer.destination) +
        ' for no pay.'
      : work +
        ' before tick ' +
        offer.deadlineTick +
        '. Earn ' +
        fee +
        ' and 1 reputation in ' +
        name(offer.town) +
        '.' +
        (offer.unlock
          ? ' Eligible workers can learn the ' + name(offer.unlock.id) + ' ' + offer.unlock.kind + '.'
          : '');
  return {
    issuer: offer.issuer,
    text: terms,
    replies: offer.actions.map((action) => ({
      label: labels[action],
      reply: { shortageId: offer.shortageId, revision: offer.revision, action },
    })),
  };
}

// Use a dedicated container alongside story choices. Re-render from the authoritative
// subscription on reconnect. The NPC and board send exactly the same versioned reply.
export function renderTownBoard(
  root: HTMLElement,
  offers: readonly Offer[],
  name: (id: string) => string,
  send: (reply: Reply) => Promise<void>,
  issuer?: string,
) {
  const rows = offers.filter((o) => !issuer || o.issuer === issuer);
  root.replaceChildren();
  if (!rows.length) root.textContent = 'No current requests.';
  for (const offer of rows) {
    const line = contractDialogue(offer, name);
    const section = document.createElement('section');
    const title = document.createElement('strong');
    title.textContent = [name(line.issuer), name(offer.business), offer.status].join(' · ');
    const text = document.createElement('p');
    text.textContent = line.text;
    const status = document.createElement('span');
    status.setAttribute('role', 'status');
    section.append(title, text);
    for (const choice of line.replies) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = choice.label;
      button.onclick = async () => {
        const buttons = section.querySelectorAll('button');
        buttons.forEach((b) => (b.disabled = true));
        status.textContent = 'Checking…';
        try {
          await send(choice.reply);
          status.textContent =
            choice.reply.action === 'complete' ? 'Thank you. Payment sent.' : 'Request updated.';
        } catch (error) {
          status.textContent = error instanceof Error ? error.message : 'Check the board again.';
          buttons.forEach((b) => (b.disabled = false));
        }
      };
      section.append(button);
    }
    section.append(status);
    root.append(section);
  }
}
