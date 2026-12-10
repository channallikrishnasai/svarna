// Recording a karigar's return, shared by the Partner Console and the register page.
// Nothing is assumed: the issue starts unchosen, "part" or "last of the work" starts unchosen, and settling with a
// loss asks for confirmation that names the weight and percentage, because a settled issue takes no further returns.
import { esc } from '/ui.js';

const g = (mg) => (mg / 1000).toFixed(3) + ' g'; // same form as the console's tables
const day = (ts) => new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

// open: [{ k: karigar name, i: issue from karigarView }]
export const issueOptions = (open) =>
  `<option value="" selected disabled>Choose the issue…</option>` +
  open.map(({ k, i }) => `<option value="${i.id}" data-k="${esc(k)}" data-out="${i.openMg}" data-mg="${i.mg}">${esc(k)} · ${esc(g(i.mg))} issued ${esc(day(i.ts))} · ${esc(g(i.openMg))} out</option>`).join('');

export const kindChoices = (name) => `<fieldset class="ret-kind"><legend>This return is</legend>
  <label class="check"><input type="radio" name="${name}" value="part"> Part of the work: more is still to come back</label>
  <label class="check"><input type="radio" name="${name}" value="last"> The last of it: settle the issue, and whatever is still out counts as loss</label>
</fieldset>`;

const grams = (el) => (el.value.trim() === '' ? null : Math.round(Number(el.value) * 1000));

// Reads the form. Returns { payload, loss } or a { problem } to show; never guesses a missing choice.
export function readReturn({ select, finished, scrap, kindName, band }) {
  const o = select.selectedOptions[0];
  if (!o || !o.value) return { problem: 'Choose which issue this return is for.' };
  const mg = grams(finished), scrapMg = grams(scrap) ?? 0;
  if (!mg || mg < 1) return { problem: 'Enter the finished weight returned.' };
  const kind = document.querySelector(`input[name="${kindName}"]:checked`)?.value;
  if (!kind) return { problem: 'Say whether this is part of the work or the last of it.' };
  const out = Number(o.dataset.out), issued = Number(o.dataset.mg);
  if (mg + scrapMg > out) return { problem: `That is more than the ${g(out)} still out on this issue.` };
  const left = out - mg - scrapMg, settles = kind === 'last' || left === 0;
  const lossPct = issued ? Math.round((left * 10000) / issued) / 100 : 0; // what is still out when settled is the loss
  return {
    payload: { karigar: o.dataset.k, issue: Number(o.value), mg, scrapMg, settles },
    karigar: o.dataset.k, issued, left, settles, lossPct, above: settles && lossPct > band,
  };
}

// One line under the form, updated as the shop types, so the outcome is seen before it is recorded.
export function previewText(r) {
  if (r.problem) return '';
  if (!r.settles) return `${g(r.left)} will still be out with ${esc(r.karigar)}.`;
  if (!r.left) return 'Everything is back: the issue closes with no loss.';
  return `<span class="${r.above ? 'bad' : ''}">Settling records ${esc(g(r.left))} as loss (${r.lossPct}% of ${esc(g(r.issued))})${r.above ? ', above the band' : ''}.</span>`;
}

// Settling with a loss is final: ask, naming exactly what will be recorded.
export const confirmSettle = (r) => !r.settles || !r.left ||
  confirm(`Settle ${r.karigar}'s ${g(r.issued)} issue with ${g(r.left)} (${r.lossPct}%) counted as loss?\n\nA settled issue takes no further returns.`);
