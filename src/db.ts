import { CapacitorSQLite, SQLiteConnection, SQLiteDBConnection } from '@capacitor-community/sqlite';
import type { Persisted, Tx } from './App';

const DB_NAME = 'ledgeentry_db';
const DB_VERSION = 1;

const KNOWN_CUR = ['INR','USD','EUR','GBP','JPY','AED','AUD','CAD','CHF','CNY','SGD','SAR','QAR','KWD','BHD','OMR','PKR','BDT','LKR','NPR','MYR','IDR','THB','PHP','KRW','ZAR','NGN','EGP','TRY','BRL','MXN','RUB','NZD','HKD'];
const LEGACY_CUR: Record<string, string> = { '\u20B9': 'INR', '$': 'USD', '\u20AC': 'EUR', '\u00A3': 'GBP', '\u00A5': 'JPY', 'AED': 'AED', 'AED ': 'AED' };
function normalizeCurrency(v: unknown): string {
  const s = String(v ?? '');
  if (KNOWN_CUR.includes(s)) return s;
  return LEGACY_CUR[s] ?? 'INR';
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  avatar TEXT NOT NULL DEFAULT '',
  pin TEXT NOT NULL DEFAULT '',
  pattern TEXT NOT NULL DEFAULT '',
  acct TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL DEFAULT '',
  user TEXT NOT NULL DEFAULT '',
  dob TEXT NOT NULL DEFAULT '',
  gender TEXT NOT NULL DEFAULT '',
  onboarded INTEGER NOT NULL DEFAULT 0,
  recovery_code TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS prefs (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  dark_mode INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'INR',
  language TEXT NOT NULL DEFAULT 'English',
  text_size TEXT NOT NULL DEFAULT 'medium',
  password_lock INTEGER NOT NULL DEFAULT 0,
  face_lock INTEGER NOT NULL DEFAULT 0,
  notif_push INTEGER NOT NULL DEFAULT 1,
  notif_whatsapp INTEGER NOT NULL DEFAULT 0,
  notif_sms INTEGER NOT NULL DEFAULT 0,
  notif_email INTEGER NOT NULL DEFAULT 1,
  ai_provider TEXT NOT NULL DEFAULT 'local',
  gemini_key TEXT NOT NULL DEFAULT '',
  guide_on INTEGER NOT NULL DEFAULT 1,
  guide_name TEXT NOT NULL DEFAULT 'Sam',
  guide_style TEXT NOT NULL DEFAULT 'sage',
  guide_pos TEXT NOT NULL DEFAULT '',
  tpl_invoice_biz TEXT NOT NULL DEFAULT '',
  tpl_invoice_note TEXT NOT NULL DEFAULT '',
  tpl_invoice_terms TEXT NOT NULL DEFAULT '',
  tpl_message_body TEXT NOT NULL DEFAULT '',
  tpl_reminder_body TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  balance REAL NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  amount REAL NOT NULL,
  due TEXT,
  cat TEXT NOT NULL DEFAULT 'Other',
  recurring TEXT NOT NULL DEFAULT '',
  subsc INTEGER NOT NULL DEFAULT 0,
  img TEXT NOT NULL DEFAULT '',
  audio TEXT NOT NULL DEFAULT '',
  paid INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS loans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  total REAL NOT NULL DEFAULT 0,
  paid REAL NOT NULL DEFAULT 0,
  per_month REAL NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS incomes (
   id INTEGER PRIMARY KEY AUTOINCREMENT,
   source TEXT NOT NULL,
   amount REAL NOT NULL,
   cycle TEXT NOT NULL DEFAULT 'Monthly',
   expected TEXT NOT NULL DEFAULT '',
   status TEXT NOT NULL DEFAULT 'received',
   img TEXT NOT NULL DEFAULT '',
   audio TEXT NOT NULL DEFAULT '',
   subsc INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS people (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  tag TEXT NOT NULL DEFAULT '',
  balance REAL NOT NULL DEFAULT 0,
  phone TEXT NOT NULL DEFAULT '',
  rel TEXT NOT NULL DEFAULT '',
  img TEXT NOT NULL DEFAULT '',
  txs TEXT NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS assets (
   id INTEGER PRIMARY KEY AUTOINCREMENT,
   cat TEXT NOT NULL DEFAULT 'Gold',
   name TEXT NOT NULL,
   value REAL NOT NULL DEFAULT 0,
   weight TEXT NOT NULL DEFAULT '',
   img TEXT NOT NULL DEFAULT '',
   details TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS reminders (
   id INTEGER PRIMARY KEY AUTOINCREMENT,
   title TEXT NOT NULL,
   date TEXT NOT NULL DEFAULT '',
   note TEXT NOT NULL DEFAULT '',
   time TEXT NOT NULL DEFAULT '',
   repeat TEXT NOT NULL DEFAULT 'none'
);
CREATE TABLE IF NOT EXISTS books (
   id INTEGER PRIMARY KEY AUTOINCREMENT,
   name TEXT NOT NULL,
   color TEXT NOT NULL DEFAULT '',
   emoji TEXT NOT NULL DEFAULT '',
   kind TEXT NOT NULL DEFAULT 'book'
);
CREATE TABLE IF NOT EXISTS notes (
   id INTEGER PRIMARY KEY AUTOINCREMENT,
   book_id INTEGER NOT NULL,
   text TEXT NOT NULL,
   audio INTEGER NOT NULL DEFAULT 0,
   url TEXT NOT NULL DEFAULT '',
   dur TEXT NOT NULL DEFAULT '',
   img TEXT NOT NULL DEFAULT '',
   date TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  cat TEXT NOT NULL,
  date TEXT NOT NULL,
  img TEXT NOT NULL DEFAULT '',
  private INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS ai_msgs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL,
  text TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS pay_apps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  upi TEXT NOT NULL DEFAULT '',
  number TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#6C7CE0',
  pkg TEXT NOT NULL DEFAULT ''
);
`;

function bool(v: unknown): boolean {
  return v === 1 || v === true;
}


let conn: SQLiteDBConnection | null = null;
let saveQ: Promise<void> = Promise.resolve();

export function saveAll(p: Persisted): Promise<void> {
  const run = saveQ.then(() => saveAllNow(p));
  saveQ = run.catch(() => { /* keep the chain alive */ });
  return run;
}

async function getConn(): Promise<SQLiteDBConnection> {
  if (conn) return conn;
  const sqlite = new SQLiteConnection(CapacitorSQLite);
  try {
    await sqlite.checkConnectionsConsistency();
  } catch {
    /* fresh database - nothing to clean */
  }
  try {
    const existing = await sqlite.isConnection(DB_NAME, false);
    if (existing.result) {
      try {
        conn = await sqlite.retrieveConnection(DB_NAME, false);
      } catch {
        conn = await sqlite.createConnection(DB_NAME, false, 'no-encryption', DB_VERSION, false);
      }
    } else {
      conn = await sqlite.createConnection(DB_NAME, false, 'no-encryption', DB_VERSION, false);
    }
  } catch {
    // Fallback: try create directly
    conn = await sqlite.createConnection(DB_NAME, false, 'no-encryption', DB_VERSION, false);
  }
  if (!conn) throw new Error('Failed to create database connection');
  await conn.open();
  await conn.execute(SCHEMA);
  try {
    await conn.execute("ALTER TABLE prefs ADD COLUMN ai_provider TEXT NOT NULL DEFAULT 'local'");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE prefs ADD COLUMN gemini_key TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE prefs ADD COLUMN guide_on INTEGER NOT NULL DEFAULT 1");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE prefs ADD COLUMN guide_name TEXT NOT NULL DEFAULT 'Sam'");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE prefs ADD COLUMN guide_style TEXT NOT NULL DEFAULT 'sage'");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE prefs ADD COLUMN guide_pos TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE profile ADD COLUMN phone TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE profile ADD COLUMN avatar TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
try {
    await conn.execute("ALTER TABLE profile ADD COLUMN pattern TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE profile ADD COLUMN acct TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE profile ADD COLUMN created TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE profile ADD COLUMN user TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE profile ADD COLUMN dob TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE profile ADD COLUMN gender TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE profile ADD COLUMN recovery_code TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }

  try {
    await conn.execute("ALTER TABLE pay_apps ADD COLUMN pkg TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE reminders ADD COLUMN time TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE reminders ADD COLUMN repeat TEXT NOT NULL DEFAULT 'none'");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE prefs ADD COLUMN tpl_invoice_biz TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE prefs ADD COLUMN tpl_invoice_note TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE prefs ADD COLUMN tpl_invoice_terms TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE prefs ADD COLUMN tpl_message_body TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE prefs ADD COLUMN tpl_reminder_body TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE assets ADD COLUMN weight TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE assets ADD COLUMN img TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE assets ADD COLUMN details TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE people ADD COLUMN phone TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE people ADD COLUMN rel TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE people ADD COLUMN img TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE people ADD COLUMN txs TEXT NOT NULL DEFAULT '[]'");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE expenses ADD COLUMN cat TEXT NOT NULL DEFAULT 'Other'");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE expenses ADD COLUMN recurring TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE expenses ADD COLUMN subsc INTEGER NOT NULL DEFAULT 0");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE expenses ADD COLUMN img TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE expenses ADD COLUMN audio TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE expenses ADD COLUMN paid INTEGER NOT NULL DEFAULT 1");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE incomes ADD COLUMN expected TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE incomes ADD COLUMN status TEXT NOT NULL DEFAULT 'received'");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE incomes ADD COLUMN img TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE incomes ADD COLUMN audio TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE incomes ADD COLUMN subsc INTEGER NOT NULL DEFAULT 0");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE documents ADD COLUMN img TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE documents ADD COLUMN private INTEGER NOT NULL DEFAULT 0");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE books ADD COLUMN color TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE books ADD COLUMN emoji TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE notes ADD COLUMN url TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE notes ADD COLUMN dur TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE notes ADD COLUMN img TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE notes ADD COLUMN date TEXT NOT NULL DEFAULT ''");
  } catch { /* column already exists */ }
  try {
    await conn.execute("ALTER TABLE books ADD COLUMN kind TEXT NOT NULL DEFAULT 'book'");
  } catch { /* column already exists */ }
  return conn;
}

export function dbDefaults(): Persisted {
  return {
    profile: { name: '', user: '', email: '', phone: '', dob: '', gender: '', avatar: '', pin: '', pattern: '', acct: '', created: '', onboarded: false, recoveryCode: '' },
    prefs: {
      darkMode: false, currency: 'INR', language: 'English', textSize: 'medium',
      passwordLock: false, faceLock: false,
      aiProvider: 'local' as const, geminiApiKey: '', notif: { push: true, whatsapp: false, sms: false, email: true },
      templates: {
        invoiceBiz: '', invoiceNote: '', invoiceTerms: '',
        messageBody: 'Hi {name}, about our balance of {amount}. When would be a good time to settle?',
        reminderBody: 'Hi {name}, this is a gentle reminder about the {amount} pending with me. Could you please settle it soon? Thank you!',
      },
      guideOn: true, guideName: 'Sam', guideStyle: 'sage', guidePos: '',
    },
wallet: 0,
    chatBooks: [],
    reminders: [],
    assets: [],
    people: [],
    expenses: [],
    incomes: [],
    loans: [],
    documents: [],
    payApps: [],
    aiMsgs: [{ role: 'ai', text: "Hi! Ask me anything about your finances." }],
    audit: [],
  };
}

export async function openDb(): Promise<void> {
  // Drop any stale cached connection so a retry can reopen from scratch
  if (conn) {
    try { await conn.close(); } catch { /* ignore */ }
    conn = null;
  }
  await getConn();
}

export async function loadAll(): Promise<Persisted> {
  let d!: SQLiteDBConnection;
  try { d = await getConn(); }
  catch { conn = null; d = await getConn(); }
  try { await d.query('SELECT 1'); }
  catch { conn = null; d = await getConn(); }
  const out = dbDefaults();

  const prof = await d.query('SELECT * FROM profile WHERE id = 1');
  if (prof.values && prof.values.length) {
    const r = prof.values[0] as Record<string, unknown>;
    out.profile = {
      name: String(r.name ?? ''),
      email: String(r.email ?? ''),
      phone: String(r.phone ?? ''),
      avatar: String(r.avatar ?? ''),
      pin: String(r.pin ?? ''),
      pattern: String(r.pattern ?? ''),
      acct: String(r.acct ?? ''),
      created: String(r.created ?? ''),
      user: String(r.user ?? ''),
      dob: String(r.dob ?? ''),
      gender: String(r.gender ?? ''),
      onboarded: bool(r.onboarded),
      recoveryCode: String((r as any).recovery_code ?? (r as any).recoveryCode ?? ''),
    };
  }

  const pf = await d.query('SELECT * FROM prefs WHERE id = 1');
  if (pf.values && pf.values.length) {
    const r = pf.values[0] as Record<string, unknown>;
    out.prefs = {
      darkMode: bool(r.dark_mode), currency: normalizeCurrency(r.currency),
      language: String(r.language ?? 'English'), textSize: (String(r.text_size ?? 'medium') as 'small' | 'medium' | 'large'),
      passwordLock: bool(r.password_lock), faceLock: bool(r.face_lock),
      aiProvider: (String(r.ai_provider ?? 'local') as 'local' | 'gemini'), geminiApiKey: String(r.gemini_key ?? ''), notif: { push: bool(r.notif_push), whatsapp: bool(r.notif_whatsapp), sms: bool(r.notif_sms), email: bool(r.notif_email) },
      templates: {
        invoiceBiz: String(r.tpl_invoice_biz ?? ''), invoiceNote: String(r.tpl_invoice_note ?? ''), invoiceTerms: String(r.tpl_invoice_terms ?? ''),
        messageBody: String(r.tpl_message_body ?? '') || 'Hi {name}, about our balance of {amount}. When would be a good time to settle?',
        reminderBody: String(r.tpl_reminder_body ?? '') || 'Hi {name}, this is a gentle reminder about the {amount} pending with me. Could you please settle it soon? Thank you!',
      },
      guideOn: bool(r.guide_on), guideName: String(r.guide_name ?? 'Sam'), guideStyle: String(r.guide_style ?? 'sage'), guidePos: String(r.guide_pos ?? ''),
    };
  }

  const meta = await d.query('SELECT * FROM meta WHERE id = 1');
  if (meta.values && meta.values.length) {
    out.wallet = Number((meta.values[0] as Record<string, unknown>).balance ?? 0);
  }

const expenses = await d.query('SELECT * FROM expenses ORDER BY id');
  out.expenses = (expenses.values ?? []).map((r) => {
    const x = r as Record<string, unknown>;
    return {
      id: Number(x.id), name: String(x.name), amount: Number(x.amount),
      ...(x.due ? { due: String(x.due) } : {}),
      ...(String(x.cat ?? '') ? { cat: String(x.cat) } : {}),
      ...(String(x.recurring ?? '') ? { recurring: String(x.recurring) } : {}),
      ...(bool(x.subsc) ? { subsc: true } : {}),
      ...(String(x.img ?? '') ? { img: String(x.img) } : {}),
      ...(String(x.audio ?? '') ? { audio: String(x.audio) } : {}),
      ...(bool(x.paid) ? { paid: true } : { paid: false }),
    };
  });

  const loans = await d.query('SELECT * FROM loans ORDER BY id');
  out.loans = (loans.values ?? []).map((r) => {
    const x = r as Record<string, unknown>;
    return { id: Number(x.id), name: String(x.name), total: Number(x.total ?? 0), paid: Number(x.paid ?? 0), perMonth: Number(x.per_month ?? 0) };
  });

const incomes = await d.query('SELECT * FROM incomes ORDER BY id');
  out.incomes = (incomes.values ?? []).map((r) => {
    const x = r as Record<string, unknown>;
    return {
      id: Number(x.id), source: String(x.source), amount: Number(x.amount), cycle: String(x.cycle ?? 'Monthly'),
      ...(String(x.expected ?? '') ? { expected: String(x.expected) } : {}),
      ...(String(x.status ?? 'received') ? { status: String(x.status) as 'expected' | 'received' } : {}),
      ...(String(x.img ?? '') ? { img: String(x.img) } : {}),
      ...(String(x.audio ?? '') ? { audio: String(x.audio) } : {}),
      ...(bool(x.subsc) ? { subsc: true } : {}),
    };
  });

  const people = await d.query('SELECT * FROM people ORDER BY id');
  out.people = (people.values ?? []).map((r) => {
    const x = r as Record<string, unknown>;
    let txs: unknown[] = [];
    try { const parsed = JSON.parse(String(x.txs ?? '[]')); if (Array.isArray(parsed)) txs = parsed; } catch { txs = []; }
    return {
      id: Number(x.id), name: String(x.name), tag: String(x.tag ?? ''), balance: Number(x.balance ?? 0),
      ...(String(x.phone ?? '') ? { phone: String(x.phone) } : {}),
      ...(String(x.rel ?? '') ? { rel: String(x.rel) } : {}),
      ...(String(x.img ?? '') ? { img: String(x.img) } : {}),
      txs: txs as Tx[],
    };
  });

  const assets = await d.query('SELECT * FROM assets ORDER BY id');
  out.assets = (assets.values ?? []).map((r) => {
    const x = r as Record<string, unknown>;
return {
      id: Number(x.id), cat: String(x.cat ?? 'Gold'), name: String(x.name), value: Number(x.value ?? 0),
       ...(String(x.weight ?? '') ? { weight: String(x.weight) } : {}),
       ...(String(x.img ?? '') ? { img: String(x.img) } : {}),
       ...(String(x.details ?? '') ? { details: String(x.details) } : {}),
     };

  });

const reminders = await d.query('SELECT * FROM reminders ORDER BY id');
  out.reminders = (reminders.values ?? []).map((r) => {
    const x = r as Record<string, unknown>;
    return { id: Number(x.id), title: String(x.title), date: String(x.date ?? ''), note: String(x.note ?? ''), ...(String(x.time ?? '') ? { time: String(x.time) } : {}), ...(String(x.repeat ?? '') && String(x.repeat) !== 'none' ? { repeat: String(x.repeat) as 'daily' | 'weekly' | 'monthly' } : {}) };
  });

  const books = await d.query('SELECT * FROM books ORDER BY id');
  const notes = await d.query('SELECT * FROM notes ORDER BY id');
  const bookRows = (books.values ?? []) as Record<string, unknown>[];
  const noteRows = (notes.values ?? []) as Record<string, unknown>[];
out.chatBooks = bookRows.map((b) => ({
    id: Number(b.id),
    name: String(b.name),
    ...(String(b.color ?? '') ? { color: String(b.color) } : {}),
    ...(String(b.emoji ?? '') ? { emoji: String(b.emoji) } : {}),
  ...(String(b.kind ?? '') && String(b.kind) !== 'book' ? { kind: String(b.kind) as 'book' | 'diary' } : {}),
    notes: noteRows.filter((n) => Number(n.book_id) === Number(b.id)).map((n) => ({
      text: String(n.text),
      ...(bool(n.audio) ? { audio: true } : {}),
      ...(String(n.url ?? '') ? { url: String(n.url) } : {}),
      ...(String(n.dur ?? '') ? { dur: String(n.dur) } : {}),
      ...(String(n.img ?? '') ? { img: String(n.img) } : {}),
      ...(String(n.date ?? '') ? { date: String(n.date) } : {}),
    })),
  }));

const documents = await d.query('SELECT * FROM documents ORDER BY id');
  out.documents = (documents.values ?? []).map((r) => {
    const x = r as Record<string, unknown>;
    return {
      id: Number(x.id), name: String(x.name), cat: String(x.cat), date: String(x.date),
      ...(String(x.img ?? '') ? { img: String(x.img) } : {}),
      ...(bool(x.private) ? { private: true } : {}),
    };
  });

const ai = await d.query('SELECT * FROM ai_msgs ORDER BY id');
  out.aiMsgs = (ai.values ?? []).map((r) => {
    const x = r as Record<string, unknown>;
    return { role: String(x.role) === 'me' ? 'me' : 'ai', text: String(x.text) };
  });

  const pay = await d.query('SELECT * FROM pay_apps ORDER BY id');
  out.payApps = (pay.values ?? []).map((r) => {
    const x = r as Record<string, unknown>;
    return { id: Number(x.id), name: String(x.name), upi: String(x.upi ?? ''), number: String(x.number ?? ''), color: String(x.color ?? '#6C7CE0'), ...(String(x.pkg ?? '') ? { pkg: String(x.pkg) } : {}) };
  });

  const audit = await d.query('SELECT * FROM audit ORDER BY id DESC LIMIT 300');
  out.audit = (audit.values ?? []).map((r) => {
    const x = r as Record<string, unknown>;
    return { id: Number(x.id), ts: String(x.ts ?? ''), text: String(x.text ?? '') };
  });

  // Keep all records; deduping by content (excluding id) previously dropped legitimate duplicates.

  return out;
}

async function saveAllNow(p: Persisted): Promise<void> {
  let d!: SQLiteDBConnection;
  try {
    d = await getConn();
  } catch {
    conn = null;
    d = await getConn();
  }
  // verify the connection is alive; reopen if stale
  try {
    await d.query('SELECT 1');
  } catch {
    try { await d.close(); } catch { /* ignore */ }
    conn = null;
    d = await getConn();
  }
  for (const t of ['pay_apps', 'loans', 'expenses', 'incomes', 'people', 'assets', 'reminders', 'notes', 'books', 'documents', 'ai_msgs', 'profile', 'prefs', 'meta', 'audit']) {
    await d.execute(`DELETE FROM ${t}`);
  }

  await d.run(
'INSERT OR REPLACE INTO profile (id, name, email, phone, avatar, pin, pattern, acct, created, user, dob, gender, onboarded, recovery_code) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [p.profile.name, p.profile.email, p.profile.phone, p.profile.avatar, p.profile.pin, p.profile.pattern, p.profile.acct, p.profile.created, p.profile.user, p.profile.dob, p.profile.gender, p.profile.onboarded ? 1 : 0, (p.profile as any).recoveryCode ?? ''],
  );
  await d.run(
    'INSERT OR REPLACE INTO prefs (id, dark_mode, currency, language, text_size, password_lock, face_lock, notif_push, notif_whatsapp, notif_sms, notif_email, ai_provider, gemini_key, guide_on, guide_name, guide_style, guide_pos, tpl_invoice_biz, tpl_invoice_note, tpl_invoice_terms, tpl_message_body, tpl_reminder_body) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      p.prefs.darkMode ? 1 : 0, p.prefs.currency, p.prefs.language, p.prefs.textSize,
      p.prefs.passwordLock ? 1 : 0, p.prefs.faceLock ? 1 : 0,
      p.prefs.notif.push ? 1 : 0, p.prefs.notif.whatsapp ? 1 : 0,
      p.prefs.notif.sms ? 1 : 0, p.prefs.notif.email ? 1 : 0,
      p.prefs.aiProvider, p.prefs.geminiApiKey,
      p.prefs.guideOn ? 1 : 0, p.prefs.guideName, p.prefs.guideStyle, p.prefs.guidePos,
      p.prefs.templates.invoiceBiz, p.prefs.templates.invoiceNote, p.prefs.templates.invoiceTerms,
      p.prefs.templates.messageBody, p.prefs.templates.reminderBody,
    ],
  );
  await d.run('INSERT OR REPLACE INTO meta (id, balance) VALUES (1, ?)', [p.wallet]);

  const pa = 'INSERT INTO pay_apps (name, upi, number, color, pkg) VALUES (?, ?, ?, ?, ?)';
  for (const x of p.payApps) await d.run(pa, [x.name, x.upi ?? '', x.number ?? '', x.color ?? '#6C7CE0', x.pkg ?? '']);

const ex = 'INSERT INTO expenses (name, amount, due, cat, recurring, subsc, img, audio, paid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)';
  for (const e of p.expenses) await d.run(ex, [e.name, e.amount, e.due ?? null, e.cat ?? 'Other', e.recurring ?? '', e.subsc ? 1 : 0, e.img ?? '', e.audio ?? '', e.paid === false ? 0 : 1]);

  const ln = 'INSERT INTO loans (name, total, paid, per_month) VALUES (?, ?, ?, ?)';
  for (const l of p.loans) await d.run(ln, [l.name, l.total, l.paid, l.perMonth]);

const ic = 'INSERT INTO incomes (source, amount, cycle, expected, status, img, audio, subsc) VALUES (?, ?, ?, ?, ?, ?, ?, ?)';
  for (const i of p.incomes) await d.run(ic, [i.source, i.amount, i.cycle, i.expected ?? '', i.status ?? 'received', i.img ?? '', i.audio ?? '', i.subsc ? 1 : 0]);

const pp = 'INSERT INTO people (name, tag, balance, phone, rel, img, txs) VALUES (?, ?, ?, ?, ?, ?, ?)';
  for (const x of p.people) await d.run(pp, [x.name, x.tag, x.balance, x.phone ?? '', x.rel ?? '', x.img ?? '', JSON.stringify(x.txs ?? [])]);

const as = 'INSERT INTO assets (cat, name, value, weight, img, details) VALUES (?, ?, ?, ?, ?, ?)';
  for (const a of p.assets) await d.run(as, [a.cat, a.name, a.value, a.weight ?? '', a.img ?? '', a.details ?? '']);

const rm = 'INSERT INTO reminders (title, date, note, time, repeat) VALUES (?, ?, ?, ?, ?)';
  for (const r of p.reminders) await d.run(rm, [r.title, r.date, r.note, r.time ?? '', r.repeat ?? 'none']);

const bk = 'INSERT INTO books (name, color, emoji, kind) VALUES (?, ?, ?, ?)';
  const nt = 'INSERT INTO notes (book_id, text, audio, url, dur, img, date) VALUES (?, ?, ?, ?, ?, ?, ?)';
  for (const b of p.chatBooks) {
    const res = await d.run(bk, [b.name, b.color ?? '', b.emoji ?? '', b.kind ?? 'book']);
    const bookId = Number(res.changes?.lastId ?? 0);
    for (const n of b.notes) await d.run(nt, [bookId, n.text, n.audio ? 1 : 0, n.url ?? '', n.dur ?? '', n.img ?? '', n.date ?? '']);
  }

const doc = 'INSERT INTO documents (name, cat, date, img, private) VALUES (?, ?, ?, ?, ?)';
  for (const x of p.documents) await d.run(doc, [x.name, x.cat, x.date, x.img ?? '', x.private ? 1 : 0]);

  const ai = 'INSERT INTO ai_msgs (role, text) VALUES (?, ?)';
  for (const m of p.aiMsgs) await d.run(ai, [m.role, m.text]);

  const au = 'INSERT INTO audit (ts, text) VALUES (?, ?)';
  for (const e of p.audit) await d.run(au, [e.ts ?? '', e.text ?? '']);
}

export async function wipeAll(): Promise<void> {
  const d = await getConn();
  for (const t of ['ai_msgs', 'documents', 'pay_apps', 'loans', 'notes', 'books', 'reminders', 'assets', 'people', 'incomes', 'expenses', 'profile', 'prefs', 'meta', 'audit']) {
    await d.execute(`DELETE FROM ${t}`);
  }
}






