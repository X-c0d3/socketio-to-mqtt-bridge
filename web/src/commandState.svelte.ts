import { isTrunkCommand, type CarCommand } from '../../src/types/CarCommand';
import { bridge, sendCarCommand } from './bridge.svelte';
import { askConfirm } from './confirm.svelte';
import { t, type Phrase } from './i18n.svelte';

type Text = { question: Phrase; action: Phrase; note?: Phrase };
const TEXTS: Record<CarCommand, Text> = {
  wake_up: { question: 'Wake up the car?', action: 'Wake up' },
  charge_start: { question: 'Start charging?', action: 'Start charging' },
  charge_stop: { question: 'Stop charging?', action: 'Stop charging' },
  trunk_rear: { question: 'Open or close the trunk?', action: 'Send', note: 'An open trunk closes and a closed one opens; this page cannot tell which. Make sure nobody is near it.' },
  trunk_front: { question: 'Open the front trunk?', action: 'Open', note: 'It can only be closed by hand, at the car.' },
};
// For a trunk whose state is known.
const OPEN_TRUNK: Text = { question: 'Open the trunk?', action: 'Open', note: 'Make sure nobody is near it.' };
const CLOSE_TRUNK: Text = { question: 'Close the trunk?', action: 'Close', note: 'Make sure nobody is near it.' };
// TeslaMate needs a while to notice the change; until then a second press would only cost another command.
const FOLLOW_MS = 30000;
const TRUNK_MS = 5000; // the time it moves, when no state can arrive
const MESSAGE_MS = 8000;

// The answer is shown in the status line of the car view.
export const carCommand = $state({
  sending: null as CarCommand | null,
  sent: {} as Partial<Record<CarCommand, boolean>>,
  message: null as { text: string; bad: boolean } | null,
});
let messageTimer: ReturnType<typeof setTimeout> | undefined;

export const showMessage = (text: string, bad: boolean): void => {
  carCommand.message = { text, bad };
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => (carCommand.message = null), MESSAGE_MS);
};

// `isPossible` is asked again after the question, because the car may have changed while it was open.
export const pressCarCommand = async (command: CarCommand, isPossible: () => boolean, isOpen: boolean | null = null): Promise<void> => {
  const { question, action, note } = command !== 'trunk_rear' || isOpen === null ? TEXTS[command] : isOpen ? CLOSE_TRUNK : OPEN_TRUNK;
  const { used, limit } = bridge.status?.commands ?? { used: 0, limit: 0 };
  const confirmed = await askConfirm({
    title: t(question),
    text: [note ? t(note) : '', t('Sends a command to the real car. It counts toward the daily limit ({used} of {limit} used).', { used, limit })].filter(Boolean).join(' '),
    action: t(action),
  });
  if (!confirmed || carCommand.sending || !isPossible()) return;
  carCommand.sending = command;
  const error = await sendCarCommand(command);
  carCommand.sending = null;
  showMessage(error ?? t('Sent. Waiting for the car…'), !!error);
  if (error) return;
  carCommand.sent[command] = true;
  setTimeout(() => (carCommand.sent[command] = false), isTrunkCommand(command) && isOpen === null ? TRUNK_MS : FOLLOW_MS);
};
