export type GuideTarget = { tab?: 'home' | 'statements' | 'pay' | 'ai' | 'profile'; grid?: string };

export type GuideStep = { key: string; title: string; body: string; target?: GuideTarget };

export const GUIDE_STEPS: GuideStep[] = [
  { key: 'home', title: 'Home dashboard', body: 'This is your cockpit. Net worth adds cash in hand, assets, received income and money owed to you, then subtracts expenses and money you owe. Tap any tile to jump straight in.', target: { tab: 'home' } },
  { key: 'statements', title: 'Statements', body: 'Every income, expense, person and asset in one running list. Share the whole statement as a PDF from here.', target: { tab: 'statements' } },
  { key: 'books', title: 'Books & notes', body: 'Open a book to keep typed notes, voice memos or photos - perfect for a daily ledger, ideas or records. Delete any single note with its trash button.', target: { grid: 'books' } },
  { key: 'expense', title: 'Expenses', body: 'Log a bill with amount, due date and category. Add a photo or voice note. Every expense lowers your net worth.', target: { grid: 'expense' } },
  { key: 'income', title: 'Income', body: 'Record salary, rent or any earning. Mark it received and it counts toward your net worth; expected income waits until it arrives.', target: { grid: 'income' } },
  { key: 'assets', title: 'Assets', body: 'Track gold, cash and property. Add weight for gold and I estimate the value. Asset values are included in net worth.', target: { grid: 'assets' } },
  { key: 'network', title: 'Network', body: 'The people you lend to or borrow from. Open a person to keep a running balance and history. Balances count in net worth as owed minus you owe.', target: { grid: 'network' } },
  { key: 'reminders', title: 'Reminders', body: 'Set a reminder for bills, EMIs and follow-ups - you get a notification right on time.', target: { grid: 'reminders' } },
  { key: 'documents', title: 'Documents', body: 'Keep IDs, bills and certificates here. Pick a photo or use Add by filename for any file. Tap an image for full screen, lock files to hide them, and use Save / open file for PDFs.', target: { grid: 'documents' } },
  { key: 'utility', title: 'Cash & charts', body: 'Your cash in hand, changed with Add or Deduct. Below it, a chart of the last 3 months of credit (income) and debit (expenses).', target: { grid: 'utility' } },
  { key: 'pay', title: 'Pay (UPI)', body: 'Add a wallet app once, then pay any amount in two taps. I detect the apps already on your phone.', target: { tab: 'pay' } },
  { key: 'ai', title: 'AI assistant', body: 'Ask me anything about your money in plain words - I answer using your own data. Add a Gemini key for more.', target: { tab: 'ai' } },
  { key: 'profile', title: 'Profile & Settings', body: 'Your account, lock, language, currency and exports live here. Tap Settings to fine-tune everything, and open Guide to rename me or change my look.', target: { tab: 'profile' } },
  { key: 'security', title: 'Security', body: 'Passcode, pattern lock, recovery code, API key and backup/restore. Open Profile, then Security.', target: { tab: 'profile' } },
  { key: 'templates', title: 'Templates', body: 'Invoice, message and reminder wording. Open Profile, then Templates.', target: { tab: 'profile' } },
];

export const GUIDE_TIPS: Record<string, { title: string; body: string }> = {
  'expense-add': { title: 'Adding an expense', body: 'Type the name and amount, pick a due date and category. Tap the camera to scan a bill, or the mic to say it out loud. It lowers net worth immediately.' },
  'income-add': { title: 'Adding income', body: 'Enter the source and amount. Choose whether it is already received or still expected - received income counts toward net worth, expected waits its turn.' },
  'reminder-add': { title: 'New reminder', body: 'Give it a short title, a date and an optional time. I will nudge you when it is due.' },
  book: { title: 'Inside a book', body: 'Add notes with the + button. You can type, attach a photo, or record your voice - it is all saved automatically. Remove one note with its trash button.' },
  person: { title: 'Person ledger', body: 'Add a transaction to change the balance: give money takes it down, take money brings it up. The history stays with the person, and balances count in net worth.' },
  settings: { title: 'Settings', body: 'Change currency, language, text size and lock. Scroll to GUIDE to rename me or switch my look.' },
  security: { title: 'Security', body: 'Turn passcode or pattern lock on, set a recovery code, manage your API key, and back up or restore your data. Everything is stored on this device.' },
  templates: { title: 'Templates', body: 'Customize your invoice, message and reminder wording and branding. Changes apply wherever that template is used.' },
  account: { title: 'Your account', body: 'Edit your details, see recent activity, or delete everything from here. Everything stays on this device.' },
  calculator: { title: 'Calculator', body: 'A quick calculator for everyday sums - handy while you are entering amounts.' },
  utility: { title: 'Cash & charts', body: 'See your cash in hand, add or deduct cash with the amount box, and check the last 3 months of credit and debit bars. Cash only changes when you add or deduct here.' },
  documents: { title: 'Documents', body: 'Pick a photo from the gallery or add any file by filename. Files are categorized automatically, images open full screen, and locked files stay hidden until you show them.' },
};

export function tipFor(context: string | null): { title: string; body: string } | null {
  if (!context) return null;
  const step = GUIDE_STEPS.find((s) => s.key === context);
  if (step) return { title: step.title, body: step.body };
  return GUIDE_TIPS[context] ?? null;
}

export function stepIndexFor(context: string | null): number {
  if (!context) return 0;
  const i = GUIDE_STEPS.findIndex((s) => s.key === context);
  return i < 0 ? 0 : i;
}

export const GUIDE_NUDGES: string[] = [
  'You can scan a bill with the camera when adding an expense - try it.',
  'Log income and mark it received so it counts in your net worth.',
  'Keep your IDs safe in Documents - I will store them for you.',
  'Set a Reminder for your next EMI so you never miss one.',
  'Got gold? Add it under Assets and track its value.',
  'Ask me anything about your money on the AI tab.',
  'Use Books for a daily ledger - typed or by voice.',
  'Tap Pay to send money in two taps with your saved apps.',
  'Check Utility for your cash in hand and the last 3 months credit/debit chart.',
];
