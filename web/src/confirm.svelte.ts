export interface Question {
  title: string;
  text: string;
  action: string; // label of the confirming button
}

export const confirmation = $state({ question: null as Question | null });
let resolveAnswer: ((confirmed: boolean) => void) | null = null;

export const answer = (confirmed: boolean): void => {
  resolveAnswer?.(confirmed);
  resolveAnswer = null;
  confirmation.question = null;
};

// Shown by ConfirmDialog.svelte, in place of the browser's own confirm box.
export const askConfirm = (question: Question): Promise<boolean> => {
  answer(false);
  confirmation.question = question;
  return new Promise((resolve) => (resolveAnswer = resolve));
};
