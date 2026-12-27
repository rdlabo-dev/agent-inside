import { tools as shared, context } from './shared.js';
import { tools as walkthrough } from './walkthrough.js';
import { tools as restaurant } from './tables.js';
import { tools as inventory } from './stock.js';
import { partySize } from './guests.js';

export const bookingRequest = 'Change my booking to four.';

const checkStock = { missingSku: true };
const walkthroughSteps = {
  'Check red': checkStock,
  'Use six': { needsStock: true, response: 'Six bottles would remain.' },
  Cases: { reasoning: true, response: 'Two cases of six cover the order.' },
  Preview: { name: 'estimate' },
  Reserve: { name: 'reserve' },
  Budget: { exhausted: true },
};

export function demoSession(demo, provider, run) {
  if (provider && demo === demos.walkthrough) throw Error('Scripted walkthrough only');
  let stockAnswer, pending;
  let changed = false;
  let saved = false;
  let busy = false;
  return {
    /** @returns {Promise<import('./src/trace').Trace | null>} */
    async ask(question, actionId = '') {
      if (provider) return run(question, {});
      if (busy || (actionId && actionId !== pending?.actionId)) return null;
      let call;
      if (pending) {
        const approved = question === 'Approve';
        if (question !== 'Decline' && !approved) return null;
        if (pending.booking && !actionId) return null;
        if (approved && !pending.booking) return null;
        call = { ...pending, approved, reprice: approved && !changed };
      } else {
        call = demo.parse(question);
        if (saved && call?.name === 'updateBooking') return null;
      }
      if (!call || (call.needsStock && !stockAnswer)) return null;
      busy = true;
      let trace;
      try {
        trace = await run(question, call.needsStock ? { ...call, stockAnswer } : call);
      } finally {
        busy = false;
      }
      if (call.reprice) changed = true;
      if (trace.booking) {
        saved = trace.actionStatus === 'completed';
        if (pending) trace.args = pending.args;
        const offer = trace.result?.changes;
        trace.booking.total = offer?.total.after ?? trace.booking.saved.total;
        if (offer) {
          trace.booking.previous = pending?.booking?.total;
          trace.booking.from = offer.guests.before;
          trace.booking.to = offer.guests.after;
          trace.answer =
            trace.booking.previous === undefined
              ? `Your booking will change from ${offer.guests.before} to ${offer.guests.after} guests.`
              : 'The price has changed since you reviewed this booking. Your booking is still unchanged.';
        }
      }
      pending =
        trace.finishReason === 'pending'
          ? { actionId: trace.actionId, name: call.name, args: trace.args, booking: trace.booking }
          : undefined;
      if (trace.finishReason === 'limit')
        trace.answer = call.exhausted ? 'Token budget exhausted.' : 'Request limit reached.';
      if (demo === demos.walkthrough && call.name === 'reserve' && trace.result?.changes) {
        const { before, after } = trace.result.changes.available;
        trace.answer = `Stock would change from ${before} to ${after} bottles. ${trace.result.summary} No action taken.`;
      }
      if (call.name === 'stock' && trace.result?.count !== undefined && trace.finishReason === 'completed')
        stockAnswer = trace.answer;
      return trace;
    },
  };
}

export const demos = {
  restaurant: {
    tools: restaurant,
    source: 'tables',
    question: 'A table for four tonight?',
    placeholder: 'Ask for a table for 4…',
    prompt: 'How many guests are joining us tonight?',
    hint: 'Try “4 guests”.',
    suggestions: ['2 guests', '5 guests', '8 guests'],
    icon: 'guests',
    parse(text) {
      if (text === bookingRequest) return { name: 'updateBooking', args: { guests: 4 } };
      const guests = partySize(text);
      return guests ? { name: this.source, args: { guests } } : null;
    },
    answer({ guests }, times) {
      return times.length
        ? 'For a party of ' + guests + ', we have tables available at ' + times.join(' or ') + ' tonight.'
        : 'No tables are available for ' + guests + ' tonight.';
    },
  },
  inventory: {
    tools: inventory,
    source: 'stock',
    question: 'How many bottles of red?',
    placeholder: 'Check red, blue or another SKU…',
    prompt: 'Which wine should I check?',
    hint: 'Try “red”, “blue” or “rosé” to check stock.',
    suggestions: ['Red', 'Blue', 'Rosé'],
    icon: 'wine',
    parse(text) {
      const match = /^(?:how many bottles of |check )?([a-z0-9é_-]+)(?: wine)?[?？.!]?$/i.exec(text.trim());
      return match && { name: this.source, args: { sku: match[1].toLowerCase().replace('é', 'e') } };
    },
    answer({ sku }, { count }) {
      const wine = sku === 'rose' ? 'rosé' : sku;
      return count ? 'There are ' + count + ' bottles of ' + wine + ' in stock.' : 'The ' + wine + ' is out of stock.';
    },
  },
  shared: {
    tools: shared,
    context,
    source: 'shared',
    question: 'Stock red',
    placeholder: 'Stock or shortage by SKU…',
    prompt: 'Check stock or the number missing from 20.',
    hint: 'Try “Stock red” or “Shortage blue”.',
    suggestions: ['Stock red', 'Shortage red', 'Shortage blue'],
    icon: 'wine',
    parse(text) {
      const m = /^(?:(stock|shortage) )?([a-z0-9_-]+)$/i.exec(text.trim());
      return m && { name: m[1]?.toLowerCase() ?? 'stock', args: { sku: m[2].toLowerCase() } };
    },
    answer(_, result) {
      return (
        result.sku +
        ('missing' in result ? ': ' + result.missing + ' more needed.' : ': ' + result.count + ' in stock.')
      );
    },
  },
  walkthrough: {
    tools: walkthrough,
    source: 'walkthrough',
    question: 'How many red bottles are in stock?',
    placeholder: 'Choose a step above…',
    prompt: 'Choose Check red to see the agent retry a lookup after omitting the SKU.',
    hint: 'Start with Check red, then choose Use six, Cases, Preview, Reserve or Budget.',
    suggestions: Object.keys(walkthroughSteps),
    icon: 'wine',
    parse(text) {
      const step =
        text === this.question ? checkStock : Object.hasOwn(walkthroughSteps, text) && walkthroughSteps[text];
      return step ? { name: 'stock', args: { sku: 'red' }, ...step } : null;
    },
    answer(_, result) {
      if ('available' in result)
        return 'Reserving one would leave ' + result.available + ' bottles. Nothing was saved.';
      return result.count + ' red bottles in stock.';
    },
  },
};
