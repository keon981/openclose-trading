import { PERIOD_INPUTS } from './strategy-indicator.ts';

const ACTIVE = 'tcw-active';
const [START_LABEL] = Object.values(PERIOD_INPUTS).map(({ label }) => label);
const DATE_FIELDS = Object.keys(PERIOD_INPUTS).length;

/**
 * Gives a strategy's backtest a tab of its own in its settings, as TradingView has "Properties". The
 * chart puts all the settings of an indicator on one: those from the period on are moved out of it,
 * each still the chart's own field. Returns what has the next settings to open start on the tab.
 */
export const addBacktestTab = (container: HTMLElement): (() => void) => {
  const section = document.createElement('div');
  section.className = 'tcw-settings-section';
  const tab = document.createElement('button');
  tab.className = 'tcw-modal-tab';
  tab.role = 'tab';
  tab.textContent = '回測';
  tab.type = 'button';
  let isNext = false;

  tab.addEventListener('click', () => {
    const inputsTab = tab.previousElementSibling as HTMLElement;
    inputsTab.click();
    inputsTab.classList.remove(ACTIVE);
  });

  /** Runs whenever the fields are drawn. */
  const arrange = (tabs: HTMLElement, body: HTMLElement): void => {
    if (section.isConnected) {
      return;
    }
    const inputsTab = tabs.firstElementChild as HTMLElement;
    const inputs = body.firstElementChild;
    const rows = [...(inputs?.children ?? [])];
    const start = rows.findIndex(({ textContent }) => textContent === START_LABEL);
    const hasBacktest = start >= 0;
    const isOpening = hasBacktest && !tab.isConnected;
    if (isOpening) {
      tabs.insertBefore(tab, inputsTab.nextSibling);
      inputsTab.classList.toggle(ACTIVE, !isNext);
      isNext = false;
    }
    // The chart marks its tab as that is picked, but not as it draws the fields again.
    const isShown = hasBacktest && !inputsTab.classList.contains(ACTIVE);
    tab.classList.toggle(ACTIVE, isShown);
    tab.ariaSelected = String(isShown);
    if (!hasBacktest) {
      return;
    }
    inputsTab.ariaSelected = String(!isShown);
    inputs?.toggleAttribute('hidden', isShown);
    section.toggleAttribute('hidden', !isShown);
    section.replaceChildren(...rows.slice(start));
    body.appendChild(section);
    const fields = [...section.querySelectorAll('input')];
    for (const field of fields.slice(0, DATE_FIELDS)) {
      field.type = 'date';
      // Years of four digits: the field then goes on to the month by itself.
      field.max = '9999-12-31';
    }
    if (isOpening && isShown) {
      fields[0].focus();
    }
  };

  // The chart makes the dialog as it is first opened, and keeps it.
  const finder = new MutationObserver(() => {
    const tabs = container.querySelector<HTMLElement>('.tcw-indi .tcw-modal-tabs');
    const body = container.querySelector<HTMLElement>('.tcw-indi .tcw-modal-body');
    if (tabs && body) {
      finder.disconnect();
      new MutationObserver(() => arrange(tabs, body)).observe(body, { childList: true });
      arrange(tabs, body);
    }
  });
  const root = container.querySelector('.tcw-root');
  if (root) {
    finder.observe(root, { childList: true });
  }

  return () => {
    isNext = true;
  };
};
