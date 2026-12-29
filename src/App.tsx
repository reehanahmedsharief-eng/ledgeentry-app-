import { useState, useRef, useEffect } from 'react';
import type { ChangeEvent, Dispatch, MouseEvent, ReactNode, SetStateAction, TouchEvent } from 'react';
import { openDb, loadAll, saveAll, wipeAll, dbDefaults } from './db';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';

import { GuideAvatarView, FloatingGuide, GUIDE_STYLES, guideStyle } from './GuideAvatar';
import type { GuidePos } from './GuideAvatar';
import { tipFor, GUIDE_NUDGES } from './guideContent';
import { GuidePanel } from './GuidePanel';
import { LeLogo } from './LeLogo';
import {
  Moon, MoreVertical, Home, Sparkles, User, FileText, BookOpen, Bell, Gem, Users,
  TrendingDown, TrendingUp, Calculator, ChevronRight, ChevronLeft, Plus, Minus,
  Mic, Camera, Trash2, Fingerprint, Download, MessageSquare, Send, Check, AlertTriangle,
  Wallet, DollarSign, Globe, Type, History, ShieldCheck, ArrowUpRight,
  ArrowDownRight, ImagePlus, FileSpreadsheet, Volume2, Mail, Smartphone, Settings,
  HelpCircle, Loader2, KeyRound, Delete, ArrowRight, FileDown, Grid3x3, Pencil, Upload, StopCircle,
  Search, Lock, Eye, EyeOff, FolderSync, Calendar, X, UserCircle,
} from 'lucide-react';

/* ================= NATIVE AUDIO RECORDER ================= */
interface AudioRecorderPlugin {
  start: () => Promise<{ started: boolean }>;
  stop: () => Promise<{ dataUrl: string; lengthMs: number }>;
}
const AudioRecorder = registerPlugin<AudioRecorderPlugin>('AudioRecorder');

/* ================= NATIVE PAYMENT APP OPENER ================= */
interface PayOpenPlugin {
  open: (opts: { url: string; pkg?: string }) => Promise<{ opened: boolean }>;
  installed: () => Promise<{ apps: { name: string; pkg: string }[]; probe?: number; known?: number }>;
}
const PayOpen = registerPlugin<PayOpenPlugin>('PayOpen');

/* ================= NATIVE PDF SHARE ================= */
interface SharePdfPlugin {
  share: (opts: { dataUrl: string; filename: string; text: string; mime?: string }) => Promise<{ shared: boolean; error?: string }>;
  save: (opts: { dataUrl: string; filename: string; mime?: string }) => Promise<{ saved: boolean; path?: string; error?: string }>;
}
const SharePdf = registerPlugin<SharePdfPlugin>('SharePdf');

/* ================= NATIVE REMINDER NOTIFICATIONS ================= */
interface NotifState {
  granted: boolean;
  permission?: boolean;
  enabled?: boolean;
  channel?: boolean;
  reason?: string;
  shown?: boolean;
  scheduled?: boolean;
}
interface ReminderNotifierPlugin {
  schedule: (opts: { id: string; title: string; note: string; date: string; time: string; repeat?: string }) => Promise<NotifState>;
  cancel: (opts: { id: string }) => Promise<{ cancelled: boolean }>;
  cancelAll?: (opts: Record<string, never>) => Promise<{ cancelled: boolean }>;
  requestPermission?: (opts: Record<string, never>) => Promise<NotifState>;
  checkPermission?: (opts: Record<string, never>) => Promise<NotifState>;
  notify?: (opts: { title: string; note?: string }) => Promise<NotifState>;
  openAppSettings?: (opts: Record<string, never>) => Promise<{ opened: boolean }>;
  setGuideState?: (opts: { enabled: boolean; name: string; tips: string }) => Promise<{ ok: boolean }>;
}
const ReminderNotifier = registerPlugin<ReminderNotifierPlugin>('ReminderNotifier');

let pushEnabled = true;
function setPushEnabled(v: boolean) {
  pushEnabled = v;
  if (!v) ReminderNotifier.cancelAll?.({}).catch(() => {});
}
function notifReasonText(reason?: string): string {
  if (reason === 'permission') return 'Allow notifications for LedgeEntry in Settings';
  if (reason === 'disabled') return 'Notifications are turned off for LedgeEntry - turn them on in Settings';
  if (reason === 'channel') return 'The Reminders channel is off - turn it on in Settings';
  return 'Notifications are not working - check them in Settings';
}
async function requestNotifPermission(): Promise<boolean> {
  if (Capacitor.getPlatform() !== 'android') return true;
  const p = ReminderNotifier.requestPermission?.({});
  if (!p) return false;
  try { return (await p)?.granted === true; } catch { return false; }
}
async function checkNotifPermission(): Promise<boolean> {
  if (Capacitor.getPlatform() !== 'android') return true;
  const p = ReminderNotifier.checkPermission?.({});
  if (!p) return false;
  try { return (await p)?.granted === true; } catch { return false; }
}
async function openNotifSettings(): Promise<boolean> {
  if (Capacitor.getPlatform() !== 'android') return false;
  const p = ReminderNotifier.openAppSettings?.({});
  if (!p) return false;
  try { return (await p).opened === true; } catch { return false; }
}
/** Ask for permission and actually verify the notification was posted. */
async function sendTestNotification(title: string, note?: string): Promise<{ ok: boolean; reason?: string }> {
  if (Capacitor.getPlatform() !== 'android') {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      try {
        if (Notification.permission === 'denied') return { ok: false, reason: 'permission' };
        const p = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
        if (p !== 'granted') return { ok: false, reason: 'permission' };
        new Notification(title, { body: note || '' });
        return { ok: true };
      } catch { return { ok: false, reason: 'error' }; }
    }
    return { ok: false, reason: 'unsupported' };
  }
  let granted = await checkNotifPermission();
  if (!granted) granted = await requestNotifPermission();
  if (!granted) return { ok: false, reason: 'permission' };
  try {
    const r = await ReminderNotifier.notify?.({ title, note: note || '' });
    if (r?.shown === true) return { ok: true };
    return { ok: false, reason: r?.reason || 'unknown' };
  } catch { return { ok: false, reason: 'error' }; }
}
function pushSystemNotify(title: string, note?: string) {
  if (Capacitor.getPlatform() === 'android') {
    ReminderNotifier.notify?.({ title, note: note || '' }).catch(() => {});
  } else if (typeof window !== 'undefined' && 'Notification' in window) {
    try {
      if (Notification.permission === 'granted') new Notification(title, { body: note || '' });
      else if (Notification.permission !== 'denied') Notification.requestPermission().then((p) => { if (p === 'granted') new Notification(title, { body: note || '' }); }).catch(() => {});
    } catch {}
  }
}


async function devSchedule(r: Reminder) {
  if (Capacitor.getPlatform() !== 'android') return;
  if (!pushEnabled) return;
  try {
    await requestNotifPermission();
  } catch {}
  ReminderNotifier.schedule({ id: String(r.id), title: r.title, note: r.note || '', date: r.date, time: r.time || '09:00', repeat: r.repeat || 'none' }).catch(() => {});
}
function devCancel(id: number) {
  if (Capacitor.getPlatform() !== 'android') return;
  ReminderNotifier.cancel({ id: String(id) }).catch(() => {});
}

/* ================= NATIVE SMS / COMMUNICATION ================= */
interface CommsPlugin {
  sms: (opts: { phone: string; body: string }) => Promise<{ opened: boolean }>;
}
const Comms = registerPlugin<CommsPlugin>('Comms');

/* ================= THEME ================= */
const light = {
  bg: '#E4E9F2', text: '#2B3245', sub: '#6B7280', accent: '#6C7CE0', accentText: '#FFFFFF',
  gold: '#B4884D', shadowD: '#B7BECB', shadowL: '#FFFFFF', danger: '#D9506A', success: '#2F9E72',
};
const dark = {
  bg: '#1E2430', text: '#ECEFF7', sub: '#8D9AB0', accent: '#8B98F0', accentText: '#12141C',
  gold: '#D9B679', shadowD: '#14181F', shadowL: '#2A3140', danger: '#E88598', success: '#6FC79A',
};

/* ================= LANG STRINGS ================= */
type LangKey = 'greeting' | 'home' | 'statements' | 'ai' | 'profile' | 'networth' | 'owed' | 'owe';
type Lang = Record<LangKey, string>;
const STRINGS: Record<string, Lang> = {
  English: { greeting: 'Hello', home: 'Home', statements: 'Statements', ai: 'AI', profile: 'Profile', networth: 'Net worth', owed: 'Owed to you', owe: 'You owe' },
  Hindi: { greeting: 'à¤¨à¤®à¤¸à¥à¤¤à¥‡', home: 'à¤¹à¥‹à¤®', statements: 'à¤µà¤¿à¤µà¤°à¤£', ai: 'à¤à¤†à¤ˆ', profile: 'à¤ªà¥à¤°à¥‹à¤«à¤¼à¤¾à¤‡à¤²', networth: 'à¤•à¥à¤² à¤¸à¤‚à¤ªà¤¤à¥à¤¤à¤¿', owed: 'à¤†à¤ªà¤•à¥‹ à¤®à¤¿à¤²à¤¨à¤¾ à¤¹à¥ˆ', owe: 'à¤†à¤ªà¤•à¥‹ à¤¦à¥‡à¤¨à¤¾ à¤¹à¥ˆ' },
  Kannada: { greeting: 'à²¨à²®à²¸à³à²•à²¾à²°', home: 'à²®à³à²–à²ªà³à²Ÿ', statements: 'à²¹à³‡à²³à²¿à²•à³†à²—à²³à³', ai: 'à²Žà²', profile: 'à²ªà³à²°à³Šà²«à³ˆà²²à³', networth: 'à²¨à²¿à²µà³à²µà²³ à²®à³Œà²²à³à²¯', owed: 'à²¨à²¿à²®à²—à³† à²¸à²¿à²—à²¬à³‡à²•à²¿à²¦à³†', owe: 'à²¨à³€à²µà³ à²•à³Šà²¡à²¬à³‡à²•à²¿à²¦à³†' },
  Tamil: { greeting: 'à®µà®£à®•à¯à®•à®®à¯', home: 'à®®à¯à®•à®ªà¯à®ªà¯', statements: 'à®…à®±à®¿à®•à¯à®•à¯ˆà®•à®³à¯', ai: 'à®à®', profile: 'à®šà¯à®¯à®µà®¿à®µà®°à®®à¯', networth: 'à®¨à®¿à®•à®° à®®à®¤à®¿à®ªà¯à®ªà¯', owed: 'à®‰à®™à¯à®•à®³à¯à®•à¯à®•à¯ à®•à®¿à®Ÿà¯ˆà®•à¯à®• à®µà¯‡à®£à¯à®Ÿà®¿à®¯à®¤à¯', owe: 'à®¨à¯€à®™à¯à®•à®³à¯ à®¤à®° à®µà¯‡à®£à¯à®Ÿà®¿à®¯à®¤à¯' },
  Telugu: { greeting: 'à°¨à°®à°¸à±à°•à°¾à°°à°‚', home: 'à°¹à±‹à°®à±', statements: 'à°¸à±à°Ÿà±‡à°Ÿà±â€Œà°®à±†à°‚à°Ÿà±à°²à±', ai: 'à°à°', profile: 'à°ªà±à°°à±Šà°«à±ˆà°²à±', networth: 'à°¨à°¿à°•à°° à°µà°¿à°²à±à°µ', owed: 'à°®à±€à°•à± à°°à°¾à°µà°¾à°²à±à°¸à°¿à°¨à°¦à°¿', owe: 'à°®à±€à°°à± à°‡à°µà±à°µà°¾à°²à±à°¸à°¿à°¨à°¦à°¿' },
  Marathi: { greeting: 'à¤¨à¤®à¤¸à¥à¤•à¤¾à¤°', home: 'à¤®à¥à¤–à¥à¤¯à¤ªà¥ƒà¤·à¥à¤ ', statements: 'à¤µà¤¿à¤µà¤°à¤£à¤ªà¤¤à¥à¤°à¥‡', ai: 'à¤à¤†à¤¯', profile: 'à¤ªà¥à¤°à¥‹à¤«à¤¾à¤‡à¤²', networth: 'à¤à¤•à¥‚à¤£ à¤¸à¤‚à¤ªà¤¤à¥à¤¤à¥€', owed: 'à¤¤à¥à¤®à¥à¤¹à¤¾à¤²à¤¾ à¤®à¤¿à¤³à¤¾à¤¯à¤šà¥‡ à¤†à¤¹à¥‡', owe: 'à¤¤à¥à¤®à¥à¤¹à¤¾à¤²à¤¾ à¤¦à¥à¤¯à¤¾à¤¯à¤šà¥‡ à¤†à¤¹à¥‡' },
  Bengali: { greeting: 'à¦¨à¦®à¦¸à§à¦•à¦¾à¦°', home: 'à¦¹à§‹à¦®', statements: 'à¦¬à¦¿à¦¬à¦°à¦£à§€', ai: 'à¦à¦†à¦‡', profile: 'à¦ªà§à¦°à§‹à¦«à¦¾à¦‡à¦²', networth: 'à¦¨à¦¿à¦Ÿ à¦¸à¦®à§à¦ªà¦¦', owed: 'à¦†à¦ªà¦¨à¦¾à¦° à¦ªà¦¾à¦“à¦¨à¦¾', owe: 'à¦†à¦ªà¦¨à¦¾à¦° à¦¦à¦¿à¦¤à§‡ à¦¹à¦¬à§‡' },
  Gujarati: { greeting: 'àª¨àª®àª¸à«àª¤à«‡', home: 'àª¹à«‹àª®', statements: 'àª¸à«àªŸà«‡àªŸàª®à«‡àª¨à«àªŸ', ai: 'àªàª†àªˆ', profile: 'àªªà«àª°à«‹àª«àª¾àª‡àª²', networth: 'àªšà«‹àª–à«àª–à«€ àª¸àª‚àªªàª¤à«àª¤àª¿', owed: 'àª¤àª®àª¨à«‡ àª®àª³àªµàª¾àª¨à«àª‚', owe: 'àª¤àª®àª¾àª°à«‡ àª†àªªàªµàª¾àª¨à«àª‚' },
  Punjabi: { greeting: 'à¨¸à¨¤ à¨¸à©à¨°à©€ à¨…à¨•à¨¾à¨²', home: 'à¨¹à©‹à¨®', statements: 'à¨¬à¨¿à¨†à¨¨', ai: 'à¨à¨†à¨ˆ', profile: 'à¨ªà©à¨°à©‹à¨«à¨¾à¨ˆà¨²', networth: 'à¨¸à¨¼à©à©±à¨§ à¨®à©à©±à¨²', owed: 'à¨¤à©à¨¹à¨¾à¨¨à©‚à©° à¨®à¨¿à¨²à¨£à¨¾ à¨¹à©ˆ', owe: 'à¨¤à©à¨¹à¨¾à¨¨à©‚à©° à¨¦à©‡à¨£à¨¾ à¨¹à©ˆ' },
  Urdu: { greeting: 'Ø§Ù„Ø³Ù„Ø§Ù… Ø¹Ù„ÛŒÚ©Ù…', home: 'ÛÙˆÙ…', statements: 'Ø¨ÛŒØ§Ù†Ø§Øª', ai: 'Ø§Û’ Ø¢Ø¦ÛŒ', profile: 'Ù¾Ø±ÙˆÙØ§Ø¦Ù„', networth: 'Ø®Ø§Ù„Øµ Ø§Ø«Ø§Ø«Û', owed: 'Ø¢Ù¾ Ú©Ùˆ Ù…Ù„Ù†Ø§ ÛÛ’', owe: 'Ø¢Ù¾ Ú©Ùˆ Ø¯ÛŒÙ†Ø§ ÛÛ’' },
  Malayalam: { greeting: 'à´¨à´®à´¸àµà´•à´¾à´°à´‚', home: 'à´¹àµ‹à´‚', statements: 'à´ªàµà´°à´¸àµà´¤à´¾à´µà´¨à´•àµ¾', ai: 'à´Žà´', profile: 'à´ªàµà´°àµŠà´«àµˆàµ½', networth: 'à´…à´±àµà´± à´®àµ‚à´²àµà´¯à´‚', owed: 'à´¨à´¿à´™àµà´™àµ¾à´•àµà´•àµ à´²à´­à´¿à´•àµà´•à´¾à´¨àµà´³àµà´³à´¤àµ', owe: 'à´¨à´¿à´™àµà´™àµ¾ à´¨àµ½à´•à´¾à´¨àµà´³àµà´³à´¤àµ' },
  Spanish: { greeting: 'Hola', home: 'Inicio', statements: 'Estados', ai: 'IA', profile: 'Perfil', networth: 'Patrimonio neto', owed: 'Te deben', owe: 'Debes' },
  French: { greeting: 'Bonjour', home: 'Accueil', statements: 'RelevÃ©s', ai: 'IA', profile: 'Profil', networth: 'Valeur nette', owed: 'On vous doit', owe: 'Vous devez' },
  German: { greeting: 'Hallo', home: 'Start', statements: 'AuszÃ¼ge', ai: 'KI', profile: 'Profil', networth: 'NettovermÃ¶gen', owed: 'Ihnen geschuldet', owe: 'Sie schulden' },
  Italian: { greeting: 'Ciao', home: 'Home', statements: 'Estratti', ai: 'IA', profile: 'Profilo', networth: 'Patrimonio netto', owed: 'Ti devono', owe: 'Devi' },
  Portuguese: { greeting: 'OlÃ¡', home: 'InÃ­cio', statements: 'Extratos', ai: 'IA', profile: 'Perfil', networth: 'PatrimÃ´nio lÃ­quido', owed: 'A receber', owe: 'VocÃª deve' },
  Russian: { greeting: 'Ð—Ð´Ñ€Ð°Ð²ÑÑ‚Ð²ÑƒÐ¹Ñ‚Ðµ', home: 'Ð“Ð»Ð°Ð²Ð½Ð°Ñ', statements: 'ÐžÑ‚Ñ‡Ñ‘Ñ‚Ñ‹', ai: 'Ð˜Ð˜', profile: 'ÐŸÑ€Ð¾Ñ„Ð¸Ð»ÑŒ', networth: 'Ð§Ð¸ÑÑ‚Ð°Ñ ÑÑ‚Ð¾Ð¸Ð¼Ð¾ÑÑ‚ÑŒ', owed: 'Ð’Ð°Ð¼ Ð´Ð¾Ð»Ð¶Ð½Ñ‹', owe: 'Ð’Ñ‹ Ð´Ð¾Ð»Ð¶Ð½Ñ‹' },
  Arabic: { greeting: 'Ù…Ø±Ø­Ø¨Ø§', home: 'Ø§Ù„Ø±Ø¦ÙŠØ³ÙŠØ©', statements: 'Ø§Ù„ÙƒØ´ÙˆÙØ§Øª', ai: 'Ø§Ù„Ø°ÙƒØ§Ø¡ Ø§Ù„Ø§ØµØ·Ù†Ø§Ø¹ÙŠ', profile: 'Ø§Ù„Ù…Ù„Ù Ø§Ù„Ø´Ø®ØµÙŠ', networth: 'ØµØ§ÙÙŠ Ø§Ù„Ø«Ø±ÙˆØ©', owed: 'Ù„Ùƒ', owe: 'Ø¹Ù„ÙŠÙƒ' },
  Chinese: { greeting: 'ä½ å¥½', home: 'é¦–é¡µ', statements: 'æŠ¥è¡¨', ai: 'äººå·¥æ™ºèƒ½', profile: 'ä¸ªäººèµ„æ–™', networth: 'å‡€èµ„äº§', owed: 'åº”æ”¶', owe: 'åº”ä»˜' },
  Japanese: { greeting: 'ã“ã‚“ã«ã¡ã¯', home: 'ãƒ›ãƒ¼ãƒ ', statements: 'æ˜Žç´°', ai: 'AI', profile: 'ãƒ—ãƒ­ãƒ•ã‚£ãƒ¼ãƒ«', networth: 'ç´”è³‡ç”£', owed: 'å—ã‘å–ã‚Š', owe: 'æ”¯æ‰•ã„' },
  Korean: { greeting: 'ì•ˆë…•í•˜ì„¸ìš”', home: 'í™ˆ', statements: 'ëª…ì„¸ì„œ', ai: 'AI', profile: 'í”„ë¡œí•„', networth: 'ìˆœìžì‚°', owed: 'ë°›ì„ ëˆ', owe: 'ì¤„ ëˆ' },
  Dutch: { greeting: 'Hallo', home: 'Home', statements: 'Overzichten', ai: 'AI', profile: 'Profiel', networth: 'Nettovermogen', owed: 'Je krijgt nog', owe: 'Je bent verschuldigd' },
  Turkish: { greeting: 'Merhaba', home: 'Ana Sayfa', statements: 'Ekstreler', ai: 'YZ', profile: 'Profil', networth: 'Net deÄŸer', owed: 'Alacak', owe: 'BorÃ§' },
  Indonesian: { greeting: 'Halo', home: 'Beranda', statements: 'Laporan', ai: 'AI', profile: 'Profil', networth: 'Kekayaan bersih', owed: 'Piutang', owe: 'Utang' },
  Thai: { greeting: 'à¸ªà¸§à¸±à¸ªà¸”à¸µ', home: 'à¸«à¸™à¹‰à¸²à¹à¸£à¸', statements: 'à¸£à¸²à¸¢à¸‡à¸²à¸™', ai: 'à¹€à¸­à¹„à¸­', profile: 'à¹‚à¸›à¸£à¹„à¸Ÿà¸¥à¹Œ', networth: 'à¸¡à¸¹à¸¥à¸„à¹ˆà¸²à¸ªà¸¸à¸—à¸˜à¸´', owed: 'à¸„à¹‰à¸²à¸‡à¸£à¸±à¸š', owe: 'à¸„à¹‰à¸²à¸‡à¸ˆà¹ˆà¸²à¸¢' },
  Vietnamese: { greeting: 'Xin chÃ o', home: 'Trang chá»§', statements: 'Sao kÃª', ai: 'AI', profile: 'Há»“ sÆ¡', networth: 'GiÃ¡ trá»‹ rÃ²ng', owed: 'ÄÆ°á»£c ná»£', owe: 'Báº¡n ná»£' },
  Filipino: { greeting: 'Kumusta', home: 'Home', statements: 'Pahayag', ai: 'AI', profile: 'Profile', networth: 'Netong halaga', owed: 'Utang sa iyo', owe: 'Utang mo' },
  Swahili: { greeting: 'Habari', home: 'Nyumbani', statements: 'Taarifa', ai: 'AI', profile: 'Wasifu', networth: 'Thamani halisi', owed: 'Wanakudai', owe: 'Unadaiwa' },
  Persian: { greeting: 'Ø³Ù„Ø§Ù…', home: 'Ø®Ø§Ù†Ù‡', statements: 'ØµÙˆØ±ØªØ­Ø³Ø§Ø¨â€ŒÙ‡Ø§', ai: 'Ù‡ÙˆØ´ Ù…ØµÙ†ÙˆØ¹ÛŒ', profile: 'Ù¾Ø±ÙˆÙØ§ÛŒÙ„', networth: 'Ø¯Ø§Ø±Ø§ÛŒÛŒ Ø®Ø§Ù„Øµ', owed: 'Ø·Ù„Ø¨ Ø´Ù…Ø§', owe: 'Ø¨Ø¯Ù‡ÛŒ Ø´Ù…Ø§' },
  Polish: { greeting: 'CzeÅ›Ä‡', home: 'Dom', statements: 'WyciÄ…gi', ai: 'AI', profile: 'Profil', networth: 'WartoÅ›Ä‡ netto', owed: 'NaleÅ¼ne Tobie', owe: 'JesteÅ› winien' },
};
const GREETS: Record<string, string[]> = {
  English: ['Good morning', 'Good afternoon', 'Good evening', 'Good night'],
  Spanish: ['Buenos dÃ­as', 'Buenas tardes', 'Buenas noches', 'Buenas noches'],
  French: ['Bonjour', 'Bon aprÃ¨s-midi', 'Bonsoir', 'Bonne nuit'],
  German: ['Guten Morgen', 'Guten Tag', 'Guten Abend', 'Gute Nacht'],
  Italian: ['Buongiorno', 'Buon pomeriggio', 'Buonasera', 'Buonanotte'],
  Portuguese: ['Bom dia', 'Boa tarde', 'Boa noite', 'Boa noite'],
  Dutch: ['Goedemorgen', 'Goedemiddag', 'Goedenavond', 'Goedenacht'],
  Russian: ['Ð”Ð¾Ð±Ñ€Ð¾Ðµ ÑƒÑ‚Ñ€Ð¾', 'Ð”Ð¾Ð±Ñ€Ñ‹Ð¹ Ð´ÐµÐ½ÑŒ', 'Ð”Ð¾Ð±Ñ€Ñ‹Ð¹ Ð²ÐµÑ‡ÐµÑ€', 'Ð”Ð¾Ð±Ñ€Ð¾Ð¹ Ð½Ð¾Ñ‡Ð¸'],
  Turkish: ['GÃ¼naydÄ±n', 'Ä°yi gÃ¼nler', 'Ä°yi akÅŸamlar', 'Ä°yi geceler'],
  Polish: ['DzieÅ„ dobry', 'DzieÅ„ dobry', 'Dobry wieczÃ³r', 'Dobranoc'],
  Hindi: ['à¤¸à¥à¤ªà¥à¤°à¤­à¤¾à¤¤', 'à¤¨à¤®à¤¸à¥à¤•à¤¾à¤°', 'à¤¶à¥à¤­ à¤¸à¤‚à¤§à¥à¤¯à¤¾', 'à¤¶à¥à¤­ à¤°à¤¾à¤¤à¥à¤°à¤¿'],
  Kannada: ['à²¶à³à²­à³‹à²¦à²¯', 'à²¨à²®à²¸à³à²•à²¾à²°', 'à²¶à³à²­ à²¸à²‚à²œà³†', 'à²¶à³à²­ à²°à²¾à²¤à³à²°à²¿'],
  Tamil: ['à®•à®¾à®²à¯ˆ à®µà®£à®•à¯à®•à®®à¯', 'à®®à®¤à®¿à®¯ à®µà®£à®•à¯à®•à®®à¯', 'à®®à®¾à®²à¯ˆ à®µà®£à®•à¯à®•à®®à¯', 'à®‡à®©à®¿à®¯ à®‡à®°à®µà¯'],
  Telugu: ['à°¶à±à°­à±‹à°¦à°¯à°‚', 'à°¨à°®à°¸à±à°•à°¾à°°à°‚', 'à°¶à±à°­ à°¸à°¾à°¯à°‚à°¤à±à°°à°‚', 'à°¶à±à°­ à°°à°¾à°¤à±à°°à°¿'],
  Marathi: ['à¤¶à¥à¤­ à¤ªà¥à¤°à¤­à¤¾à¤¤', 'à¤¨à¤®à¤¸à¥à¤•à¤¾à¤°', 'à¤¶à¥à¤­ à¤¸à¤‚à¤§à¥à¤¯à¤¾à¤•à¤¾à¤³', 'à¤¶à¥à¤­ à¤°à¤¾à¤¤à¥à¤°à¥€'],
  Bengali: ['à¦¸à§à¦ªà§à¦°à¦­à¦¾à¦¤', 'à¦¶à§à¦­ à¦…à¦ªà¦°à¦¾à¦¹à§à¦¨', 'à¦¶à§à¦­ à¦¸à¦¨à§à¦§à§à¦¯à¦¾', 'à¦¶à§à¦­ à¦°à¦¾à¦¤à§à¦°à¦¿'],
  Gujarati: ['àª¸à«àªªà«àª°àª­àª¾àª¤', 'àª¶à«àª­ àª¬àªªà«‹àª°', 'àª¶à«àª­ àª¸àª¾àª‚àªœ', 'àª¶à«àª­ àª°àª¾àª¤à«àª°àª¿'],
  Punjabi: ['à¨¸à¨¼à©à¨­ à¨¸à¨µà©‡à¨°', 'à¨¸à¨¼à©à¨­ à¨¦à©à¨ªà¨¹à¨¿à¨°', 'à¨¸à¨¼à©à¨­ à¨¸à¨¼à¨¾à¨®', 'à¨¸à¨¼à©à¨­ à¨°à¨¾à¨¤'],
  Urdu: ['ØµØ¨Ø­ Ø¨Ø®ÛŒØ±', 'Ø§Ù„Ø³Ù„Ø§Ù… Ø¹Ù„ÛŒÚ©Ù…', 'Ø´Ø¨ Ø¨Ø®ÛŒØ±', 'Ø´Ø¨ Ø¨Ø®ÛŒØ±'],
  Malayalam: ['à´¸àµà´ªàµà´°à´­à´¾à´¤à´‚', 'à´¨à´®à´¸àµà´•à´¾à´°à´‚', 'à´¶àµà´­ à´¸à´¾à´¯à´¾à´¹àµà´¨à´‚', 'à´¶àµà´­ à´°à´¾à´¤àµà´°à´¿'],
  Arabic: ['ØµØ¨Ø§Ø­ Ø§Ù„Ø®ÙŠØ±', 'Ù…Ø³Ø§Ø¡ Ø§Ù„Ø®ÙŠØ±', 'Ù…Ø³Ø§Ø¡ Ø§Ù„Ø®ÙŠØ±', 'ØªØµØ¨Ø­ Ø¹Ù„Ù‰ Ø®ÙŠØ±'],
  Chinese: ['æ—©ä¸Šå¥½', 'ä¸‹åˆå¥½', 'æ™šä¸Šå¥½', 'æ™šå®‰'],
  Japanese: ['ãŠã¯ã‚ˆã†', 'ã“ã‚“ã«ã¡ã¯', 'ã“ã‚“ã°ã‚“ã¯', 'ãŠã‚„ã™ã¿'],
  Korean: ['ì¢‹ì€ ì•„ì¹¨', 'ì•ˆë…•í•˜ì„¸ìš”', 'ì¢‹ì€ ì €ë…', 'ì•ˆë…•ížˆ ì£¼ë¬´ì„¸ìš”'],
  Indonesian: ['Selamat pagi', 'Selamat siang', 'Selamat malam', 'Selamat malam'],
  Thai: ['à¸ªà¸§à¸±à¸ªà¸”à¸µà¸•à¸­à¸™à¹€à¸Šà¹‰à¸²', 'à¸ªà¸§à¸±à¸ªà¸”à¸µà¸•à¸­à¸™à¸šà¹ˆà¸²à¸¢', 'à¸ªà¸§à¸±à¸ªà¸”à¸µà¸•à¸­à¸™à¹€à¸¢à¹‡à¸™', 'à¸£à¸²à¸•à¸£à¸µà¸ªà¸§à¸±à¸ªà¸”à¸´à¹Œ'],
  Vietnamese: ['ChÃ o buá»•i sÃ¡ng', 'ChÃ o buá»•i chiá»u', 'ChÃ o buá»•i tá»‘i', 'ChÃºc ngá»§ ngon'],
  Filipino: ['Magandang umaga', 'Magandang hapon', 'Magandang gabi', 'Magandang gabi'],
  Swahili: ['Habari za asubuhi', 'Habari za mchana', 'Habari za jioni', 'Usiku mwema'],
  Persian: ['ØµØ¨Ø­ Ø¨Ø®ÛŒØ±', 'Ø¸Ù‡Ø± Ø¨Ø®ÛŒØ±', 'Ø¹ØµØ± Ø¨Ø®ÛŒØ±', 'Ø´Ø¨ Ø¨Ø®ÛŒØ±'],
};
function greetingNow(lang: string): string {
  const h = new Date().getHours();
  const i = h < 5 ? 3 : h < 12 ? 0 : h < 17 ? 1 : h < 21 ? 2 : 3;
  return (GREETS[lang] ?? GREETS.English)[i];
}

type Currency = { code: string; sym: string; flag: string; name: string };
const CURRENCIES: Currency[] = [
  { code: 'INR', sym: '\u20B9', flag: '\uD83C\uDDEE\uD83C\uDDF3', name: 'Indian Rupee' },
  { code: 'USD', sym: '$', flag: '\uD83C\uDDFA\uD83C\uDDF8', name: 'US Dollar' },
  { code: 'EUR', sym: '\u20AC', flag: '\uD83C\uDDEA\uD83C\uDDFA', name: 'Euro' },
  { code: 'GBP', sym: '\u00A3', flag: '\uD83C\uDDEC\uD83C\uDDE7', name: 'British Pound' },
  { code: 'JPY', sym: '\u00A5', flag: '\uD83C\uDDEF\uD83C\uDDF5', name: 'Japanese Yen' },
  { code: 'AED', sym: 'AED ', flag: '\uD83C\uDDE6\uD83C\uDDEA', name: 'UAE Dirham' },
  { code: 'AUD', sym: 'A$', flag: '\uD83C\uDDE6\uD83C\uDDFA', name: 'Australian Dollar' },
  { code: 'CAD', sym: 'C$', flag: '\uD83C\uDDE8\uD83C\uDDE6', name: 'Canadian Dollar' },
  { code: 'CHF', sym: 'CHF ', flag: '\uD83C\uDDE8\uD83C\uDDED', name: 'Swiss Franc' },
  { code: 'CNY', sym: '\u00A5', flag: '\uD83C\uDDE8\uD83C\uDDF3', name: 'Chinese Yuan' },
  { code: 'SGD', sym: 'S$', flag: '\uD83C\uDDF8\uD83C\uDDEC', name: 'Singapore Dollar' },
  { code: 'SAR', sym: 'SAR ', flag: '\uD83C\uDDF8\uD83C\uDDE6', name: 'Saudi Riyal' },
  { code: 'QAR', sym: 'QAR ', flag: '\uD83C\uDDF6\uD83C\uDDE6', name: 'Qatari Riyal' },
  { code: 'KWD', sym: 'KWD ', flag: '\uD83C\uDDF0\uD83C\uDDFC', name: 'Kuwaiti Dinar' },
  { code: 'BHD', sym: 'BHD ', flag: '\uD83C\uDDE7\uD83C\uDDED', name: 'Bahraini Dinar' },
  { code: 'OMR', sym: 'OMR ', flag: '\uD83C\uDDF4\uD83C\uDDF2', name: 'Omani Rial' },
  { code: 'PKR', sym: '\u20B9', flag: '\uD83C\uDDF5\uD83C\uDDF0', name: 'Pakistani Rupee' },
  { code: 'BDT', sym: '\u09F3', flag: '\uD83C\uDDE7\uD83C\uDDE9', name: 'Bangladeshi Taka' },
  { code: 'LKR', sym: '\u20B9', flag: '\uD83C\uDDF1\uD83C\uDDF0', name: 'Sri Lankan Rupee' },
  { code: 'NPR', sym: '\u20B9', flag: '\uD83C\uDDF3\uD83C\uDDF5', name: 'Nepalese Rupee' },
  { code: 'MYR', sym: 'RM ', flag: '\uD83C\uDDF2\uD83C\uDDFE', name: 'Malaysian Ringgit' },
  { code: 'IDR', sym: 'Rp ', flag: '\uD83C\uDDEE\uD83C\uDDE9', name: 'Indonesian Rupiah' },
  { code: 'THB', sym: '\u0E3F', flag: '\uD83C\uDDF9\uD83C\uDDED', name: 'Thai Baht' },
  { code: 'PHP', sym: '\u20B1', flag: '\uD83C\uDDF5\uD83C\uDDED', name: 'Philippine Peso' },
  { code: 'KRW', sym: '\u20A9', flag: '\uD83C\uDDF0\uD83C\uDDF7', name: 'South Korean Won' },
  { code: 'ZAR', sym: 'R ', flag: '\uD83C\uDDFF\uD83C\uDDE6', name: 'South African Rand' },
  { code: 'NGN', sym: '\u20A6', flag: '\uD83C\uDDF3\uD83C\uDDEC', name: 'Nigerian Naira' },
  { code: 'EGP', sym: 'E\u00A3', flag: '\uD83C\uDDEA\uD83C\uDDEC', name: 'Egyptian Pound' },
  { code: 'TRY', sym: '\u20BA', flag: '\uD83C\uDDF9\uD83C\uDDF7', name: 'Turkish Lira' },
  { code: 'BRL', sym: 'R$', flag: '\uD83C\uDDE7\uD83C\uDDF7', name: 'Brazilian Real' },
  { code: 'MXN', sym: 'MX$', flag: '\uD83C\uDDF2\uD83C\uDDFD', name: 'Mexican Peso' },
  { code: 'RUB', sym: '\u20BD', flag: '\uD83C\uDDF7\uD83C\uDDFA', name: 'Russian Ruble' },
  { code: 'NZD', sym: 'NZ$', flag: '\uD83C\uDDF3\uD83C\uDDFF', name: 'New Zealand Dollar' },
  { code: 'HKD', sym: 'HK$', flag: '\uD83C\uDDED\uD83C\uDDF0', name: 'Hong Kong Dollar' },
];
const PHONE_INFO: Record<string, { dial: string; len: number }> = {
  INR: { dial: '+91', len: 10 }, USD: { dial: '+1', len: 10 }, EUR: { dial: '+49', len: 11 }, GBP: { dial: '+44', len: 10 },
  JPY: { dial: '+81', len: 10 }, AED: { dial: '+971', len: 9 }, AUD: { dial: '+61', len: 9 }, CAD: { dial: '+1', len: 10 },
  CHF: { dial: '+41', len: 9 }, CNY: { dial: '+86', len: 11 }, SGD: { dial: '+65', len: 8 }, SAR: { dial: '+966', len: 9 },
  QAR: { dial: '+974', len: 8 }, KWD: { dial: '+965', len: 8 }, BHD: { dial: '+973', len: 8 }, OMR: { dial: '+968', len: 8 },
  PKR: { dial: '+92', len: 10 }, BDT: { dial: '+880', len: 10 }, LKR: { dial: '+94', len: 9 }, NPR: { dial: '+977', len: 10 },
  MYR: { dial: '+60', len: 10 }, IDR: { dial: '+62', len: 10 }, THB: { dial: '+66', len: 9 }, PHP: { dial: '+63', len: 10 },
  KRW: { dial: '+82', len: 10 }, ZAR: { dial: '+27', len: 9 }, NGN: { dial: '+234', len: 10 }, EGP: { dial: '+20', len: 10 },
  TRY: { dial: '+90', len: 10 }, BRL: { dial: '+55', len: 11 }, MXN: { dial: '+52', len: 10 }, RUB: { dial: '+7', len: 10 },
  NZD: { dial: '+64', len: 9 }, HKD: { dial: '+852', len: 8 },
};
function phoneDial(code: string): string { return PHONE_INFO[code]?.dial ?? ''; }
function phoneLen(code: string): number { return PHONE_INFO[code]?.len ?? 15; }
function curSymbol(code: string): string {
  return CURRENCIES.find((c) => c.code === code)?.sym ?? code;
}
const FALLBACK_RATES: Record<string, number> = {
  INR: 83, USD: 1, EUR: 0.92, GBP: 0.79, JPY: 150, AED: 3.67, AUD: 1.5, CAD: 1.36,
  CHF: 0.88, CNY: 7.2, SGD: 1.34, SAR: 3.75, QAR: 3.64, KWD: 0.31, BHD: 0.376, OMR: 0.385,
  PKR: 278, BDT: 110, LKR: 300, NPR: 133, MYR: 4.7, IDR: 15600, THB: 36, PHP: 56, KRW: 1330,
  ZAR: 18.5, NGN: 1500, EGP: 48, TRY: 32, BRL: 5.0, MXN: 17, RUB: 92, NZD: 1.64, HKD: 7.8,
};
const LANGS = Object.keys(STRINGS);

/* ================= INITIAL DATA ================= */
type Note = { text: string; audio?: boolean; url?: string; dur?: string; img?: string; date?: string };
type Book = { id: number; name: string; color?: string; emoji?: string; notes: Note[]; kind?: 'book' | 'diary' };
type Reminder = { id: number; title: string; date: string; note: string; time?: string; repeat?: 'none' | 'daily' | 'weekly' | 'monthly' };
type Asset = { id: number; cat: string; name: string; value: number; weight?: string; img?: string; details?: string };
export type Tx = { id: number; amount: number; type: 'gave' | 'received'; desc: string; date: string; due?: string; settled?: boolean };
type Person = { id: number; name: string; tag: string; balance: number; phone?: string; rel?: string; img?: string; txs?: Tx[] };
type Expense = { id: number; name: string; amount: number; due?: string; cat?: string; recurring?: string; subsc?: boolean; img?: string; audio?: string; paid?: boolean };
type Loan = { id: number; name: string; total: number; paid: number; perMonth: number };
type Income = { id: number; source: string; amount: number; cycle: string; expected?: string; status?: 'expected' | 'received'; img?: string; audio?: string; subsc?: boolean };
type Doc = { id: number; name: string; cat: string; date: string; img?: string; private?: boolean };
type AiMsg = { role: 'ai' | 'me'; text: string };
export type PayApp = { id: number; name: string; upi: string; number: string; color: string; pkg?: string };

const DOC_RULES: [string[], string][] = [
  [['passport', 'aadhar', 'aadhaar', 'pan card', 'voter', 'license', 'licence', 'id card'], 'Identity'],
  [['bill', 'invoice', 'receipt'], 'Bills & Receipts'],
  [['insurance', 'policy'], 'Insurance'],
  [['certificate', 'degree', 'marksheet', 'diploma'], 'Certificates'],
  [['rent', 'lease', 'agreement', 'contract'], 'Agreements'],
];
const DOC_CATS = ['Identity', 'Bills & Receipts', 'Insurance', 'Certificates', 'Agreements', 'Other'];
function categorize(name: string): string {
  const n = name.toLowerCase();
  for (const [keys, cat] of DOC_RULES) if (keys.some((k) => n.includes(k))) return cat;
  return 'Other';
}

const ASSET_CATS = ['Gold', 'Silver', 'Diamond', 'Accessories', 'Cash', 'Bank', 'Stocks', 'Mutual Funds', 'Property', 'Land', 'Vehicle', 'Phone', 'Electronics', 'Furniture', 'Other'];
const ASSET_FIELDS: Record<string, { key: string; label: string; placeholder: string }[]> = {
  Gold: [{ key: 'purity', label: 'Purity', placeholder: '22K / 24K / 18K' }, { key: 'weight', label: 'Weight (g)', placeholder: '10' }, { key: 'condition', label: 'Condition', placeholder: 'New / Used' }],
  Silver: [{ key: 'purity', label: 'Purity', placeholder: '925 / 999' }, { key: 'weight', label: 'Weight (g)', placeholder: '50' }, { key: 'condition', label: 'Condition', placeholder: 'New / Used' }],
  Diamond: [{ key: 'carat', label: 'Carat', placeholder: '1.0' }, { key: 'clarity', label: 'Clarity', placeholder: 'VS1 / VVS' }, { key: 'condition', label: 'Condition', placeholder: 'New / Used' }],
  Property: [{ key: 'area', label: 'Area (sqft)', placeholder: '1000' }, { key: 'location', label: 'Location', placeholder: 'City / area' }, { key: 'age', label: 'Age (yrs)', placeholder: '5' }, { key: 'condition', label: 'Condition', placeholder: 'Good' }],
  Land: [{ key: 'area', label: 'Area (sqft)', placeholder: '2000' }, { key: 'location', label: 'Location', placeholder: 'City / area' }],
  Vehicle: [{ key: 'brand', label: 'Brand', placeholder: 'Honda' }, { key: 'model', label: 'Model', placeholder: 'City' }, { key: 'year', label: 'Year', placeholder: '2020' }, { key: 'km', label: 'KM driven', placeholder: '30000' }, { key: 'condition', label: 'Condition', placeholder: 'Good' }],
  Phone: [{ key: 'brand', label: 'Brand', placeholder: 'Apple' }, { key: 'model', label: 'Model', placeholder: 'iPhone 14' }, { key: 'storage', label: 'Storage', placeholder: '128GB' }, { key: 'condition', label: 'Condition', placeholder: 'Good' }],
  Electronics: [{ key: 'brand', label: 'Brand', placeholder: 'Sony' }, { key: 'model', label: 'Model', placeholder: 'TV' }, { key: 'age', label: 'Age (yrs)', placeholder: '2' }, { key: 'condition', label: 'Condition', placeholder: 'Good' }],
  Furniture: [{ key: 'material', label: 'Material', placeholder: 'Wood' }, { key: 'age', label: 'Age (yrs)', placeholder: '3' }, { key: 'condition', label: 'Condition', placeholder: 'Good' }],
  Accessories: [{ key: 'material', label: 'Material', placeholder: 'Leather' }, { key: 'brand', label: 'Brand', placeholder: 'optional' }, { key: 'condition', label: 'Condition', placeholder: 'Good' }],
  Cash: [{ key: 'denomination', label: 'Denomination', placeholder: '500 notes' }, { key: 'count', label: 'Count', placeholder: '10' }],
  Bank: [{ key: 'bank', label: 'Bank name', placeholder: 'HDFC' }, { key: 'accountType', label: 'Account type', placeholder: 'Savings / FD' }, { key: 'balance', label: 'Balance', placeholder: '100000' }],
  Stocks: [{ key: 'symbol', label: 'Stock / ticker', placeholder: 'RELIANCE' }, { key: 'qty', label: 'Quantity', placeholder: '10' }, { key: 'buyPrice', label: 'Buy price', placeholder: '2500' }, { key: 'exchange', label: 'Exchange', placeholder: 'NSE / BSE' }],
  'Mutual Funds': [{ key: 'fund', label: 'Fund name', placeholder: 'SBI Bluechip' }, { key: 'units', label: 'Units', placeholder: '100' }, { key: 'nav', label: 'NAV', placeholder: '50' }],
  Other: [{ key: 'desc', label: 'Description', placeholder: 'Details' }],
};
function assetFieldLabel(cat: string, key: string): string {
  const f = (ASSET_FIELDS[cat] || []).find((x) => x.key === key);
  if (f) return f.label.replace(/\s*\(.*\)$/, '');
  return key.charAt(0).toUpperCase() + key.slice(1);
}
/** Every fact the user has entered about one asset, in a stable order. */
function assetFacts(a: Asset, curCode?: string): { label: string; value: string }[] {
  const facts: { label: string; value: string }[] = [
    { label: 'Category', value: a.cat },
    { label: 'Item name', value: a.name },
  ];
  let d: Record<string, unknown> = {};
  try { d = a.details ? JSON.parse(a.details) : {}; } catch { d = {}; }
  const w = String(a.weight ?? d.weight ?? '').trim();
  if (w) facts.push({ label: 'Weight', value: /[a-z]$/i.test(w) ? w : w + ' g' });
  for (const [k, v] of Object.entries(d)) {
    if (k.toLowerCase() === 'weight') continue;
    const val = String(v ?? '').trim();
    if (!val) continue;
    facts.push({ label: assetFieldLabel(a.cat, k), value: val });
  }
  if (a.value > 0) facts.push({ label: 'Value already logged (may be stale)', value: `${curCode || ''}${Math.round(a.value)}` });
  return facts;
}
/** Ask the model to weigh every fact and answer with a value plus a one-line reason. */
function assetValuationPrompt(a: Asset, curCode: string): string {
  const facts = assetFacts(a, curCode);
  return [
    `You are a professional asset valuer. Work out what this exact item would realistically sell for today as a private resale in ${curCode || 'the local currency'}.`,
    'Use EVERY fact listed below - category, name, weight, purity, condition, age, brand, model, size, quantity, location and any other detail. Never ignore a listed fact and never invent one that is missing.',
    'Reply in exactly these two lines and nothing else:',
    'VALUE: <number only, no currency symbol, no commas>',
    'WHY: <max 120 characters naming the facts that drove the estimate>',
    'Facts:',
    ...facts.map((f) => `- ${f.label}: ${f.value}`),
  ].join('\n');
}
/** Parse "VALUE: / WHY:" (or JSON, or a loose number) without gluing numbers together. */
function parseValuationAnswer(ans: string): { value: number; why: string } | null {
  const text = String(ans || '').trim();
  if (!text) return null;
  const jsonM = text.match(/\{[\s\S]*\}/);
  if (jsonM) {
    try {
      const j = JSON.parse(jsonM[0]);
      const raw = j.value ?? j.VALUE ?? j.estimatedValue ?? j.estimate;
      const n = Number(String(raw ?? '').replace(/[^0-9.]/g, ''));
      if (isFinite(n) && n > 0) return { value: Math.round(n), why: String(j.why ?? j.reason ?? j.basis ?? '').trim() };
    } catch { /* fall through */ }
  }
  const vLine = text.match(/VALUE\s*[:=]\s*(?:rs\.?|inr|usd|₹|\$)?\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i);
  const whyLine = text.match(/(?:WHY|REASON|BASIS)\s*[:=]\s*([^\n]+)/i);
  const why = whyLine ? whyLine[1].trim() : '';
  if (vLine) {
    const n = parseFloat(vLine[1].replace(/,/g, ''));
    if (isFinite(n) && n > 0) return { value: Math.round(n), why };
  }
  const loose = text.match(/[0-9][0-9,]*(?:\.[0-9]+)?/);
  if (loose) {
    const n = parseFloat(loose[0].replace(/,/g, ''));
    if (isFinite(n) && n > 0) return { value: Math.round(n), why };
  }
  return null;
}
/** Gold/silver live price is for pure metal, so scale it by the stated purity. */
function metalPurityFactor(cat: string, details: Record<string, string>): { factor: number; label: string } | null {
  const raw = String(details?.purity ?? '').toLowerCase().replace(/\s/g, '');
  if (!raw) return null;
  if (cat === 'Gold') {
    const k = raw.match(/(\d{1,2})\s*k/);
    if (k) {
      const karat = parseInt(k[1], 10);
      if (karat >= 6 && karat <= 24) return { factor: karat / 24, label: karat + 'K' };
    }
    if (/916/.test(raw)) return { factor: 0.916, label: '22K (916)' };
    if (/750/.test(raw)) return { factor: 0.75, label: '18K (750)' };
    if (/995|999/.test(raw)) return { factor: 0.999, label: '24K (999)' };
  }
  if (cat === 'Silver') {
    if (/sterling/.test(raw)) return { factor: 0.925, label: 'Sterling (925)' };
    const s = raw.match(/(9\d{2})/);
    if (s) {
      const fineness = parseInt(s[1], 10);
      if (fineness >= 800 && fineness <= 1000) return { factor: fineness / 1000, label: fineness + ' silver' };
    }
  }
  return null;
}
function assetConditionFactor(cond: string): { factor: number; label: string } | null {
  const c = String(cond || '').toLowerCase();
  if (!c) return null;
  if (/brand\s*new|sealed|unused|^new$/.test(c)) return { factor: 1, label: 'new' };
  if (/like\s*new|excellent|mint/.test(c)) return { factor: 0.9, label: 'like new' };
  if (/good|fine/.test(c)) return { factor: 0.8, label: 'good' };
  if (/fair|used|average/.test(c)) return { factor: 0.65, label: 'used' };
  if (/poor|damaged|broken|repair/.test(c)) return { factor: 0.35, label: 'damaged' };
  return null;
}
const ASSET_DEPRECIATION: Record<string, number> = {
  Phone: 0.18, Electronics: 0.15, Vehicle: 0.12, Furniture: 0.06, Accessories: 0.05, Other: 0.05, Property: 0, Land: 0,
};
function assetAgeYears(d: Record<string, unknown>): number | null {
  const age = parseFloat(String(d.age ?? '').replace(/[^0-9.]/g, ''));
  if (isFinite(age) && age >= 0) return age;
  const yr = parseInt(String(d.year ?? '').replace(/[^0-9]/g, ''), 10);
  if (isFinite(yr) && yr > 1950) return Math.max(0, new Date().getFullYear() - yr);
  return null;
}
/**
 * No API key? Still read every entered detail and answer with a transparent
 * local estimate instead of a blind percentage of the logged value.
 */
function localAssetEstimate(a: Asset, cur: string): { value: number; why: string } | null {
  let d: Record<string, unknown> = {};
  try { d = a.details ? JSON.parse(a.details) : {}; } catch { d = {}; }
  const num = (v: unknown) => {
    const n = parseFloat(String(v ?? '').replace(/[^0-9.]/g, ''));
    return isFinite(n) ? n : null;
  };
  if (a.cat === 'Bank') {
    const b = num(d.balance);
    if (b && b > 0) return { value: Math.round(b), why: `Uses the balance recorded in details: ${fmt(cur, b)}` };
  }
  if (a.cat === 'Cash') {
    const den = num(d.denomination);
    const cnt = num(d.count);
    if (den && cnt) return { value: Math.round(den * cnt), why: `${cnt} x ${fmt(cur, den)} notes counted` };
  }
  if (a.cat === 'Mutual Funds') {
    const units = num(d.units);
    const nav = num(d.nav);
    if (units && nav) return { value: Math.round(units * nav), why: `${units} units x NAV ${fmt(cur, nav)}` };
  }
  if (a.cat === 'Stocks') {
    const qty = num(d.qty);
    const buy = num(d.buyPrice);
    if (qty && buy) return { value: Math.round(qty * buy), why: `${qty} shares x buy price ${fmt(cur, buy)} (cost basis, not live market)` };
  }
  const base = a.value > 0 ? a.value : 0;
  if (!base) return null;
  const cond = assetConditionFactor(String(d.condition ?? ''));
  const age = assetAgeYears(d);
  const rate = ASSET_DEPRECIATION[a.cat] ?? 0.05;
  const yrs = age != null ? Math.min(age, 15) : 0;
  const depFactor = rate > 0 && yrs > 0 ? Math.max(0.25, Math.pow(1 - rate, yrs)) : 1;
  const condFactor = cond?.factor ?? 1;
  const value = Math.round(base * depFactor * condFactor);
  const bits = [`logged value ${fmt(cur, base)}`];
  if (yrs > 0 && rate > 0) bits.push(`${yrs} yr age depreciation ${Math.round(rate * 100)}%/yr (x${depFactor.toFixed(2)})`);
  if (cond) bits.push(`${cond.label} condition (x${condFactor.toFixed(2)})`);
  return { value, why: `Local estimate from ${bits.join(', ')}. Connect a Gemini key for live AI pricing.` };
}
const EXP_CATS = ['Food', 'Bills', 'Travel', 'Shopping', 'Health', 'Entertainment', 'Rent', 'EMIs', 'Subscriptions', 'Other'];
const CAT_COLORS: Record<string, string> = {
  Food: '#EA6A47', Bills: '#4A90D9', Travel: '#2BB463', Shopping: '#B4884D', Health: '#E03E3E',
  Entertainment: '#7B5AE0', Rent: '#0D8F8F', EMIs: '#C56A2F', 'Subscriptions': '#8C4FD4', Other: '#8A8FA3',
};
const RECUR_OPTS = ['One-time', 'Weekly', 'Monthly', 'Yearly'];

const PAY_BRANDS: [string, string][] = [
  ['Google Pay', '#4285F4'],
  ['PhonePe', '#5F259F'],
  ['Paytm', '#0BAFEA'],
  ['BHIM UPI', '#0DA678'],
  ['Amazon Pay', '#FF9900'],
  ['Other UPI app', '#6C7CE0'],
];
const PAY_COLORS = ['#4285F4', '#5F259F', '#0BAFEA', '#0DA678', '#FF9900', '#EA4335', '#34A853', '#FBBC04', '#6C7CE0', '#B4884D'];
function payBrandColor(name: string): string {
  const n = name.toLowerCase();
  if (n.includes('google') || n.includes('gpay') || n.includes('tez')) return '#4285F4';
  if (n.includes('phonepe')) return '#5F259F';
  if (n.includes('paytm')) return '#0BAFEA';
  if (n.includes('bhim')) return '#0DA678';
  if (n.includes('amazon')) return '#FF9900';
  if (n.includes('whatsapp')) return '#25D366';
  if (n.includes('cred')) return '#0F0F0F';
  if (n.includes('slice')) return '#6C4DE0';
  if (n.includes('mobikwik')) return '#E8462A';
  return '#6C7CE0';
}

const GUIDE_STEPS: [string, string][] = [
  ['Home', 'Your net worth sits at the top. It adds cash in hand, assets, received income and money owed to you, then subtracts expenses and money you owe. The quick-access grid opens every tool.'],
  ['Chat Books', 'Create up to 10 private notebooks. Add text notes, voice memos and photos, and delete any single note with its trash button.'],
  ['Reminders', 'Set a date and a reason, and get notified from the app when it is due.'],
  ['Assets', 'Photograph what you own - gold, silver, diamond, accessories - log its value and ask AI what it could fetch if sold. Asset values count in net worth.'],
  ['Network', 'Track who owes you and who you owe, with transactions per person. Outstanding balances (owed to you minus what you owe) are included in net worth. Share a ledger PDF or send a reminder.'],
  ['Expense & Income', 'Log bills and earnings. Every expense lowers net worth, and income counts once marked received. Expected income waits until it arrives. Add due dates for nudges.'],
  ['Calculator', 'A fully working calculator for quick sums, right from the home grid.'],
  ['Documents', 'Pick a photo from the gallery, or use Add by filename to choose an image, PDF, DOC, TXT, CSV or XLS file from your device. Files are filed into a category automatically. Tap an image to view it full screen, lock important files to hide them, and use Save / open file for PDFs and documents. Files are capped at 8 MB.'],
  ['Statements', 'See income, expense, network and asset entries together, and share the whole statement as a PDF.'],
  ['Utility', 'Tap the three-dot menu in the header. See your cash in hand and change it with Add or Deduct, then view the last 3 months credit (income) vs debit (expenses) chart.'],
  ['Settings', 'Open Profile and tap Settings for currency, language, security, exports and notifications. "How LedgeEntry works" is in Profile too.'],
];

/* ================= PERSISTENCE ================= */
type Profile = { name: string; user: string; email: string; phone: string; dob: string; gender: string; avatar: string; pin: string; pattern: string; acct: string; created: string; onboarded: boolean; recoveryCode?: string };
export type AuditEntry = { id: number; ts: string; text: string };
type Prefs = {
    darkMode: boolean; currency: string; language: string; textSize: 'small' | 'medium' | 'large';
    passwordLock: boolean; faceLock: boolean;
    aiProvider: 'local' | 'gemini';
    geminiApiKey: string;
    notif: { push: boolean; whatsapp: boolean; sms: boolean; email: boolean };
    templates: {
      invoiceBiz: string; invoiceNote: string; invoiceTerms: string;
      messageBody: string; reminderBody: string;
    };
    guideOn: boolean; guideName: string; guideStyle: string; guidePos: string;
};
export type Persisted = {
  profile: Profile; prefs: Prefs; wallet: number;
  chatBooks: Book[]; reminders: Reminder[]; assets: Asset[]; people: Person[];
  expenses: Expense[]; incomes: Income[]; loans: Loan[]; documents: Doc[]; payApps: PayApp[]; aiMsgs: AiMsg[];
  audit: AuditEntry[];
};

/* ================= HELPERS ================= */
function fmt(cur: string, v: number): string {
  return cur + Math.round(Math.abs(v)).toLocaleString('en-IN');
}
function signed(cur: string, v: number): string {
  return (v >= 0 ? '+' : '\u2212') + fmt(cur, v);
}
function todayShort(): string {
  return new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
}
function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function genAcct(): string {
  const H = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 10; i++) s += H[Math.floor(Math.random() * H.length)];
  return 'LE-' + s.slice(0, 5) + '-' + s.slice(5);
}
function downloadFile(name: string, content: string, mime = 'text/plain') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function toCsv(rows: (string | number)[][]): string {
  return rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
}
function escXml(s: string): string {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
function toExcelXml(rows: (string | number)[][]): string {
  let xml = '<?xml version="1.0"?>\n<?mso-application progid="Excel.Sheet"?>\n';
  xml += '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">\n';
  xml += ' <Worksheet ss:Name="LedgeEntry">\n  <Table>\n';
  for (const r of rows) {
    xml += '   <Row>\n';
    for (const c of r) {
      const isNum = typeof c === 'number' && !isNaN(c as number);
      const type = isNum ? 'Number' : 'String';
      const val = isNum ? String(c) : escXml(String(c));
      xml += `    <Cell><Data ss:Type="${type}">${val}</Data></Cell>\n`;
    }
    xml += '   </Row>\n';
  }
  xml += '  </Table>\n </Worksheet>\n</Workbook>';
  return xml;
}

function buildPdf(title: string, lines: string[]): string {
  const safe = (s: string) =>
    String(s)
      .replace(/\u20B9/g, 'Rs ')
      .replace(/\u20AC/g, 'EUR ')
      .replace(/\u00A3/g, 'GBP ')
      .replace(/\u00A5/g, 'JPY ')
      .replace(/[^\x20-\x7E]/g, '?')
      .replace(/([()\\])/g, '\\$1');
  const wrap: string[] = [];
  for (const raw of lines) {
    const s = String(raw ?? '');
    if (s.includes(' | ')) {
      wrap.push(s.length > 100 ? s.slice(0, 100) : s);
    } else if (s.length <= 92) { wrap.push(s); }
    else {
      const words = s.split(' ');
      let cur = '';
      for (const w of words) {
        if ((cur ? cur.length + 1 : 0) + w.length > 92) { wrap.push(cur); cur = w; }
        else cur = cur ? cur + ' ' + w : w;
      }
      if (cur) wrap.push(cur);
    }
  }
  const pageH = 792, margin = 50, lineH = 16, headerH = 56;
  const perPage = Math.floor((pageH - margin - headerH) / lineH);
  const pages: string[][] = [];
  let cur: string[] = [];
  for (const l of wrap) {
    if (cur.length >= perPage) { pages.push(cur); cur = []; }
    cur.push(l);
  }
  if (cur.length || pages.length === 0) pages.push(cur);

  const body: string[] = [];
  body.push('<< /Type /Catalog /Pages 2 0 R >>');
  body.push(`<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  const fontIdx = 3 + pages.length * 2;
  pages.forEach((pg, i) => {
    let content = `BT /F1 11 Tf 50 ${pageH - 40} Td (${safe(title)}) Tj ET\n`;
    content += `BT /F1 8 Tf 50 ${pageH - 55} Td (LedgeEntry - ${safe(new Date().toLocaleString())}) Tj ET\n`;
    let y = pageH - 80;
    const charW = 5;
    // identify table blocks
    const isTable = (s: string) => s.includes(' | ');
    let ri = 0;
    while (ri < pg.length) {
      if (!isTable(pg[ri])) {
        content += `BT /F1 8 Tf 50 ${y} Td (${safe(pg[ri])}) Tj ET\n`;
        y -= lineH;
        ri++;
        continue;
      }
      // gather block
      const blockStart = ri;
      while (ri < pg.length && isTable(pg[ri])) ri++;
      const block = pg.slice(blockStart, ri);
      const cols = Math.max(...block.map((r) => r.split(' | ').length));
      const colWidths: number[] = Array(cols).fill(0);
      for (const r of block) {
        const cells = r.split(' | ');
        for (let c = 0; c < cols; c++) {
          const cell = (cells[c] ?? '').trim();
          if (cell.length > colWidths[c]) colWidths[c] = cell.length;
        }
      }
      // column x positions in points (based on char widths): each cell gets its own Td
      // so text can never run into the next column even if a value is long.
      const colX: number[] = [50];
      for (let c = 0; c < cols; c++) {
        colX.push(colX[colX.length - 1] + (colWidths[c] + 2) * charW);
      }
      // colX used for per-cell positioning below
      for (let ri2 = 0; ri2 < block.length; ri2++) {
        const r = block[ri2];
        const cells = r.split(' | ');
        for (let c = 0; c < cols; c++) {
          const cell = String(cells[c] ?? '').trim().slice(0, colWidths[c] || 0);
          content += `BT /F1 8 Tf ${colX[c]} ${y} Td (${safe(cell)}) Tj ET\n`;
        }
        // underline under the header row for readability
        if (ri2 === 0) {
          content += `1 w ${colX[0]} ${y - 3} m ${colX[cols]} ${y - 3} l S\n`;
        }
        y -= lineH;
      }
    }
    body.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 ${pageH}] /Resources << /Font << /F1 ${fontIdx} 0 R >> >> /Contents ${3 + i * 2 + 1} 0 R >>`);
    body.push(`<< /Length ${content.length} >>\nstream\n${content}endstream`);
  });
  body.push('<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>');

  let doc = '%PDF-1.4\n';
  const offsets: number[] = [];
  body.forEach((b, i) => {
    offsets.push(doc.length);
    doc += `${i + 1} 0 obj\n${b}\nendobj\n`;
  });
  const xrefPos = doc.length;
  let xref = `xref\n0 ${body.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) xref += `${String(o).padStart(10, '0')} 00000 n \n`;
  doc += xref;
  doc += `trailer\n<< /Size ${body.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  const bytes = new TextEncoder().encode(doc);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return 'data:application/pdf;base64,' + btoa(bin);
}

async function sharePdf(filename: string, text: string, title: string, lines: string[]): Promise<boolean> {
  const dataUrl = buildPdf(title, lines);
  if (Capacitor.getPlatform() === 'android') {
    try {
      const r = await SharePdf.share({ dataUrl, filename, text });
      return r.shared;
    } catch {
      return false;
    }
  }
  try {
    const bytes = atob(dataUrl.split(',')[1]);
    const u8 = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) u8[i] = bytes.charCodeAt(i);
    const blob = new Blob([u8], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    return true;
  } catch {
    return false;
  }
}

type UI = { cur: string; curCode: string; S: Lang; showToast: (m: string) => void; log: (m: string) => void };
function bytesToDataUrl(mime: string, content: string): string {
  const bytes = new TextEncoder().encode(content);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return `data:${mime};base64,` + btoa(bin);
}
async function shareTextFile(filename: string, content: string, mime: string): Promise<boolean> {
  const dataUrl = bytesToDataUrl(mime, content);
  if (Capacitor.getPlatform() === 'android') {
    try {
      const r = await SharePdf.share({ dataUrl, filename, text: '', mime });
      return r.shared;
    } catch {
      return false;
    }
  }
  try {
    downloadFile(filename, content, mime);
    return true;
  } catch {
    return false;
  }
}
async function saveToDownloads(dataUrl: string, filename: string, mime: string): Promise<string | null> {
  if (Capacitor.getPlatform() !== 'android') return null;
  try {
    const r = await SharePdf.save({ dataUrl, filename, mime });
    return r.saved ? (r.path || ('Download/' + filename)) : null;
  } catch {
    return null;
  }
}
void saveToDownloads;
/* ================= SMALL COMPONENTS ================= */
function IconBtn({ children, onClick, label }: { children: ReactNode; onClick?: () => void; label?: string }) {
  return <button className="icon-btn" onClick={onClick} aria-label={label}>{children}</button>;
}
function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return <button className={`toggle ${on ? 'on' : ''}`} onClick={() => onChange(!on)} aria-pressed={on}><span className="thumb" /></button>;
}
function Row({ icon, title, sub, right, onClick, muted }: { icon: ReactNode; title: string; sub?: string | ReactNode; right?: ReactNode; onClick?: () => void; muted?: boolean }) {
  const inner = <span className="row-main">
    <span className="row-title" style={{ display: 'block', color: muted ? 'var(--danger)' : undefined }}>{title}</span>
    {sub && <span className="row-sub" style={{ display: 'block' }}>{sub}</span>}
  </span>;
  if (onClick) return (
    <button className="row" onClick={onClick}>
      <span className="row-ico">{icon}</span>
      {inner}
      {right ?? <ChevronRight size={17} color="var(--sub)" />}
    </button>
  );
  return (
    <div className="row">
      <span className="row-ico">{icon}</span>
      {inner}
      {right ?? <ChevronRight size={17} color="var(--sub)" />}
    </div>
  );
}
function SectionLabel({ children }: { children: ReactNode }) {
  return <div className="section-label">{children}</div>;
}

/* ================= PIN / LOGIN UI ================= */
function Keypad({ onKey, face }: { onKey: (d: string) => void; face?: boolean }) {
  const rows: string[][] = [
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
    [face ? 'face' : '', '0', 'back'],
  ];
  return (
    <div className="keypad">
      {rows.flatMap((row, i) => row.map((k) => (
        <button key={i + k} className="key" onClick={() => k && onKey(k)} aria-label={k || 'blank'}>
          {k === 'back' ? <Delete size={22} /> : k === 'face' ? <Fingerprint size={22} /> : k || ''}
        </button>
      )))}
    </div>
  );
}

function PinDots({ filled, error }: { filled: number; error?: boolean }) {
  return (
    <div className={`pin-dots ${error ? 'err' : ''}`}>
      {[0, 1, 2, 3].map((i) => <span key={i} className={filled > i ? 'filled' : ''} />)}
    </div>
  );
}

/* ================= AVATAR ================= */
function scaleImageFile(file: File, max = 400): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      try {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d');
        if (!ctx) { reject(new Error('no canvas context')); return; }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(cv.toDataURL('image/jpeg', 0.85));
      } catch (e) {
        reject(e);
      }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('unreadable image')); };
    img.src = url;
  });
}

function Avatar({ url, name, size, onPick, onError }: {
  url: string; name: string; size: number;
  onPick?: (dataUrl: string) => void; onError?: (msg: string) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const initial = (name.trim().charAt(0) || '?').toUpperCase();
  return (
    <>
      <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38 }}
        onClick={() => { if (onPick && ref.current) ref.current.click(); }}>
        {url
          ? <img src={url} alt="" className="avatar-img" style={{ width: size, height: size }} />
          : <span style={{ fontFamily: 'Sora', fontWeight: 700, color: 'var(--accent)' }}>{initial}</span>}
      </span>
      {onPick && (
        <input ref={ref} type="file" accept="image/*" style={{ display: 'none' }}
          onChange={async (e) => {
            const f = e.target.files && e.target.files[0];
            e.target.value = '';
            if (!f) return;
            try {
              onPick(await scaleImageFile(f));
            } catch {
              if (onError) onError('Could not read that image.');
            }
          }} />
      )}
    </>
  );
}

type TabKey = 'home' | 'statements' | 'pay' | 'ai' | 'profile';
const TAB_ORDER: TabKey[] = ['home', 'statements', 'pay', 'ai', 'profile'];

function Chrome({ onUtility, children, showUtility = true, center, avatarUrl, avatarName, onAccount, onTouchStart, onTouchMove, onTouchEnd, onTouchCancel, onClickCapture }: {
  onUtility?: () => void; children: ReactNode; showUtility?: boolean; center?: boolean;
  avatarUrl?: string; avatarName?: string; onAccount?: () => void;
  onTouchStart?: (e: TouchEvent<HTMLDivElement>) => void;
  onTouchMove?: (e: TouchEvent<HTMLDivElement>) => void;
  onTouchEnd?: (e: TouchEvent<HTMLDivElement>) => void;
  onTouchCancel?: (e: TouchEvent<HTMLDivElement>) => void;
  onClickCapture?: (e: MouseEvent<HTMLDivElement>) => void;
}) {
  return (
    <div className="device">
      <div className="app" onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchCancel} onClickCapture={onClickCapture}>
        <div className="header">
          <div className="brand">
            <div className="logo">L<span className="dot" /></div>
            <div className="brand-text">Ledge<span>Entry</span></div>
          </div>
          <div className="header-actions">
            {onAccount && <IconBtn label="account" onClick={onAccount}><Avatar url={avatarUrl || ''} name={avatarName || ''} size={26} /></IconBtn>}
            {showUtility && <IconBtn label="utility menu" onClick={onUtility}><MoreVertical size={17} /></IconBtn>}
          </div>
        </div>
        {center ? <div className="content center-col">{children}</div> : children}
      </div>
    </div>
  );
}

function WelcomeScreen({ initialName, hasPin, currency, onDone, onToast }: {
  initialName: string; hasPin: boolean; currency: string; onDone: (name: string, email: string, phone: string, pin: string, pattern: string) => void; onToast?: (m: string) => void;
}) {
  const [name, setName] = useState(initialName || '');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [lockKind, setLockKind] = useState<'none' | 'pin' | 'pattern'>(hasPin ? 'pin' : 'none');
  const [pin, setPin] = useState('');
  const [conf, setConf] = useState('');
  const [stage, setStage] = useState<'enter' | 'confirm'>('enter');
  const [err, setErr] = useState(false);
  const [patStage, setPatStage] = useState<'set' | 'confirm' | 'done'>('set');
  const [patFirst, setPatFirst] = useState('');
  const [patErr, setPatErr] = useState(false);

  const press = (d: string) => {
    if (d === 'face') return;
    if (d === 'back') {
      if (stage === 'enter') setPin((p) => p.slice(0, -1));
      else setConf((c) => c.slice(0, -1));
      return;
    }
    if (lockKind !== 'pin') return;
    if (stage === 'enter') {
      const np = pin + d;
      setPin(np);
      if (np.length === 4) window.setTimeout(() => setStage('confirm'), 160);
    } else {
      const nc = conf + d;
      setConf(nc);
      if (nc.length === 4 && nc !== pin) { setErr(true); window.setTimeout(() => { setConf(''); setErr(false); setStage('enter'); setPin(''); }, 500); }
    }
  };

  const pickLock = (k: 'none' | 'pin' | 'pattern') => {
    if (k === lockKind) return;
    setLockKind(k);
    setPin(''); setConf(''); setStage('enter'); setErr(false);
    setPatStage('set'); setPatFirst(''); setPatErr(false);
  };

  const onPatDone = (seq: string) => {
    if (seq.length < 4) { setPatErr(true); window.setTimeout(() => setPatErr(false), 600); return; }
    if (patStage === 'set') { setPatFirst(seq); setPatStage('confirm'); return; }
    if (seq === patFirst) { setPatStage('done'); }
    else { setPatErr(true); setPatStage('set'); setPatFirst(''); window.setTimeout(() => setPatErr(false), 600); }
  };

  const ready = name.trim().length > 0 && (
    lockKind === 'none' ||
    (lockKind === 'pin' && pin.length === 4 && conf.length === 4 && pin === conf) ||
    (lockKind === 'pattern' && patStage === 'done')
  );

  return (
    <div className="welcome">
      <div className="welcome-logo" style={{ animation: 'none' }}>
        <div className="logo" style={{ fontSize: 32 }}>L<span className="dot" /></div>
        <div className="brand-text" style={{ fontSize: 22 }}>Ledge<span>Entry</span></div>
      </div>
      <div className="muted center" style={{ marginTop: 6, fontSize: 13 }}>Create your account to get started</div>

      <div style={{ height: 18 }} />
      <input className="input block" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />

      <input className="input block" placeholder="Email" inputMode="email" value={email}
        onChange={(e) => setEmail(e.target.value)} style={{ marginTop: 12 }} />

      <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 12 }}>
        <span className="muted" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{phoneDial(currency)}</span>
        <input className="input block" placeholder="Phone number" inputMode="tel" value={phone}
          onChange={(e) => setPhone(e.target.value.replace(/[^0-9]/g, '').slice(0, phoneLen(currency)))} style={{ flex: 1 }} />
      </div>

      <div className="sec-title" style={{ width: '100%', marginTop: 16 }}>PERMISSIONS</div>
      <div className="muted center" style={{ fontSize: 12, marginBottom: 8, width: '100%' }}>Grant access so the app can use camera, microphone and notifications.</div>
      <div style={{ display: 'flex', gap: 8, width: '100%', flexWrap: 'wrap' }}>
        <button className="btn" style={{ flex: 1 }} onClick={async () => { try { const s = await navigator.mediaDevices.getUserMedia({ video: true }); s.getTracks().forEach((t) => t.stop()); onToast?.('Camera access granted'); } catch { onToast?.('Camera access denied - allow Camera for LedgeEntry in Settings'); } }}>Camera</button>
        <button className="btn" style={{ flex: 1 }} onClick={async () => { try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach((t) => t.stop()); onToast?.('Microphone access granted'); } catch { onToast?.('Microphone access denied - allow Microphone for LedgeEntry in Settings'); } }}>Microphone</button>
        <button className="btn" style={{ flex: 1 }} onClick={async () => { try { const r = await sendTestNotification('LedgeEntry', 'Notifications are working'); if (r.ok) { onToast?.('Test notification sent - check your notification shade'); return; } onToast?.(notifReasonText(r.reason)); await openNotifSettings(); } catch { onToast?.('Notifications not working'); } }}>Notifications</button>
      </div>

      <div className="sec-title" style={{ width: '100%', marginTop: 16 }}>LOCK THE APP</div>
      <div style={{ display: 'flex', gap: 8, width: '100%' }}>
        {(['none', 'pin', 'pattern'] as const).map((k) => (
          <button key={k} className={`chip ${lockKind === k ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => pickLock(k)}>
            {k === 'none' ? 'None' : k === 'pin' ? 'PIN' : 'Pattern'}
          </button>
        ))}
      </div>

      {lockKind === 'pin' && (
        <>
          <div style={{ height: 16 }} />
          <div className="center muted" style={{ fontSize: 12.5, marginBottom: 8 }}>
            {stage === 'enter' ? 'Enter a 4-digit PIN' : 'Confirm your PIN'}
          </div>
          <PinDots filled={(stage === 'enter' ? pin : conf).length} error={err} />
          <Keypad onKey={press} />
        </>
      )}

      {lockKind === 'pattern' && (
        <>
          <div style={{ height: 14 }} />
          <div className="center muted" style={{ fontSize: 12.5, marginBottom: 8 }}>
            {patStage === 'set' ? 'Draw a pattern with at least 4 dots' : patStage === 'confirm' ? 'Draw it again to confirm' : 'Pattern set'}
          </div>
          <PatternLock onDone={onPatDone} error={patErr} disabled={patStage === 'done'} />
        </>
      )}

      <button className="btn accent block" style={{ marginTop: lockKind === 'none' ? 10 : 18 }} disabled={!ready}
        onClick={() => onDone(name.trim(), email.trim(), phone.trim(), lockKind === 'pin' ? pin : '', lockKind === 'pattern' ? patFirst : '')}>
        Create account <ArrowRight size={16} style={{ verticalAlign: -2 }} />
      </button>
    </div>
  );
}

function LockScreen({ name, pin, pattern, faceLock, onUnlock, onReset }: {
  name: string; pin: string; pattern: string; faceLock: boolean; onUnlock: () => void; onReset: () => void;
}) {
  const [entered, setEntered] = useState('');
  const [err, setErr] = useState(false);
  const [patErr, setPatErr] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [method, setMethod] = useState<'pin' | 'pattern'>(pattern ? 'pattern' : 'pin');

  const press = (d: string) => {
    if (scanning) return;
    if (d === 'face') {
      setScanning(true);
      window.setTimeout(() => { setScanning(false); onUnlock(); }, 1400);
      return;
    }
    if (d === 'back') { setEntered((p) => p.slice(0, -1)); return; }
    const np = entered + d;
    setEntered(np);
    if (np.length === 4) {
      if (np === pin) window.setTimeout(onUnlock, 220);
      else {
        setErr(true);
        window.setTimeout(() => { setEntered(''); setErr(false); }, 450);
      }
    }
  };

  const onPatDone = (seq: string) => {
    if (seq === pattern) { setPatErr(false); window.setTimeout(onUnlock, 200); return; }
    setPatErr(true);
    window.setTimeout(() => setPatErr(false), 600);
  };

  if (scanning) {
    return (
      <div className="welcome">
        <Fingerprint size={72} color="var(--accent)" style={{ margin: '40px auto 20px', display: 'block' }} />
        <div className="center accent" style={{ fontSize: 16, fontFamily: 'Sora' }}>Face scanâ€¦</div>
        <div className="center muted" style={{ fontSize: 12.5, marginTop: 6 }}>Hold still</div>
        <Loader2 size={22} className="spin center" style={{ margin: '24px auto 0' }} />
      </div>
    );
  }

  const canPin = !!pin;
  const canPattern = !!pattern;
  const usePattern = method === 'pattern' && canPattern;
  const usePin = method === 'pin' && canPin;
  const showToggle = canPin && canPattern;

  return (
    <div className="welcome">
      <div className="logo" style={{ fontSize: 30, margin: '14px auto 0' }}>L<span className="dot" /></div>
      <div className="center muted" style={{ marginTop: 18, fontSize: 13 }}>Welcome back</div>
      <div className="center g2" style={{ fontSize: 22, fontFamily: 'Sora', fontWeight: 700, marginTop: 2 }}>{name}</div>
      {showToggle && (
        <div style={{ display: 'flex', gap: 8, width: '100%', marginTop: 14 }}>
          <button className={`chip ${usePattern ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => setMethod('pattern')}>Pattern</button>
          <button className={`chip ${usePin ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => setMethod('pin')}>PIN</button>
        </div>
      )}
      {usePattern ? (
        <>
          <div style={{ height: 18 }} />
          <PatternLock onDone={onPatDone} error={patErr} />
        </>
      ) : usePin ? (
        <>
          <div style={{ height: 20 }} />
          <PinDots filled={entered.length} error={err} />
          <div style={{ height: 14 }} />
          <Keypad onKey={press} face={faceLock} />
        </>
      ) : pattern ? (
        <>
          <div style={{ height: 18 }} />
          <PatternLock onDone={onPatDone} error={patErr} />
        </>
      ) : (
        <>
          <div style={{ height: 20 }} />
          <PinDots filled={entered.length} error={err} />
          <div style={{ height: 14 }} />
          <Keypad onKey={press} face={faceLock} />
        </>
      )}
      <button className="muted center" style={{ marginTop: 16, fontSize: 12.5, background: 'none', border: 'none', cursor: 'pointer', padding: '6px 10px', zIndex: 10 }} onClick={onReset}>Forgot {usePattern ? 'pattern' : usePin ? 'PIN' : pattern ? 'pattern' : 'PIN'}? Clear documents</button>
    </div>
  );
}

function ForgotRecoveryLock({ name, recoveryCode, onBack, onUnlockDocs, onDeleteAccount }: { name: string; recoveryCode: string; onBack: () => void; onUnlockDocs: () => void; onDeleteAccount: () => void }) {
  const [mode, setMode] = useState<null | 'code' | 'delete'>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState(false);
  const REC = String(recoveryCode || '').trim().toUpperCase();
  const check = () => {
    if (code.trim().toUpperCase() === REC) {
      setErr(false);
      onUnlockDocs();
    } else {
      setErr(true);
    }
  };
  return (
    <div className="welcome">
      <div className="logo" style={{ fontSize: 30, margin: '14px auto 0' }}>L<span className="dot" /></div>
      <div className="center muted" style={{ marginTop: 18, fontSize: 13 }}>Recovery</div>
      <div className="center g2" style={{ fontSize: 22, fontFamily: 'Sora', fontWeight: 700, marginTop: 2 }}>{name}</div>
      <div style={{ height: 16 }} />
      {mode === null && (
        <>
          <button className="row block" style={{ width: '100%' }} onClick={() => setMode('code')}>
            <span className="row-ico"><KeyRound size={16} /></span>
            <span className="row-main"><span className="row-title">Enter the code</span><span className="row-sub">Use your 8-character recovery code</span></span>
            <ChevronRight size={17} color="var(--sub)" />
          </button>
          <button className="row block" style={{ width: '100%', marginTop: 10, borderColor: 'rgba(217,80,106,0.5)' }} onClick={() => setMode('delete')}>
            <span className="row-ico"><Trash2 size={16} color="var(--danger)" /></span>
            <span className="row-main"><span className="row-title" style={{ color: 'var(--danger)' }}>Delete Account</span><span className="row-sub">Delete the whole account</span></span>
            <ChevronRight size={17} color="var(--sub)" />
          </button>
        </>
      )}
      {mode === 'code' && (
        <>
          <div className="muted" style={{ fontSize: 12.5, marginBottom: 8 }}>Enter the code</div>
          <input className="input block" placeholder="8-character code" value={code} onChange={(e) => { setCode(e.target.value.toUpperCase()); setErr(false); }} />
          {err && <div className="muted" style={{ color: 'var(--danger)', fontSize: 12, marginTop: 6 }}>Wrong code</div>}
          <button className="btn accent block" style={{ marginTop: 12 }} onClick={check}>Unlock & Clear documents</button>
          <button className="btn block" style={{ marginTop: 10 }} onClick={() => { setMode(null); setCode(''); setErr(false); }}>Back</button>
        </>
      )}
      {mode === 'delete' && (
        <>
          <div className="muted" style={{ fontSize: 12.5, marginBottom: 10 }}>This will delete the entire account and all data. Are you sure?</div>
          <button className="btn block" style={{ color: 'var(--danger)' }} onClick={(e) => { e.preventDefault(); e.stopPropagation(); try { onDeleteAccount(); } catch {} }}>Delete Account</button>
          <button className="btn block" style={{ marginTop: 10 }} onClick={() => setMode(null)}>Back</button>
        </>
      )}
      <button className="muted center" style={{ marginTop: 18, fontSize: 12.5, background: 'none', border: 'none', cursor: 'pointer', padding: '6px 10px' }} onClick={onBack}>Back to lock screen</button>
    </div>
  );
}

function PinSetupModal({ title, onClose, onSave }: { title: string; onClose: () => void; onSave: (pin: string) => void }) {
  const [pin, setPin] = useState('');
  const [conf, setConf] = useState('');
  const [stage, setStage] = useState<'enter' | 'confirm'>('enter');
  const [err, setErr] = useState(false);
  const press = (d: string) => {
    if (d === 'face') return;
    if (d === 'back') {
      if (stage === 'enter') setPin((p) => p.slice(0, -1));
      else setConf((c) => c.slice(0, -1));
      return;
    }
    if (stage === 'enter') {
      const np = pin + d;
      setPin(np);
      if (np.length === 4) window.setTimeout(() => setStage('confirm'), 160);
    } else {
      const nc = conf + d;
      setConf(nc);
      if (nc.length === 4 && nc !== pin) { setErr(true); window.setTimeout(() => { setConf(''); setErr(false); setStage('enter'); setPin(''); }, 500); }
      else if (nc.length === 4 && nc === pin) window.setTimeout(() => onSave(pin), 200);
    }
  };
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ fontSize: 16, display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
          <KeyRound size={16} color="var(--accent)" /> {title}
        </h3>
        <div className="muted" style={{ fontSize: 12.5, marginBottom: 12 }}>{stage === 'enter' ? 'Enter a new 4-digit PIN' : 'Confirm your PIN'}</div>
        <PinDots filled={(stage === 'enter' ? pin : conf).length} error={err} />
        <Keypad onKey={press} />
        <button className="btn block" style={{ marginTop: 14 }} onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}

function PatternLock({ onDone, error, disabled }: { onDone: (seq: string) => void; error?: boolean; disabled?: boolean }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [pts, setPts] = useState<number[]>([]);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const SIZE = 222;
  const R = 30;
  const pos = (i: number) => ({ x: (i % 3 + 0.5) * (SIZE / 3), y: (Math.floor(i / 3) + 0.5) * (SIZE / 3) });
  const look = (lx: number, ly: number) => {
    for (let i = 0; i < 9; i++) { const p = pos(i); if (Math.hypot(lx - p.x, ly - p.y) <= R) return i; }
    return -1;
  };
  const tryAdd = (i: number) => {
    if (disabled || i < 0) return;
    setPts((cur) => (cur.includes(i) ? cur : [...cur, i]));
  };
  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    const r = wrap.current!.getBoundingClientRect();
    const lx = e.clientX - r.left, ly = e.clientY - r.top;
    tryAdd(look(lx, ly));
    setDrag({ x: lx, y: ly });
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const r = wrap.current!.getBoundingClientRect();
    const lx = e.clientX - r.left, ly = e.clientY - r.top;
    setDrag({ x: lx, y: ly });
    tryAdd(look(lx, ly));
  };
  const onUp = () => {
    setDrag(null);
    if (pts.length && !disabled) { const seq = pts.join(''); setPts([]); onDone(seq); }
  };
  const segs = pts.map((i) => pos(i));
  const line = [...segs, ...(drag && pts.length ? [{ x: drag.x, y: drag.y }] : [])];
  const poly = line.reduce((a, p, k) => a + `${k ? ' ' : ''}${p.x.toFixed(0)},${p.y.toFixed(0)}`, '');
  return (
    <div ref={wrap} className={`pattern-wrap ${error ? 'err' : ''}`} style={{ width: SIZE, height: SIZE }}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <svg width={SIZE} height={SIZE}>
        {segs.length > 0 && <polyline points={poly} fill="none" stroke={error ? 'var(--danger)' : 'var(--accent)'} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />}
      </svg>
      {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => { const p = pos(i); return <span key={i} className={`pdot ${pts.includes(i) ? 'active' : ''}`} style={{ left: p.x, top: p.y }} />; })}
    </div>
  );
}

function PatternSetupModal({ title, onClose, onSave }: { title: string; onClose: () => void; onSave: (pattern: string) => void }) {
  const [stage, setStage] = useState<'set' | 'confirm' | 'done'>('set');
  const [first, setFirst] = useState('');
  const [err, setErr] = useState(false);
  const onDone = (seq: string) => {
    if (seq.length < 4) { setErr(true); window.setTimeout(() => setErr(false), 600); return; }
    if (stage === 'set') { setFirst(seq); setStage('confirm'); return; }
    if (seq === first) { setStage('done'); window.setTimeout(() => onSave(first), 200); }
    else { setErr(true); setStage('set'); setFirst(''); window.setTimeout(() => setErr(false), 600); }
  };
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ fontSize: 16, display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
          <Grid3x3 size={16} color="var(--accent)" /> {title}
        </h3>
        <div className="muted" style={{ fontSize: 12.5, marginBottom: 12 }}>
          {stage === 'set' ? 'Draw a pattern with at least 4 dots' : stage === 'confirm' ? 'Draw it again to confirm' : 'Pattern set'}
        </div>
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <PatternLock onDone={onDone} error={err} disabled={stage === 'done'} />
        </div>
        <button className="btn block" style={{ marginTop: 14 }} onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}

/* ================= CALCULATOR ================= */
type CalcRow = { id: number; label: string; amount: string };

const CALC_TOOLS: { k: string; label: string; icon: ReactNode }[] = [
  { k: 'basic', label: 'Basic', icon: <Calculator size={14} /> },
  { k: 'income', label: 'Income', icon: <TrendingUp size={14} /> },
  { k: 'expense', label: 'Expense', icon: <TrendingDown size={14} /> },
  { k: 'split', label: 'Split bill', icon: <Users size={14} /> },
  { k: 'loan', label: 'EMI / Loan', icon: <Wallet size={14} /> },
  { k: 'net', label: 'Net worth', icon: <Gem size={14} /> },
];

const onlyNum = (s: string) => s.replace(/[^0-9.]/g, '');

function ListCalc({ cur, title, hint, tone }: { cur: string; title: string; hint: string; tone: 'in' | 'out' }) {
  const [rows, setRows] = useState<CalcRow[]>([{ id: 1, label: '', amount: '' }]);
  const nextId = useRef(2);
  const add = () => setRows((r) => [...r, { id: nextId.current++, label: '', amount: '' }]);
  const del = (id: number) => setRows((r) => (r.length > 1 ? r.filter((x) => x.id !== id) : r));
  const upd = (id: number, patch: Partial<CalcRow>) => setRows((r) => r.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const total = rows.reduce((s, r) => s + (parseFloat(r.amount) || 0), 0);
  return (
    <div className="ct">
      <div className="muted" style={{ fontSize: 12.5 }}>{hint}</div>
      {rows.map((r) => (
        <div key={r.id} className="ct-row">
          <input className="input ct-label" placeholder="Label" value={r.label} onChange={(e) => upd(r.id, { label: e.target.value })} />
          <input className="input ct-amt" inputMode="decimal" placeholder="0" value={r.amount} onChange={(e) => upd(r.id, { amount: onlyNum(e.target.value) })} />
          <button className="icon-btn" onClick={() => del(r.id)} aria-label="Remove row"><Trash2 size={15} /></button>
        </div>
      ))}
      <button className="btn block" onClick={add}><Plus size={15} /> Add row</button>
      <div className={`ct-total ${tone}`}><span>{title} total</span><strong>{fmt(cur, total)}</strong></div>
    </div>
  );
}

function SplitCalc({ cur }: { cur: string }) {
  const [bill, setBill] = useState('');
  const [tip, setTip] = useState('');
  const [people, setPeople] = useState('2');
  const total = (parseFloat(bill) || 0) * (1 + (parseFloat(tip) || 0) / 100);
  const n = Math.max(1, Math.floor(parseFloat(people) || 1));
  return (
    <div className="ct">
      <div className="muted" style={{ fontSize: 12.5 }}>Split a bill, with tip, between people.</div>
      <div className="ct-field"><label>Bill amount</label>
        <input className="input block" inputMode="decimal" placeholder="0" value={bill} onChange={(e) => setBill(onlyNum(e.target.value))} /></div>
      <div className="ct-row">
        <div className="ct-field" style={{ flex: 1 }}><label>Tip %</label>
          <input className="input block" inputMode="decimal" placeholder="0" value={tip} onChange={(e) => setTip(onlyNum(e.target.value))} /></div>
        <div className="ct-field" style={{ flex: 1 }}><label>People</label>
          <input className="input block" inputMode="numeric" placeholder="2" value={people} onChange={(e) => setPeople(e.target.value.replace(/[^0-9]/g, ''))} /></div>
      </div>
      <div className="ct-total"><span>Total with tip</span><strong>{fmt(cur, total)}</strong></div>
      <div className="ct-total in"><span>Each pays</span><strong>{fmt(cur, total / n)}</strong></div>
    </div>
  );
}

function NetWorthCalc({ cur }: { cur: string }) {
  const [assets, setAssets] = useState('');
  const [liab, setLiab] = useState('');
  const net = (parseFloat(assets) || 0) - (parseFloat(liab) || 0);
  return (
    <div className="ct">
      <div className="muted" style={{ fontSize: 12.5 }}>Add up what you own and what you owe.</div>
      <div className="ct-row">
        <div className="ct-field" style={{ flex: 1 }}><label>Total assets</label>
          <input className="input block" inputMode="decimal" placeholder="0" value={assets} onChange={(e) => setAssets(onlyNum(e.target.value))} /></div>
        <div className="ct-field" style={{ flex: 1 }}><label>Total liabilities</label>
          <input className="input block" inputMode="decimal" placeholder="0" value={liab} onChange={(e) => setLiab(onlyNum(e.target.value))} /></div>
      </div>
      <div className={`ct-total ${net >= 0 ? 'in' : 'out'}`}><span>{net >= 0 ? 'Net worth' : 'You owe'}</span><strong>{fmt(cur, Math.abs(net))}</strong></div>
    </div>
  );
}

function EmiCalc({ cur }: { cur: string }) {
  const [principal, setPrincipal] = useState('');
  const [rate, setRate] = useState('');
  const [months, setMonths] = useState('');
  const p = parseFloat(principal) || 0;
  const r = (parseFloat(rate) || 0) / 12 / 100;
  const n = Math.max(0, Math.floor(parseFloat(months) || 0));
  const pow = Math.pow(1 + r, n);
  const emi = n === 0 ? 0 : r === 0 ? p / n : (p * r * pow) / (pow - 1);
  const total = emi * n;
  return (
    <div className="ct">
      <div className="muted" style={{ fontSize: 12.5 }}>Work out a monthly loan payment (EMI).</div>
      <div className="ct-field"><label>Loan amount</label>
        <input className="input block" inputMode="decimal" placeholder="0" value={principal} onChange={(e) => setPrincipal(onlyNum(e.target.value))} /></div>
      <div className="ct-row">
        <div className="ct-field" style={{ flex: 1 }}><label>Interest % / year</label>
          <input className="input block" inputMode="decimal" placeholder="0" value={rate} onChange={(e) => setRate(onlyNum(e.target.value))} /></div>
        <div className="ct-field" style={{ flex: 1 }}><label>Tenure (months)</label>
          <input className="input block" inputMode="numeric" placeholder="12" value={months} onChange={(e) => setMonths(e.target.value.replace(/[^0-9]/g, ''))} /></div>
      </div>
      <div className="ct-total in"><span>Monthly EMI</span><strong>{fmt(cur, emi)}</strong></div>
      {n > 0 && p > 0 && (
        <>
          <div className="ct-total"><span>Total interest</span><strong>{fmt(cur, total - p)}</strong></div>
          <div className="ct-total"><span>Total payable</span><strong>{fmt(cur, total)}</strong></div>
        </>
      )}
    </div>
  );
}

function CalcTool({ ui }: { ui: UI }) {
  const [tool, setTool] = useState('basic');
  const [disp, setDisp] = useState('0');
  const [expr, setExpr] = useState('');
  const [stored, setStored] = useState<number | null>(null);
  const [op, setOp] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [hist, setHist] = useState<{ e: string; r: string }[]>([]);
  useEffect(() => {
    const clear = () => {
      setHist([]);
      setDisp('0');
      setExpr('');
      setStored(null);
      setOp(null);
      setWaiting(false);
      setTool('basic');
    };
    const onClear = () => clear();
    window.addEventListener('ledgeentry:clear-calc', onClear as EventListener);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' || document.visibilityState === 'visible') { /* keep state reset on return via app events */ } });
    return () => window.removeEventListener('ledgeentry:clear-calc', onClear as EventListener);
  }, []);

  const apply = (a: number, b: number, o: string): number => {
    switch (o) {
      case '+': return a + b;
      case '\u2212': return a - b;
      case '\u00D7': return a * b;
      case '\u00F7': return b === 0 ? 0 : a / b;
      case '%': return a % b;
      default: return b;
    }
  };
  const digit = (d: string) => {
    if (waiting) { setDisp(d === '.' ? '0.' : d); setWaiting(false); return; }
    if (d === '.' && disp.includes('.')) return;
    if (disp === '0' && d !== '.') setDisp(d);
    else setDisp(disp + d);
  };
  const chooseOp = (o: string) => {
    const curN = parseFloat(disp) || 0;
    if (stored !== null && op && !waiting) {
      const r = apply(stored, curN, op);
      setStored(r); setDisp(String(r));
      setExpr(String(r) + ' ' + o);
    } else {
      setStored(curN);
      setExpr(String(curN) + ' ' + o);
    }
    setOp(o); setWaiting(true);
  };
const equals = () => {
    if (stored === null || !op) return;
    const curN = parseFloat(disp) || 0;
    const r = apply(stored, curN, op);
    setExpr(`${stored} ${op} ${op === 'Ã·' && curN === 0 ? '(0)' : curN} =`);
    setDisp(String(r)); setStored(null); setOp(null); setWaiting(true);
    setHist((h) => [{ e: `${stored} ${op} ${curN}`, r: String(r) }, ...h].slice(0, 25));
  };
  const clear = () => { setDisp('0'); setExpr(''); setStored(null); setOp(null); setWaiting(false); };
  const back = () => { if (waiting) return; setDisp(disp.length > 1 ? disp.slice(0, -1) : '0'); };
  const pct = () => { setDisp(String((parseFloat(disp) || 0) / 100)); };
  const negate = () => { setDisp(String((parseFloat(disp) || 0) * -1)); };

  const btns: [string, string, () => void, string][] = [
    ['C', 'r', clear, ''],
    ['\u232B', 'r', back, ''],
    ['%', 'op', pct, 'op'],
    ['\u00F7', 'op', () => chooseOp('\u00F7'), 'op'],
    ['7', '', () => digit('7'), ''],
    ['8', '', () => digit('8'), ''],
    ['9', '', () => digit('9'), ''],
    ['\u00D7', 'op', () => chooseOp('\u00D7'), 'op'],
    ['4', '', () => digit('4'), ''],
    ['5', '', () => digit('5'), ''],
    ['6', '', () => digit('6'), ''],
    ['\u2212', 'op', () => chooseOp('\u2212'), 'op'],
    ['1', '', () => digit('1'), ''],
    ['2', '', () => digit('2'), ''],
    ['3', '', () => digit('3'), ''],
    ['+', 'op', () => chooseOp('+'), 'op'],
    ['\u00B1', 'r', negate, ''],
    ['0', '', () => digit('0'), ''],
    ['.', '', () => digit('.'), ''],
    ['=', 'eq', equals, 'eq'],
  ];
  return (
    <div>
      <div className="calc-tabs">
        {CALC_TOOLS.map((t) => (
          <button key={t.k} className={`calc-tab ${tool === t.k ? 'active' : ''}`} onClick={() => setTool(t.k)}>
            {t.icon} {t.label}
          </button>
        ))}
      </div>
      {tool === 'basic' ? (
        <>
      <div className="calc-screen">
        <div className="calc-expr">{expr}</div>
        <div className="calc-val">{disp}</div>
      </div>
      <div className="calc-grid">
        {btns.map(([label, , fn, cls], i) => (
          <button key={i} className={`calc-btn ${cls}`} onClick={fn}>{label}</button>
        ))}
      </div>
      <div className="sec-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span>HISTORY</span>
        {hist.length > 0 && <button className="btn" style={{ padding: '3px 10px', fontSize: 11 }} onClick={() => setHist([])}>Clear</button>}
      </div>
      {hist.length === 0
        ? <div className="muted" style={{ fontSize: 12, textAlign: 'center', padding: '8px 0' }}>History not saved.</div>
        : (
          <div className="panel inset" style={{ padding: '4px 12px' }}>
            {hist.map((h, i) => (
              <div key={i} className="stmt-row" onClick={() => setDisp(h.r)} style={{ cursor: 'pointer' }}>
                <div className="row-main"><div className="row-sub mono">{h.e} =</div></div>
                <span className="amt accent mono">{h.r}</span>
              </div>
            ))}
          </div>
        )}
        </>
      ) : tool === 'income' ? <ListCalc cur={ui.cur} title="Income" hint="Add each income you receive to see the total." tone="in" />
        : tool === 'expense' ? <ListCalc cur={ui.cur} title="Expense" hint="Add each expense to see what it all adds up to." tone="out" />
        : tool === 'split' ? <SplitCalc cur={ui.cur} />
        : tool === 'loan' ? <EmiCalc cur={ui.cur} />
        : <NetWorthCalc cur={ui.cur} />}
    </div>
  );
}

/* ================= HOME ================= */
function HomeScreen({ ui, name, netWorth, owedToYou, youOwe, totalAssets, onTile, greeting }: {
  ui: UI; name: string; netWorth: number; owedToYou: number; youOwe: number; totalAssets: number; onTile: (k: string) => void; greeting?: string;
}) {
  const { cur, S } = ui;
  const tiles = [
    { key: 'income', label: 'Income', icon: <TrendingUp size={20} /> },
    { key: 'expense', label: 'Expense', icon: <TrendingDown size={20} /> },
    { key: 'documents', label: 'Documents', icon: <FileText size={20} /> },
    { key: 'calculator', label: 'Calculator', icon: <Calculator size={20} /> },
    { key: 'assets', label: 'Assets', icon: <Gem size={20} />, gold: true },
    { key: 'network', label: 'Network', icon: <Users size={20} /> },
    { key: 'reminders', label: 'Reminders', icon: <Bell size={20} /> },
    { key: 'books', label: 'Chat Books', icon: <BookOpen size={20} /> },
  ];
  return (
    <>
      <div className="greet">
        <div className="g1">{greeting ?? S.greeting},</div>
        <div className="g2">{name.split(' ')[0]}</div>
      </div>

      <div className="networth">
        <div className="nw-label">{S.networth.toUpperCase()}</div>
        <div className="nw-value">{(netWorth < 0 ? '\u2212' : '') + fmt(cur, netWorth)}</div>
        <div className="nw-cols">
          <div className="nw-col">
            <div className="l"><ArrowDownRight size={12} color={light.success} /> {S.owed}</div>
            <div className="v green">{fmt(cur, owedToYou)}</div>
          </div>
          <div className="nw-col">
            <div className="l"><ArrowUpRight size={12} color={light.danger} /> {S.owe}</div>
            <div className="v red">{fmt(cur, youOwe)}</div>
          </div>
          <div className="nw-col">
            <div className="l"><Gem size={12} color={light.gold} /> Assets</div>
            <div className="v gold">{fmt(cur, totalAssets)}</div>
          </div>
        </div>
      </div>

      <SectionLabel>QUICK ACCESS</SectionLabel>
      <div className="grid2">
        {tiles.map((t) => (
          <button key={t.key} className="tile" onClick={() => onTile(t.key)}>
            <span className={`tile-ico ${t.gold ? 'gold' : ''}`}>{t.icon}</span>
            {t.label}
          </button>
        ))}
      </div>
    </>
  );
}

/* ================= CHAT BOOKS ================= */
const BOOK_THEMES = [
  { emoji: '📒', color: '#6C7CE0' },
  { emoji: '📔', color: '#E8A25C' },
  { emoji: '📕', color: '#E05B5B' },
  { emoji: '📘', color: '#3AA0B8' },
  { emoji: '📗', color: '#58A86B' },
  { emoji: '📙', color: '#B4884D' },
  { emoji: '📓', color: '#9B6CFF' },
  { emoji: '📖', color: '#E0789B' },
  { emoji: '🗒️', color: '#6B7280' },
  { emoji: '🔖', color: '#D9B679' },
];

function BookSetupModal({ initial, onSave, onDelete, onClose }: {
  initial: { name: string; emoji: string; color: string; kind?: 'book' | 'diary' };
  onSave: (d: { name: string; emoji: string; color: string; kind: 'book' | 'diary' }) => void;
  onDelete?: () => void; onClose: () => void;
}) {
  const [name, setName] = useState(initial.name);
  const [kind, setKind] = useState<'book' | 'diary'>(initial.kind ?? 'book');
  const [theme, setTheme] = useState(
    initial.emoji && initial.color
      ? BOOK_THEMES.findIndex((t) => t.emoji === initial.emoji && t.color === initial.color)
      : initial.color ? BOOK_THEMES.findIndex((t) => t.color === initial.color) : 0
  );
  const cur = BOOK_THEMES[Math.max(0, theme)];
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ fontSize: 16, display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
          <BookOpen size={16} color="var(--accent)" /> {onDelete ? 'Customize book' : 'New book'}
        </h3>
        <div className="muted" style={{ fontSize: 12.5, marginBottom: 12 }}>Choose a book or a diary, give it a name and pick a look.</div>
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <button className={`chip ${kind === 'book' ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => setKind('book')}>Book</button>
          <button className={`chip ${kind === 'diary' ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => setKind('diary')}>Diary</button>
        </div>
        <div className="book-prev" style={{ background: cur.color }}>
          <span style={{ fontSize: 26 }}>{cur.emoji}</span>
          <div style={{ fontSize: 14, fontWeight: 700, fontFamily: 'Sora', textAlign: 'center' }}>{name.trim() || 'Your book'}</div>
        </div>
        <input className="input block" placeholder="Book name" value={name} onChange={(e) => setName(e.target.value)} style={{ margin: '12px 0' }} />
        <div className="sec-title" style={{ margin: '6px 0 6px' }}>CHOOSE A LOOK</div>
        <div className="theme-grid">
          {BOOK_THEMES.map((t, i) => (
            <button key={t.emoji} className={`theme ${theme === i ? 'active' : ''}`} style={{ background: t.color }} onClick={() => setTheme(i)} aria-label={t.emoji}>
              <span>{t.emoji}</span>
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
          <button className="btn accent" style={{ flex: 1 }} disabled={!name.trim()} onClick={() => onSave({ name: name.trim(), emoji: cur.emoji, color: cur.color, kind })}>{onDelete ? 'Save' : 'Create book'}</button>
          <button className="btn" onClick={onClose}>Cancel</button>
          {onDelete && <button className="icon-btn" style={{ color: 'var(--danger)' }} onClick={onDelete} title="Delete book"><Trash2 size={16} /></button>}
        </div>
      </div>
    </div>
  );
}

function BooksScreen({ ui, books, setBooks, activeBook, setActiveBook }: {
  ui: UI; books: Book[]; setBooks: Dispatch<SetStateAction<Book[]>>; activeBook: number | null; setActiveBook: (id: number | null) => void;
}) {
  const { showToast } = ui;
  const [noteDraft, setNoteDraft] = useState('');
  const [recording, setRecording] = useState(false);
  const [setup, setSetup] = useState<{ mode: 'new' } | { mode: 'edit'; id: number } | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recStream = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLInputElement>(null);
  const imgChangeRef = useRef<HTMLInputElement>(null);
  const [imgChangeIdx, setImgChangeIdx] = useState<number | null>(null);
  const [viewImg, setViewImg] = useState<string | null>(null);
  const [diaryDate, setDiaryDate] = useState(todayIso());
  const [diaryMonth, setDiaryMonth] = useState(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
  const [calendarOpen, setCalendarOpen] = useState(false);
  const diaryEntriesRef = useRef<HTMLDivElement>(null);
  const book = books.find((b) => b.id === activeBook);

  const blobToDataURL = (blob: Blob): Promise<string> =>
    new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result));
      fr.onerror = rej;
      fr.readAsDataURL(blob);
    });

  const addNote = (n: Note) => {
    setBooks((bs) => bs.map((b) => b.id === book!.id ? { ...b, notes: [...b.notes, n] } : b));
  };

  const deleteNote = (idx: number) => {
    if (!book) return;
    if (!window.confirm('Delete this entry?')) return;
    const id = book.id;
    setBooks((bs) => bs.map((b) => b.id === id ? { ...b, notes: b.notes.filter((_, i) => i !== idx) } : b));
    showToast('Entry deleted');
  };

  const saveMemo = (url: string, secs: number) => {
    addNote({ text: 'Audio memo', audio: true, url, dur: secs >= 60 ? Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0') + ' min' : secs + 's', ...(book?.kind === 'diary' ? { date: diaryDate } : {}) });
  };

  const startRecord = async () => {
    if (recording) return;
    if (Capacitor.getPlatform() === 'android') {
      try {
        await AudioRecorder.start();
        setRecording(true);
        showToast('Recording - tap the mic to stop');
      } catch {
        setRecording(false);
        showToast('Could not start the microphone');
      }
      return;
    }
    if (typeof MediaRecorder === 'undefined') { showToast('Recorder not available in this browser'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recStream.current = stream;
      const mr = new MediaRecorder(stream);
      recRef.current = mr;
      chunksRef.current = [];
      const t0 = Date.now();
      mr.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunksRef.current.push(ev.data); };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const type = mr.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type });
        const secs = Math.round((Date.now() - t0) / 1000);
        setRecording(false);
        if (blob.size < 200) { showToast('Memo too short - nothing saved'); return; }
        try {
          saveMemo(await blobToDataURL(blob), secs);
          showToast('Audio memo saved');
        } catch { showToast('Could not save audio'); }
      };
      mr.start();
      setRecording(true);
      showToast('Recording... tap the mic again to stop');
    } catch {
      setRecording(false);
      showToast('Could not start the microphone');
    }
  };

  const stopRecord = async () => {
    if (Capacitor.getPlatform() === 'android') {
      try {
        const r = await AudioRecorder.stop();
        setRecording(false);
        saveMemo(r.dataUrl, Math.max(1, Math.round(r.lengthMs / 1000)));
        showToast('Audio memo saved');
      } catch {
        setRecording(false);
        showToast('Could not save audio');
      }
      return;
    }
    if (recRef.current && recRef.current.state !== 'inactive') recRef.current.stop();
  };
  const onMic = () => { if (recording) stopRecord(); else startRecord(); };

  const onPickFile = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const fr = new FileReader();
    fr.onload = () => {
      addNote({ text: f.name.replace(/\.[^.]+$/, '') || 'Audio note', audio: true, url: String(fr.result) });
      showToast('Audio added to book');
    };
    fr.onerror = () => showToast('Could not read that audio file');
    fr.readAsDataURL(f);
  };

  const onPickImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const url = await scaleImageFile(f, 900);
      addNote({ text: f.name.replace(/\.[^.]+$/, '') || 'Photo', img: url });
      showToast('Image added to book');
    } catch {
      showToast('Could not read that image');
    }
  };

  const saveSetup = (d: { name: string; emoji: string; color: string; kind: 'book' | 'diary' }) => {
    if (setup && setup.mode === 'edit') {
      setBooks((bs) => bs.map((b) => b.id === setup.id ? { ...b, ...d } : b));
      showToast('Book updated');
    } else {
      if (books.length >= 10) { showToast('Limit of 10 books reached.'); setSetup(null); return; }
      setBooks((bs) => [...bs, { id: Date.now(), name: d.name, emoji: d.emoji, color: d.color, kind: d.kind, notes: [] }]);
      showToast('Book created');
    }
    setSetup(null);
  };

  const deleteBook = () => {
    if (!setup || setup.mode !== 'edit') return;
    if (!window.confirm('Delete this book and all its entries?')) return;
    const id = setup.id;
    setBooks((bs) => bs.filter((b) => b.id !== id));
    if (activeBook === id) setActiveBook(null);
    setSetup(null);
    showToast('Book deleted');
  };

  const openEdit = (id: number, e: MouseEvent) => {
    e.stopPropagation();
    setSetup({ mode: 'edit', id });
  };

  if (book && book.kind === 'diary') {
    const [y, m] = diaryMonth.split('-').map(Number);
    const firstDay = new Date(y, m - 1, 1).getDay();
    const daysInMonth = new Date(y, m, 0).getDate();
    const cells: (number | null)[] = [];
    for (let i = 0; i < firstDay; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    const dayStr = (d: number) => `${diaryMonth}-${String(d).padStart(2, '0')}`;
    const dayNotes = book.notes.filter((n) => n.date === diaryDate);
    const hasNote = (d: number) => book.notes.some((n) => n.date === dayStr(d));
    const prevMonth = () => {
      const dt = new Date(y, m - 2, 1);
      setDiaryMonth(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`);
    };
    const nextMonth = () => {
      const dt = new Date(y, m, 1);
      setDiaryMonth(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`);
    };
    return (
      <>
        <div className="overlay-head" style={{ padding: '4px 0 10px' }}>
          <IconBtn onClick={() => setActiveBook(null)}><ChevronLeft size={18} /></IconBtn>
          <h2 style={{ fontSize: 17, display: 'flex', gap: 8, alignItems: 'center' }}>
            <span>{book.emoji || 'ðŸ“”'}</span>{book.name} <span className="muted" style={{ fontSize: 12 }}>(Diary)</span>

          </h2>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <button className="btn" onClick={() => setCalendarOpen((v) => !v)}>Calendar</button>
          <div style={{ fontWeight: 600 }}>{diaryDate}</div>
        </div>
        {calendarOpen && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <button className="btn" onClick={prevMonth}>&lt;</button>
              <div style={{ fontWeight: 600 }}>{new Date(y, m - 1, 1).toLocaleString('default', { month: 'long', year: 'numeric' })}</div>
              <button className="btn" onClick={nextMonth}>&gt;</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, marginBottom: 12 }}>
              {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
                <div key={i} className="muted" style={{ textAlign: 'center', fontSize: 11 }}>{d}</div>
              ))}
              {cells.map((d, i) => (
                d === null ? <div key={`e${i}`} /> : (
                  <button key={d} onClick={() => { setDiaryDate(dayStr(d)); setCalendarOpen(false); setTimeout(() => { diaryEntriesRef.current?.scrollTo({ top: 0, behavior: 'smooth' }); }, 50); }}
                    style={{ padding: '6px 2px', borderRadius: 8, border: 'none', cursor: 'pointer', background: diaryDate === dayStr(d) ? 'var(--accent)' : 'var(--panel)', color: diaryDate === dayStr(d) ? 'var(--accentText)' : 'var(--text)', fontSize: 12, position: 'relative' }}>
                    {d}
                    {hasNote(d) && <span style={{ position: 'absolute', bottom: 2, left: '50%', transform: 'translateX(-50%)', width: 4, height: 4, borderRadius: '50%', background: diaryDate === dayStr(d) ? 'var(--accentText)' : 'var(--accent)' }} />}
                  </button>
                )
              ))}
            </div>
          </>
        )}
        <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>Entries for {diaryDate}</div>
        <div ref={diaryEntriesRef} style={{ flex: 1, overflowY: 'auto', marginBottom: 10 }}>
          {dayNotes.length === 0 && <div className="empty">No entries for this day.</div>}
          {dayNotes.map((n, i) => (
            <div key={i} className="note">
              {n.img && <img className="note-img" src={n.img} alt="photo" style={{ cursor: 'pointer' }} onClick={() => setViewImg(n.img || null)} />}
              <div style={{ flex: 1 }}>{n.text}</div>
              {n.audio && n.url && <audio controls src={n.url} preload="none" style={{ width: '100%', marginTop: 6 }} />}
              <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                {!n.img && <button className="btn" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => { const nv = window.prompt(n.audio ? 'Audio name' : 'Entry text', n.text); if (nv !== null) setBooks((bs) => bs.map((b) => b.id === book.id ? { ...b, notes: b.notes.map((x) => x === n ? { ...x, text: nv || x.text } : x) } : b)); }}>{n.audio ? 'Audio name' : 'Edit text'}</button>}
                {n.img && <button className="btn" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => { const nv = window.prompt('Image name', n.text); if (nv !== null) setBooks((bs) => bs.map((b) => b.id === book.id ? { ...b, notes: b.notes.map((x) => x === n ? { ...x, text: nv || x.text } : x) } : b)); }}>Rename</button>}
                {n.img && <button className="btn" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => { setImgChangeIdx(book.notes.indexOf(n)); imgChangeRef.current?.click(); }}>Change</button>}
                <IconBtn label="Delete entry" onClick={() => {
                  if (!window.confirm('Delete this entry?')) return;
                  setBooks((bs) => bs.map((b) => b.id === book.id ? { ...b, notes: b.notes.filter((x) => x !== n) } : b));
                  showToast('Entry deleted');
                }}><Trash2 size={15} /></IconBtn>
              </div>
            </div>
          ))}
        </div>
        <textarea className="input" placeholder="Write a diary entry..." value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} />
        <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
          <button className="btn accent" style={{ flex: 1 }} onClick={() => {
            if (!noteDraft.trim()) return;
            addNote({ text: noteDraft.trim(), date: diaryDate });
            setNoteDraft(''); showToast('Entry saved');
          }}>Save entry</button>
          <button className="icon-btn" onClick={onMic} title={recording ? 'Stop recording' : 'Record audio memo'} style={recording ? { color: 'var(--danger)' } : undefined}>
            {recording ? <Loader2 size={18} className="spin" /> : <Mic size={18} />}
          </button>
          <button className="icon-btn" onClick={() => fileRef.current?.click()} title="Add audio file"><Upload size={18} /></button>
          <button className="icon-btn" onClick={() => imgRef.current?.click()} title="Add photo"><ImagePlus size={18} /></button>
        </div>
        {recording && <div className="center muted" style={{ marginTop: 8, fontSize: 12.5 }}>Recording - tap the mic to stop and save</div>}
        <input ref={fileRef} type="file" accept="audio/*" hidden onChange={(e) => {
          const f = e.target.files?.[0]; e.target.value = '';
          if (!f) return;
          const fr = new FileReader();
          fr.onload = () => { addNote({ text: f.name.replace(/\.[^.]+$/, '') || 'Audio note', audio: true, url: String(fr.result), date: diaryDate }); showToast('Audio added to diary'); };
          fr.onerror = () => showToast('Could not read that audio file');
          fr.readAsDataURL(f);
        }} />
        <input ref={imgRef} type="file" accept="image/*" hidden onChange={async (e) => {
          const f = e.target.files?.[0]; e.target.value = '';
          if (!f) return;
          try {
            const url = await scaleImageFile(f, 900);
            addNote({ text: f.name.replace(/\.[^.]+$/, '') || 'Photo', img: url, date: diaryDate });
            showToast('Image added');
          } catch { showToast('Could not read that image'); }
        }} />
        {viewImg && (
          <div className="modal-back" onClick={() => setViewImg(null)} style={{ zIndex: 9999 }}>
            <img src={viewImg} alt="photo" style={{ maxWidth: '90vw', maxHeight: '90vh', borderRadius: 12 }} onClick={(e) => e.stopPropagation()} />
          </div>
        )}
      </>
    );
  }

  if (book) {
    return (
      <>
        <div className="overlay-head" style={{ padding: '4px 0 10px' }}>
          <IconBtn onClick={() => setActiveBook(null)}><ChevronLeft size={18} /></IconBtn>
          <h2 style={{ fontSize: 17, display: 'flex', gap: 8, alignItems: 'center' }}>
            <span>{book.emoji || 'ðŸ“”'}</span>{book.name}

          </h2>
        </div>
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {book.notes.length === 0 && <div className="empty">No entries yet - write, record, add an audio or photo below.</div>}
          {book.notes.map((n, i) => (
            <div key={i} className={`note ${n.audio ? 'audio' : ''}`}>
               {n.img
                ? (
                  <>
                    <img className="note-img" src={n.img} alt="photo" style={{ cursor: 'pointer' }} onClick={() => setViewImg(n.img || null)} />
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                      <div style={{ flex: 1 }}>{n.text}</div>
                      <button className="btn" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => { const nv = window.prompt('Image name', n.text); if (nv !== null) setBooks((bs) => bs.map((b) => b.id === book!.id ? { ...b, notes: b.notes.map((x, idx) => idx === i ? { ...x, text: nv || x.text } : x) } : b)); }}>Rename</button>
                      <button className="btn" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => { setImgChangeIdx(i); imgChangeRef.current?.click(); }}>Change</button>
                      <IconBtn label="Delete entry" onClick={() => deleteNote(i)}><Trash2 size={15} /></IconBtn>
                    </div>
                  </>
                )
                : n.audio
                  ? (
                    <>
                      <Volume2 size={15} />
                      {n.url ? <audio controls src={n.url} preload="none" style={{ flex: 1, minWidth: 0 }} /> : <span style={{ flex: 1 }}>{n.text}</span>}
                      {n.dur && <span className="muted" style={{ fontSize: 11 }}>{n.dur}</span>}
                      <IconBtn label="Delete entry" onClick={() => deleteNote(i)}><Trash2 size={15} /></IconBtn>
                    </>
                  )
                  : (
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                      <div style={{ flex: 1 }}>{n.text}</div>
                      <IconBtn label="Delete entry" onClick={() => deleteNote(i)}><Trash2 size={15} /></IconBtn>
                    </div>
                  )}
            </div>
          ))}
        </div>
        <textarea className="input" placeholder="Write a note..." value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} />
        <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
          <button className="btn accent" style={{ flex: 1 }} onClick={() => {
            if (!noteDraft.trim()) return;
            addNote({ text: noteDraft.trim() });
            setNoteDraft(''); showToast('Note saved');
          }}>Save note</button>
          <button className="icon-btn" onClick={onMic} title={recording ? 'Stop recording' : 'Record audio memo'} style={recording ? { color: 'var(--danger)' } : undefined}>
            {recording ? <Loader2 size={18} className="spin" /> : <Mic size={18} />}
          </button>
          <button className="icon-btn" onClick={() => fileRef.current?.click()} title="Add audio file"><Upload size={18} /></button>
          <button className="icon-btn" onClick={() => imgRef.current?.click()} title="Add photo"><ImagePlus size={18} /></button>
        </div>
        {recording && <div className="center muted" style={{ marginTop: 8, fontSize: 12.5 }}>Recording - tap the mic to stop and save</div>}
        <input ref={fileRef} type="file" accept="audio/*" hidden onChange={onPickFile} />
        <input ref={imgRef} type="file" accept="image/*" hidden onChange={onPickImage} />
        <input ref={imgChangeRef} type="file" accept="image/*" hidden onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f || imgChangeIdx === null || !book) return;
          try {
            const url = await scaleImageFile(f, 900);
            const idx = imgChangeIdx;
            setBooks((bs) => bs.map((b) => b.id === book.id ? { ...b, notes: b.notes.map((n, i) => i === idx ? { ...n, img: url } : n) } : b));
            showToast('Image updated');
          } catch { showToast('Could not read that image'); }
          setImgChangeIdx(null);
        }} />
      {viewImg && (
        <div className="modal-back" onClick={() => setViewImg(null)} style={{ zIndex: 9999 }}>
          <img src={viewImg} alt="photo" style={{ maxWidth: '90vw', maxHeight: '90vh', borderRadius: 12 }} onClick={(e) => e.stopPropagation()} />
        </div>
      )}
      </>
    );
  }
  return (
    <>
      <div className="book-grid">
        {books.map((b) => (
          <div key={b.id} className="book-card" onClick={() => setActiveBook(b.id)} style={b.color ? { borderTopColor: b.color } : undefined}>
            <span style={{ fontSize: 26 }}>{b.emoji || 'ðŸ“”'}</span>
            {b.name}
            <span className="muted" style={{ fontSize: 11 }}>{b.notes.length} entries</span>
            <button className="book-edit" onClick={(e) => openEdit(b.id, e)} title="Customize book"><Pencil size={13} /></button>
          </div>
        ))}
      </div>
      <button className="btn accent block" style={{ marginTop: 16, boxShadow: 'none' }} onClick={() => setSetup({ mode: 'new' })}>
        <Plus size={16} style={{ verticalAlign: -3 }} /> New book
      </button>
      {books.length >= 10 && <div className="empty">Limit of 10 books reached.</div>}
      {setup && (
        <BookSetupModal
            initial={setup.mode === 'edit'
              ? { name: books.find((b) => b.id === setup.id)?.name ?? '', emoji: books.find((b) => b.id === setup.id)?.emoji ?? '', color: books.find((b) => b.id === setup.id)?.color ?? '', kind: books.find((b) => b.id === setup.id)?.kind ?? 'book' }
              : { name: '', emoji: '', color: '', kind: 'book' }}
          onSave={saveSetup}
          onDelete={setup.mode === 'edit' ? deleteBook : undefined}
          onClose={() => setSetup(null)}
        />
      )}
    </>
  );
}

/* ================= REMINDERS ================= */
function RemindersScreen({ reminders, addingReminder, setAddingReminder, newReminder, setNewReminder, onAdd, onDelete, onEdit }: {
  reminders: Reminder[];
  addingReminder: boolean; setAddingReminder: (v: boolean) => void;
  newReminder: { title: string; date: string; note: string; time: string; repeat: 'none' | 'daily' | 'weekly' | 'monthly' }; setNewReminder: Dispatch<SetStateAction<{ title: string; date: string; note: string; time: string; repeat: 'none' | 'daily' | 'weekly' | 'monthly' }>>;
  onAdd: () => void; onDelete: (id: number) => void; onEdit?: (r: Reminder) => void;
}) {
  if (addingReminder) {
    return (
      <>
        <div className="overlay-head" style={{ padding: '4px 0 10px' }}>
        <IconBtn onClick={() => setAddingReminder(false)}><ChevronLeft size={18} /></IconBtn>
        <h2 style={{ fontSize: 17 }}>New reminder</h2>
        </div>
        <input className="input" placeholder="Title" value={newReminder.title} onChange={(e) => setNewReminder({ ...newReminder, title: e.target.value })} style={{ marginBottom: 10 }} />
        <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
          <input className="input" type="date" value={newReminder.date} onChange={(e) => setNewReminder({ ...newReminder, date: e.target.value })} style={{ flex: 1 }} />
          <input className="input" type="time" value={newReminder.time} onChange={(e) => setNewReminder({ ...newReminder, time: e.target.value })} style={{ width: 118 }} />
        </div>
        <textarea className="input" placeholder="Reason / note" value={newReminder.note} onChange={(e) => setNewReminder({ ...newReminder, note: e.target.value })} />
        <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center' }}>
          <span className="muted" style={{ fontSize: 12 }}>Repeat:</span>
          <select className="input" value={newReminder.repeat} onChange={(e) => {
            const rep = e.target.value as 'none' | 'daily' | 'weekly' | 'monthly';
            let nextDate = newReminder.date;
            if (rep !== 'none' && nextDate) {
              const dt = new Date(nextDate + 'T00:00:00');
              if (rep === 'daily') dt.setDate(dt.getDate() + 1);
              else if (rep === 'weekly') dt.setDate(dt.getDate() + 7);
              else if (rep === 'monthly') dt.setMonth(dt.getMonth() + 1);
              nextDate = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
            }
            setNewReminder({ ...newReminder, repeat: rep, date: nextDate || newReminder.date });
          }} style={{ flex: 1 }}>
            <option value="none">None</option>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
          </select>
        </div>
        <div className="muted" style={{ fontSize: 11, marginTop: 8 }}>You will get an app notification on the day before, then on the date at the set time.</div>
        <button className="btn accent block" style={{ marginTop: 12 }} onClick={onAdd}>Save reminder</button>
      </>
    );
  }
  return (
    <>
       {reminders.map((r) => (
         <div key={r.id} className="panel" style={{ marginBottom: 12, display: 'flex', gap: 12, alignItems: 'center', cursor: 'pointer' }} onClick={() => onEdit?.(r)}>
           <span className="row-ico"><Bell size={16} /></span>
           <div className="row-main">
             <div className="row-title">{r.title}</div>
             <div className="row-sub mono">{r.date}{r.time ? `  \u2022  ${r.time}` : ''}{r.repeat && r.repeat !== 'none' ? `  \u2022  ${r.repeat}` : ''}</div>
             {r.note && <div className="row-sub">{r.note}</div>}
           </div>
           <button className="icon-btn" style={{ width: 30, height: 30 }} onClick={(e) => { e.stopPropagation(); onDelete(r.id); }}>
             <Trash2 size={14} color="var(--danger)" />
           </button>
         </div>
       ))}
       <button className="btn block" style={{ marginTop: 6 }} onClick={() => setAddingReminder(true)}>
         <Plus size={15} style={{ verticalAlign: -2 }} /> New reminder
       </button>
    </>
  );
}

/* ================= ASSETS ================= */
function AssetsScreen({ ui, assets, setAssets, activeCat, setActiveCat, geminiKey }: {
  ui: UI; assets: Asset[]; setAssets: Dispatch<SetStateAction<Asset[]>>; activeCat: string; setActiveCat: (c: string) => void; geminiKey: string;
}) {
  const { cur, showToast } = ui;
  const curCode = ui.curCode;
  const log = ui.log;
  const [aiEstimate, setAiEstimate] = useState<{ id: number; value: number; why?: string; src?: 'ai' | 'live' | 'local' } | null>(null);
  const [photo, setPhoto] = useState<{ img: string; name: string; value: string; details: Record<string, string> } | null>(null);
  const [detail, setDetail] = useState<Asset | null>(null);
  const [detailEst, setDetailEst] = useState<number | null>(null);
  const [detailWhy, setDetailWhy] = useState<string | null>(null);
  const [detailSrc, setDetailSrc] = useState<'ai' | 'live' | 'local' | null>(null);
  const [viewImg, setViewImg] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const list = assets.filter((a) => a.cat === activeCat);
  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const img = await scaleImageFile(f, 900);
      setPhoto({ img, name: f.name.replace(/\.[^.]+$/, ''), value: '', details: {} });
    } catch {
      setPhoto({ img: '', name: f.name.replace(/\.[^.]+$/, ''), value: '', details: {} });
    }
  };

  const fetchLiveMetalPrice = async (metal: 'gold' | 'silver'): Promise<number> => {
    const res = await fetch(`https://xaus.com/api/v1/spot?currency=${encodeURIComponent(curCode || 'USD')}&unit=gram&compact=1`);
    if (!res.ok) throw new Error('price');
    const j = await res.json();
    if (metal === 'gold') return Number(j?.xau?.price);
    const silverUsdOz = Number(j?.silver_usd_oz);
    const fx = Number(j?.fx_rate) || 1;
    return (silverUsdOz / 31.1035) * fx;
  };

  const estimateValue = async () => {
    if (!photo) return;
    if (activeCat === 'Gold' || activeCat === 'Silver') {
      setAiBusy(true);
      try {
        const metal = activeCat === 'Gold' ? 'gold' : 'silver';
        const pricePerGram = await fetchLiveMetalPrice(metal);
        const purity = metalPurityFactor(activeCat, photo.details || {});
        const eff = pricePerGram * (purity?.factor ?? 1);
        const w = parseFloat(String(photo.details?.weight || ''));
        const pureNote = purity ? `${purity.label} purity` : 'pure metal rate';
        if (!isNaN(w) && w > 0) {
          setPhoto((p) => p ? { ...p, value: String(Math.round(w * eff)) } : p);
          showToast(`Live ${activeCat} price (${pureNote}) applied: ${fmt(cur, Math.round(eff))}/g`);
        } else {
          showToast(`Live ${activeCat} price (${pureNote}): ${fmt(cur, Math.round(eff))}/g. Enter weight for total.`);
        }
      } catch (e) {
        showToast('Could not fetch live metal price: ' + (e instanceof Error ? e.message : String(e)));
      } finally {
        setAiBusy(false);
      }
      return;
    }
    if (!geminiKey.trim()) {
      const temp: Asset = { id: 0, cat: activeCat, name: photo.name.trim() || `New ${activeCat} item`, value: parseFloat(photo.value) || 0, weight: photo.details?.weight || '', details: JSON.stringify(photo.details || {}) };
      const est = localAssetEstimate(temp, cur);
      if (est) {
        setPhoto((p) => p ? { ...p, value: String(est.value) } : p);
        showToast('Local estimate filled. Connect a Gemini key for live AI pricing.');
      } else {
        showToast('Add the item value first, or connect a Gemini key for AI pricing');
      }
      return;
    }
    setAiBusy(true);
    try {
      const temp: Asset = { id: 0, cat: activeCat, name: photo.name.trim() || `New ${activeCat} item`, value: parseFloat(photo.value) || 0, weight: photo.details?.weight || '', details: JSON.stringify(photo.details || {}) };
      const ans = await askGemini(geminiKey.trim(), assetValuationPrompt(temp, curCode), { incomes: [], expenses: [], people: [], assets: [temp], wallet: 0, cur });
      const parsed = parseValuationAnswer(ans);
      if (parsed) {
        setPhoto((p) => p ? { ...p, value: String(parsed.value) } : p);
        showToast(parsed.why ? `AI: ${parsed.why}` : 'AI estimated value filled');
      } else {
        showToast('Could not read the AI value');
      }
    } catch (e) {
      showToast(geminiErrorMessage(e));
    } finally {
      setAiBusy(false);
    }
  };

  const aiValue = async (a: Asset) => {
    if (a.cat === 'Gold' || a.cat === 'Silver') {
      setAiBusy(true);
      try {
        const metal = a.cat === 'Gold' ? 'gold' : 'silver';
        const pricePerGram = await fetchLiveMetalPrice(metal);
        let d: Record<string, string> = {};
        try { d = a.details ? JSON.parse(a.details) : {}; } catch { d = {}; }
        const purity = metalPurityFactor(a.cat, d);
        const eff = pricePerGram * (purity?.factor ?? 1);
        const pureNote = purity ? `${purity.label} purity` : 'pure metal rate';
        const w = parseFloat(String(a.weight || d.weight || ''));
        if (!isNaN(w) && w > 0) {
          const v = Math.round(w * eff);
          setAssets((as) => as.map((x) => x.id === a.id ? { ...x, value: v } : x));
          setDetail((x) => x && x.id === a.id ? { ...x, value: v } : x);
          setAiEstimate({ id: a.id, value: v, why: `Live ${a.cat.toLowerCase()} rate (${pureNote}) ${fmt(cur, Math.round(eff))}/g x ${w} g`, src: 'live' });
          setDetailEst(v);
          setDetailWhy(`Live ${a.cat.toLowerCase()} rate (${pureNote}) ${fmt(cur, Math.round(eff))}/g x ${w} g`);
          setDetailSrc('live');
          showToast(`${a.cat} value updated to ${fmt(cur, v)} (live price, ${pureNote})`);
        } else {
          setAiEstimate({ id: a.id, value: Math.round(eff), why: `Live ${a.cat.toLowerCase()} rate per gram (${pureNote})`, src: 'live' });
          setDetailEst(Math.round(eff));
          setDetailWhy(`Live ${a.cat.toLowerCase()} rate per gram (${pureNote})`);
          setDetailSrc('live');
          showToast(`Live ${a.cat} price (${pureNote}): ${fmt(cur, Math.round(eff))}/g. Add weight for total.`);
        }
      } catch (e) {
        showToast('Could not fetch live metal price: ' + (e instanceof Error ? e.message : String(e)));
      } finally {
        setAiBusy(false);
      }
      return;
    }
    if (geminiKey.trim()) {
      setAiBusy(true);
      try {
        const ans = await askGemini(geminiKey.trim(), assetValuationPrompt(a, curCode), { incomes: [], expenses: [], people: [], assets: [a], wallet: 0, cur });
        const parsed = parseValuationAnswer(ans);
        if (parsed) {
          const v = parsed.value;
          setAssets((as) => as.map((x) => x.id === a.id ? { ...x, value: v } : x));
          setDetail((x) => x && x.id === a.id ? { ...x, value: v } : x);
          setAiEstimate({ id: a.id, value: v, why: parsed.why || undefined, src: 'ai' });
          setDetailEst(v);
          setDetailWhy(parsed.why || null);
          setDetailSrc('ai');
          showToast('Asset value updated to ' + fmt(cur, v));
        }
        else showToast('Could not read the AI value');
      } catch (e) { showToast(geminiErrorMessage(e)); }
      finally { setAiBusy(false); }
    } else {
      const est = localAssetEstimate(a, cur);
      if (!est) {
        showToast('Add the item value first, or connect a Gemini key for AI pricing');
        return;
      }
      setAiEstimate({ id: a.id, value: est.value, why: est.why, src: 'local' });
      setDetailEst(est.value);
      setDetailWhy(est.why);
      setDetailSrc('local');
      showToast('Local estimate shown. Connect a Gemini key for live AI pricing.');
    }
  };

  if (detail) {
    return (
      <>
        <div className="overlay-head" style={{ padding: '4px 0 10px' }}>
          <IconBtn onClick={() => { setDetail(null); setDetailEst(null); setDetailWhy(null); setDetailSrc(null); }}><ChevronLeft size={18} /></IconBtn>
          <h2 style={{ fontSize: 17 }}>{detail.name}</h2>
        </div>
        {detail.img ? <img src={detail.img} alt={detail.name} className="photo-prev" style={{ width: '100%', borderRadius: 14, cursor: 'pointer' }} onClick={() => setViewImg(detail.img || null)} /> : (
          <div className="panel" style={{ padding: 22, textAlign: 'center' }}><Gem size={26} color="var(--gold)" /></div>
        )}
        {detailEst != null ? (
          <div className="note" style={{ marginTop: 8 }}>
            <strong>{detailSrc === 'local' ? 'Local estimate if sold today' : detailSrc === 'live' ? 'Live metal value today' : 'AI value if sold today'}:</strong> {fmt(cur, detailEst)}
            {detailWhy && <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{detailWhy}</div>}
            <button className="btn" style={{ marginTop: 8, padding: '4px 10px', fontSize: 12 }} disabled={aiBusy} onClick={() => aiValue(detail)}>
              {aiBusy ? <Loader2 size={12} className="spin" style={{ verticalAlign: -2 }} /> : <Sparkles size={12} style={{ verticalAlign: -2 }} />} Check details again
            </button>
          </div>
        ) : (
          <button className="btn accent block" style={{ marginTop: 12 }} disabled={aiBusy} onClick={() => aiValue(detail)}>
            {aiBusy ? <Loader2 size={14} className="spin" style={{ verticalAlign: -2 }} /> : <Sparkles size={14} style={{ verticalAlign: -2 }} />} Ask AI its exact value
          </button>
        )}

         <div className="panel" style={{ marginTop: 12, padding: '6px 12px' }}>
           <div className="stmt-row"><div className="row-title">Category</div><span className="amt">{detail.cat}</span></div>
           {detail.weight && <div className="stmt-row"><div className="row-title">Weight</div><span className="amt">{detail.weight} g</span></div>}
            {(() => { try { const d = detail.details ? JSON.parse(detail.details) : {}; return Object.entries(d).filter(([k, v]) => k.toLowerCase() !== 'weight' && String(v ?? '').trim() !== '').map(([k, v]) => <div key={k} className="stmt-row"><div className="row-title">{k.charAt(0).toUpperCase() + k.slice(1)}</div><span className="amt">{String(v)}</span></div>); } catch { return null; } })()}
           <div className="stmt-row"><div className="row-title">Logged value</div><span className="amt accent">{fmt(cur, detail.value)}</span></div>
         </div>
       {viewImg && (
         <div className="modal-back" onClick={() => setViewImg(null)} style={{ zIndex: 9999 }}>
           <img src={viewImg} alt="asset" style={{ maxWidth: '90vw', maxHeight: '90vh', borderRadius: 12 }} onClick={(e) => e.stopPropagation()} />
         </div>
       )}
       </>
     );
   }

  return (
    <>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
        {ASSET_CATS.map((c) => (
          <button key={c} className={`chip ${activeCat === c ? 'active' : ''}`} onClick={() => { setActiveCat(c); setAiEstimate(null); }}>{c}</button>
        ))}
      </div>
      {photo && (
        <div className="panel" style={{ marginBottom: 14 }}>
          {photo.img && <img src={photo.img} alt="asset" className="photo-prev" />}
          <input className="input" placeholder={`Name (${activeCat})`} value={photo.name} onChange={(e) => setPhoto({ ...photo, name: e.target.value })} style={{ marginTop: 10 }} />
           {(ASSET_FIELDS[activeCat] || []).map((f) => (
             <input key={f.key} className="input" placeholder={f.label + (f.placeholder ? ` (${f.placeholder})` : '')} value={photo.details[f.key] || ''} onChange={(e) => setPhoto({ ...photo, details: { ...photo.details, [f.key]: e.target.value } })} style={{ marginTop: 8 }} />
           ))}
           <input className="input" placeholder="Value (optional)" inputMode="numeric" value={photo.value} onChange={(e) => setPhoto({ ...photo, value: e.target.value.replace(/[^0-9.]/g, '') })} style={{ marginTop: 8 }} />
            <button className="btn" style={{ marginTop: 8 }} disabled={aiBusy} onClick={estimateValue}>
              {aiBusy ? <Loader2 size={14} className="spin" style={{ verticalAlign: -2 }} /> : <Sparkles size={14} style={{ verticalAlign: -2 }} />} Ask AI for exact value
            </button>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button className="btn accent" style={{ flex: 1 }} onClick={() => {
               const val = parseFloat(photo.value) || 1000;
               if (editingId != null) {
                 setAssets((as) => as.map((x) => x.id === editingId ? { ...x, cat: activeCat, name: photo.name.trim() || x.name, value: val, weight: photo.details?.weight || x.weight, img: photo.img || x.img, details: JSON.stringify(photo.details || {}) } : x));
                 setPhoto(null); setEditingId(null); setAiEstimate(null);
                 log('Updated ' + activeCat + ' asset: ' + (photo.name.trim() || 'item'));
                 showToast(activeCat + ' asset updated');
               } else {
                 const a: Asset = {
                   id: Date.now(), cat: activeCat, name: photo.name.trim() || `New ${activeCat} item`, value: val,
                   ...(photo.details?.weight ? { weight: photo.details.weight } : {}),
                   ...(photo.img ? { img: photo.img } : {}),
                   details: JSON.stringify(photo.details || {}),
                 };
                 setAssets((as) => [...as, a]);
                 setPhoto(null); setAiEstimate(null);
                 log('Added ' + activeCat + ' asset: ' + (photo.name.trim() || ('New ' + activeCat + ' item')));
                 showToast(activeCat + ' asset added');
               }
             }}>{editingId != null ? 'Update' : 'Add'} {activeCat} asset</button>
             <button className="btn" onClick={() => { setPhoto(null); setEditingId(null); }}>Cancel</button>
          </div>
        </div>
      )}
      {list.length === 0 && !photo && <div className="empty">No {activeCat.toLowerCase()} items yet.</div>}
      {list.map((a) => (
        <div key={a.id} className="panel raised" style={{ marginBottom: 12 }} onClick={() => { setDetail(a); setDetailEst(null); setDetailWhy(null); setDetailSrc(null); }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            {a.img ? <img src={a.img} alt={a.name} style={{ width: 42, height: 42, borderRadius: 9, objectFit: 'cover', cursor: 'pointer' }} onClick={(e) => { e.stopPropagation(); setViewImg(a.img || null); }} /> : (
              <span className="row-ico"><Gem size={16} color={a.cat === 'Gold' ? 'var(--gold)' : 'var(--accent)'} /></span>
            )}
            <div className="row-main">
              <div className="row-title">{a.name}</div>
              {a.weight && <div className="row-sub">{a.weight} g</div>}
              <div className="row-title amount accent">{fmt(cur, a.value)}</div>
            </div>
             <button className="icon-btn" style={{ width: 28, height: 28 }} onClick={(e) => { e.stopPropagation(); setEditingId(a.id); setPhoto({ img: a.img || '', name: a.name, value: String(a.value), details: (() => { try { return a.details ? JSON.parse(a.details) : {}; } catch { return {}; } })() }); setAiEstimate(null); }}>
               <Pencil size={13} color="var(--accent)" />
             </button>
            <button className="icon-btn" style={{ width: 28, height: 28 }} onClick={(e) => { e.stopPropagation(); setAssets((as) => as.filter((x) => x.id !== a.id)); log('Removed asset: ' + a.name); showToast('Asset removed'); }}>
              <Trash2 size={13} color="var(--danger)" />
            </button>
            <ChevronRight size={15} style={{ color: 'var(--muted)' }} />
          </div>
          {aiEstimate?.id === a.id && (
            <div className="note" style={{ marginTop: 10, marginBottom: 0 }}>
              <strong>{aiEstimate.src === 'local' ? 'Local estimate' : aiEstimate.src === 'live' ? 'Live metal value' : 'AI value'}:</strong> {fmt(cur, aiEstimate.value)} if sold today.
              {aiEstimate.why && <div className="muted" style={{ fontSize: 11.5, marginTop: 3 }}>{aiEstimate.why}</div>}
            </div>
          )}
        </div>
      ))}
      <button className="btn block gold" style={{ marginTop: 6 }} onClick={() => fileRef.current?.click()}>
        <Camera size={15} style={{ verticalAlign: -2 }} /> Photograph / upload {activeCat.toLowerCase()} item
      </button>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={onFile} />
       {viewImg && (
         <div className="modal-back" onClick={() => setViewImg(null)} style={{ zIndex: 9999 }}>
           <img src={viewImg} alt="asset" style={{ maxWidth: '90vw', maxHeight: '90vh', borderRadius: 12 }} onClick={(e) => e.stopPropagation()} />
         </div>
       )}
    </>
  );
}

/* ================= NETWORK ================= */
function tomorrowStr(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

const REL_CATS = ['Friends', 'Family', 'Others'];

function txEffect(tx: Tx): number {
  if (tx.settled) return 0;
  return tx.type === 'gave' ? tx.amount : -tx.amount;
}
function txStatus(tx: Tx): { label: string; color: string } | null {
  if (!tx.due || tx.settled) return null;
  const today = todayIso();
  if (tx.due < today) return { label: 'Overdue', color: 'var(--danger)' };
  const soon = new Date();
  soon.setDate(soon.getDate() + 3);
  const s = `${soon.getFullYear()}-${String(soon.getMonth() + 1).padStart(2, '0')}-${String(soon.getDate()).padStart(2, '0')}`;
  if (tx.due <= s) return { label: 'Due soon', color: 'var(--gold)' };
  return { label: 'Pending', color: 'var(--sub)' };
}

function PersonModal({ initial, onSave, onDelete, onClose, currency, onError }: {
  initial: { name: string; tag: string; balance: number; phone: string; rel: string; img: string };
  onSave: (d: { name: string; tag: string; balance: number; phone: string; rel: string; img: string }) => void;
  onDelete?: () => void; onClose: () => void; currency: string; onError?: (m: string) => void;
}) {
  const [name, setName] = useState(initial.name);
  const [tag, setTag] = useState(initial.tag);
  const [phone, setPhone] = useState(initial.phone);
  const [rel, setRel] = useState(initial.rel || 'Friends');
  const [img, setImg] = useState(initial.img);
  const balance = onDelete ? initial.balance : 0;
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ fontSize: 16, display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
          <Users size={16} color="var(--accent)" /> {onDelete ? 'Edit person' : 'New person'}
        </h3>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, margin: '10px 0 4px' }}>
          <Avatar url={img} name={name} size={76} onPick={(v) => setImg(v)} onError={onError} />
          <div className="muted" style={{ fontSize: 11.5 }}>Tap the circle to {img ? 'change' : 'add'} a photo</div>
          {img && <button className="btn" style={{ padding: '4px 10px', fontSize: 11.5 }} onClick={() => setImg('')}>Remove photo</button>}
        </div>
        <input className="input block" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} style={{ marginBottom: 10 }} />
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 10 }}>
          <span className="muted" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{phoneDial(currency)}</span>
          <input className="input block" placeholder="Phone" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^0-9]/g, '').slice(0, phoneLen(currency)))} style={{ flex: 1 }} />
        </div>
        <div className="sec-title" style={{ margin: '6px 4px 8px' }}>RELATIONSHIP</div>
        <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
          {REL_CATS.map((c) => (
            <button key={c} className={`chip ${rel === c ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => setRel(c)}>{c}</button>
          ))}
        </div>
        <input className="input block" placeholder="Note (e.g. office friend)" value={tag} onChange={(e) => setTag(e.target.value)} style={{ marginBottom: 10 }} />
        <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
          <button className="btn accent" style={{ flex: 1 }} disabled={!name.trim()} onClick={() => onSave({ name: name.trim(), tag: tag.trim(), balance, phone: phone.trim(), rel, img })}>{onDelete ? 'Save' : 'Add person'}</button>
          <button className="btn" onClick={onClose}>Cancel</button>
          {onDelete && <button className="icon-btn" style={{ color: 'var(--danger)' }} onClick={onDelete} title="Delete person"><Trash2 size={16} /></button>}
        </div>
      </div>
    </div>
  );
}

function TxModal({ initial, onSave, onDelete, onClose, cur }: {
  initial: { amount: string; type: 'gave' | 'received'; desc: string; date: string; due: string };
  onSave: (d: { amount: string; type: 'gave' | 'received'; desc: string; date: string; due: string }) => void;
  onDelete?: () => void; onClose: () => void; cur: string;
}) {
  const [amount, setAmount] = useState(initial.amount);
  const [type, setType] = useState<'gave' | 'received'>(initial.type);
  const [desc, setDesc] = useState(initial.desc);
  const [date, setDate] = useState(initial.date);
  const [due, setDue] = useState(initial.due);
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ fontSize: 16, display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
          <ArrowRight size={16} color="var(--accent)" /> {onDelete ? 'Edit transaction' : 'Add transaction'}
        </h3>
        <div className="muted" style={{ fontSize: 12.5, marginBottom: 12 }}>"Gave" is money you lent. "Received" is money they paid back.</div>
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <button className={`chip ${type === 'gave' ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => setType('gave')}>Gave</button>
          <button className={`chip ${type === 'received' ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => setType('received')}>Received</button>
        </div>
        <input className="input block" placeholder={`Amount (${cur})`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} style={{ marginBottom: 10 }} />
        <input className="input block" placeholder="Description (what is this for?)" value={desc} onChange={(e) => setDesc(e.target.value)} style={{ marginBottom: 10 }} />
        <div className="sec-title" style={{ margin: '6px 4px 8px' }}>DATE</div>
        <input className="input block" type="date" value={date} onChange={(e) => setDate(e.target.value)} style={{ marginBottom: 10 }} />
        <div className="sec-title" style={{ margin: '6px 4px 8px' }}>DUE DATE (OPTIONAL)</div>
        <input className="input block" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
          <button className="btn accent" style={{ flex: 1 }} disabled={!(parseFloat(amount) > 0)} onClick={() => onSave({ amount, type, desc: desc.trim(), date, due })}>{onDelete ? 'Save' : 'Add transaction'}</button>
          <button className="btn" onClick={onClose}>Cancel</button>
          {onDelete && <button className="icon-btn" style={{ color: 'var(--danger)' }} onClick={onDelete} title="Delete transaction"><Trash2 size={16} /></button>}
        </div>
      </div>
    </div>
  );
}

function ComposeModal({ mode, person, cur, notif, templates, onClose, onToast }: {
  mode: 'remind' | 'message'; person: Person; cur: string;
  notif: { push: boolean; whatsapp: boolean; sms: boolean; email: boolean };
  templates: { messageBody: string; reminderBody: string };
  onClose: () => void; onToast: (m: string) => void;
}) {
  const owes = person.balance >= 0;
  const firstName = person.name.split(' ')[0];
  const amt = fmt(cur, owes ? person.balance : Math.abs(person.balance));
  const fill = (t: string) => t.replace(/\{name\}/g, firstName).replace(/\{amount\}/g, amt);
  const defaultBody = fill(mode === 'remind' ? templates.reminderBody : templates.messageBody);
  const [channel, setChannel] = useState<'push' | 'whatsapp' | 'sms' | 'email'>(mode === 'remind' ? 'push' : 'whatsapp');
  const [body, setBody] = useState(defaultBody);
  const [when, setWhen] = useState(tomorrowStr());
  const channels = (mode === 'remind'
    ? [{ k: 'push' as const, label: 'In-app push' }, { k: 'whatsapp' as const, label: 'WhatsApp' }, { k: 'sms' as const, label: 'SMS' }, { k: 'email' as const, label: 'Email' }]
    : [{ k: 'whatsapp' as const, label: 'WhatsApp' }, { k: 'sms' as const, label: 'SMS' }, { k: 'email' as const, label: 'Email' }]
  ).filter((c) => c.k === 'push' ? notif.push : notif[c.k]);
  useEffect(() => {
    if (channels.length && !channels.some((c) => c.k === channel)) setChannel(channels[0].k);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const send = async () => {
    const digits = (person.phone || '').replace(/[^0-9]/g, '');
    if (channel === 'push') {
      devSchedule({ id: Date.now(), title: owes ? `${person.name} owes you ${fmt(cur, person.balance)}` : `You owe ${person.name} ${fmt(cur, Math.abs(person.balance))}`, note: body, date: when, time: '10:00' });
      onToast('Reminder scheduled for ' + when);
    } else if (channel === 'whatsapp') {
      if (!digits) { onToast('Add a phone number first'); return; }
      window.open(`https://wa.me/${digits}?text=${encodeURIComponent(body)}`, '_blank');
      onToast('WhatsApp opened');
    } else if (channel === 'sms') {
      if (!person.phone) { onToast('Add a phone number first'); return; }
      if (Capacitor.getPlatform() === 'android') {
        const r = await Comms.sms({ phone: person.phone, body }).catch(() => ({ opened: false }));
        onToast(r.opened ? 'SMS app opened' : 'No SMS app found');
      } else {
        window.location.href = `sms:${person.phone}?body=${encodeURIComponent(body)}`;
      }
    } else {
      window.location.href = `mailto:?subject=${encodeURIComponent('LedgeEntry - ' + person.name)}&body=${encodeURIComponent(body)}`;
      onToast('Email app opened');
    }
    onClose();
  };
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ fontSize: 16, display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
          {mode === 'remind' ? <Bell size={16} color="var(--accent)" /> : <MessageSquare size={16} color="var(--accent)" />} {mode === 'remind' ? 'Send reminder' : 'Message'} - {person.name}
        </h3>
        <div className="muted" style={{ fontSize: 12.5, marginBottom: 12 }}>Pick a channel and edit the message before sending.</div>
        <div className="sec-title" style={{ margin: '4px 4px 8px' }}>CHANNEL</div>
        {channels.length === 0
          ? <div className="muted" style={{ fontSize: 12.5, marginBottom: 12 }}>All channels are turned off. Enable them in Settings &rsaquo; Notifications.</div>
          : <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
              {channels.map((c) => (
                <button key={c.k} className={`chip ${channel === c.k ? 'active' : ''}`} onClick={() => setChannel(c.k)}>{c.label}</button>
              ))}
            </div>}
        <div className="sec-title" style={{ margin: '4px 4px 8px' }}>MESSAGE (EDITABLE)</div>
        <textarea className="input block" style={{ minHeight: 96 }} value={body} onChange={(e) => setBody(e.target.value)} />
        {mode === 'remind' && channel === 'push' && (
          <>
            <div className="sec-title" style={{ margin: '12px 4px 8px' }}>REMIND ON</div>
            <input className="input block" type="date" value={when} onChange={(e) => setWhen(e.target.value)} />
          </>
        )}
        <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
          <button className="btn accent" style={{ flex: 1 }} disabled={channels.length === 0} onClick={send}>{mode === 'remind' ? 'Send reminder' : 'Send message'}</button>
          <button className="btn" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

function NetworkScreen({ ui, people, setPeople, activePerson, setActivePerson, geminiKey, notif, templates, currency }: {
  ui: UI; people: Person[]; setPeople: Dispatch<SetStateAction<Person[]>>; activePerson: Person | null; setActivePerson: (p: Person | null) => void;
  geminiKey: string;
  notif: { push: boolean; whatsapp: boolean; sms: boolean; email: boolean };
  templates: Templates; currency: string;
}) {
  const { cur, showToast } = ui;
  const log = ui.log;
  const [aiText, setAiText] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiOverview, setAiOverview] = useState<string | null>(null);
  const [aiOvBusy, setAiOvBusy] = useState(false);
  const [phoneInput, setPhoneInput] = useState('');
  const [editingPhone, setEditingPhone] = useState(false);
  const [setup, setSetup] = useState<{ mode: 'new' } | { mode: 'edit'; id: number } | null>(null);
  const [txForm, setTxForm] = useState<{ mode: 'new' } | { mode: 'edit'; id: number } | null>(null);
  const [compose, setCompose] = useState<'remind' | 'message' | null>(null);
  const [cat, setCat] = useState<'All' | 'Friends' | 'Family' | 'Others'>('All');
  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState<'name' | 'balanceDesc' | 'balanceAsc'>('name');
  const mutateTx = (pid: number, fn: (txs: Tx[]) => Tx[]) => {
    setPeople((ps) => ps.map((x) => {
      if (x.id !== pid) return x;
      const old = x.txs || [];
      const next = fn(old);
      const diff = next.reduce((s, t) => s + txEffect(t), 0) - old.reduce((s, t) => s + txEffect(t), 0);
      return { ...x, txs: next, balance: x.balance + diff };
    }));
  };
  const addTx = (pid: number, d: { amount: string; type: 'gave' | 'received'; desc: string; date: string; due: string }) => {
    const amt = parseFloat(d.amount) || 0;
    const tx: Tx = { id: Date.now(), amount: amt, type: d.type, desc: d.desc || (d.type === 'gave' ? 'Money lent' : 'Repayment'), date: d.date || todayIso(), ...(d.due ? { due: d.due } : {}) };
    mutateTx(pid, (txs) => [tx, ...txs]);
    setTxForm(null);
    log(`Added transaction for ${people.find((x) => x.id === pid)?.name || 'person'}: ${fmt(cur, amt)}`);
    showToast('Transaction added');
  };
  const updateTx = (pid: number, id: number, d: { amount: string; type: 'gave' | 'received'; desc: string; date: string; due: string }) => {
    mutateTx(pid, (txs) => txs.map((t) => (t.id === id ? { ...t, amount: parseFloat(d.amount) || 0, type: d.type, desc: d.desc || t.desc, date: d.date || t.date, due: d.due || undefined } : t)));
    setTxForm(null);
    showToast('Transaction updated');
  };
  const settleTx = (pid: number, id: number) => {
    mutateTx(pid, (txs) => txs.map((t) => (t.id === id ? { ...t, settled: !t.settled } : t)));
    showToast('Transaction updated');
  };
  const deleteTx = (pid: number, id: number) => {
    if (!window.confirm('Delete this transaction?')) return;
    mutateTx(pid, (txs) => txs.filter((t) => t.id !== id));
    setTxForm(null);
    log('Deleted a transaction');
    showToast('Transaction deleted');
  };

  const ledgerLines = (p: Person): string[] => {
    const txs = (p.txs || []).slice().sort((a, b) => a.date.localeCompare(b.date));
    const head = templates.invoiceBiz ? [templates.invoiceBiz, templates.invoiceNote] : [];
    const foot = templates.invoiceTerms ? ['', templates.invoiceTerms] : [];
    const lines: string[] = [
      'LEDGEENTRY LEDGER',
      ...head,
      `Person: ${p.name}${p.rel ? ' (' + p.rel + ')' : ''}${p.tag ? ' - ' + p.tag : ''}`,
      p.phone ? `Phone: ${p.phone}` : '',
      `Period: ${txs.length ? txs[0].date : todayIso()} to ${txs.length ? txs[txs.length - 1].date : todayIso()}`,
      '',
      'DATE | TYPE | DESCRIPTION | AMOUNT | DUE | RUNNING',
    ];
    let run = 0;
    for (const t of txs) {
      run += txEffect(t);
      lines.push([t.date, t.type === 'gave' ? 'Gave' : 'Received', (t.desc || '').slice(0, 25), signed(cur, t.amount), t.due || '-', signed(cur, run)].join(' | '));
    }
    if (!txs.length) lines.push('(no transactions yet)');
    lines.push('', `Transactions: ${txs.length}`, `Final balance: ${signed(cur, p.balance)} ${p.balance >= 0 ? '(they owe you)' : '(you owe them)'}`, ...foot, '', `Generated ${new Date().toLocaleString()}`);
    return lines;
  };
  const shareLedger = async (p: Person) => {
    const ok = await sharePdf(`ledger-${p.name.replace(/\s+/g, '-').toLowerCase()}.pdf`, 'Ledger for ' + p.name, 'LEDGER - ' + p.name.toUpperCase(), ledgerLines(p));
    showToast(ok ? 'Ledger PDF shared' : 'Could not create the PDF');
  };
  const track = async (p: Person) => {
    setAiBusy(true);
    setAiText(null);
    const txs = p.txs || [];
    const gave = txs.filter((t) => t.type === 'gave').reduce((s, t) => s + t.amount, 0);
    const recv = txs.filter((t) => t.type === 'received').reduce((s, t) => s + t.amount, 0);
    const overdue = txs.filter((t) => txStatus(t)?.label === 'Overdue').reduce((s, t) => s + t.amount, 0);
    const q = `Analyse my money relationship with ${p.name} (${p.rel || 'friend'}). Total given ${fmt(cur, gave)}, total received back ${fmt(cur, recv)}, current balance ${signed(cur, p.balance)}, overdue ${fmt(cur, overdue)}. History: ${JSON.stringify(txs)}. Estimate the average days they take to repay, and give one short polite suggestion (e.g. "${p.name.split(' ')[0]} usually repays within 10 days, so a reminder in 3 days is reasonable"). Reply in 2-4 short plain sentences, no markdown.`;
    let ans = '';
    try {
      if (geminiKey.trim()) {
        ans = await askGemini(geminiKey.trim(), q, { incomes: [], expenses: [], people: [p], assets: [], wallet: 0, cur });
      } else {
        ans = `You gave ${fmt(cur, gave)} and received ${fmt(cur, recv)} back. Current balance ${signed(cur, p.balance)}.${overdue > 0 ? ` Overdue: ${fmt(cur, overdue)} - a reminder now is reasonable.` : ' No overdue amounts.'} ${p.balance > 0 ? 'Consider a gentle reminder within the next few days.' : p.balance < 0 ? 'Plan to repay over the next few days.' : 'You are fully settled.'}`;
      }
      setAiText(ans);
    } catch (e) {
      setAiText(`Could not reach AI: ${geminiErrorMessage(e)}`);
    } finally {
      setAiBusy(false);
    }
  };

  const overview = async () => {
    setAiOvBusy(true);
    setAiOverview(null);
    const scope = shown.length ? shown : people;
    const owed = scope.filter((p) => p.balance > 0).sort((a, b) => b.balance - a.balance);
    const owe = scope.filter((p) => p.balance < 0).sort((a, b) => a.balance - b.balance);
    const overdueList = scope.filter((p) => (p.txs || []).some((t) => txStatus(t)?.label === 'Overdue'));

    const q = `Overview across my ${cat === 'All' ? 'contacts' : cat.toLowerCase()} contacts: ${JSON.stringify(scope.map((p) => ({ name: p.name, rel: p.rel, balance: p.balance })))}. Tell me who owes the most, who is overdue, and where to follow up first. 2-4 short plain sentences, no markdown.`;

    let ans = '';
    try {
      if (geminiKey.trim()) {
        ans = await askGemini(geminiKey.trim(), q, { incomes: [], expenses: [], people, assets: [], wallet: 0, cur });
      } else {
        ans = `${owed[0] ? `${owed[0].name} owes you the most (${fmt(cur, owed[0].balance)}).` : 'No one owes you right now.'} ${owe[0] ? `You owe ${owe[0].name} the most (${fmt(cur, Math.abs(owe[0].balance))}).` : ''} ${overdueList.length ? `Overdue: ${overdueList.map((p) => p.name).join(', ')} - follow up here first.` : 'No overdue amounts.'}`;
      }
      setAiOverview(ans);
    } catch (e) {
      setAiOverview(`Could not reach AI: ${geminiErrorMessage(e)}`);
    } finally {
      setAiOvBusy(false);
    }
  };

  const personModal = setup ? (
    <PersonModal
      currency={currency}
      onError={(m) => showToast(m)}
      initial={setup.mode === 'edit'
        ? (() => { const p = people.find((x) => x.id === setup.id); return { name: p?.name || '', tag: p?.tag || '', balance: p?.balance || 0, phone: p?.phone || '', rel: p?.rel || 'Friends', img: p?.img || '' }; })()
        : { name: '', tag: '', balance: 0, phone: '', rel: 'Friends', img: '' }}
      onSave={(d) => {
        if (setup.mode === 'edit') {
          const id = setup.id;
          setPeople((ps) => ps.map((x) => (x.id === id ? { ...x, name: d.name, tag: d.tag, balance: d.balance, phone: d.phone || undefined, rel: d.rel, img: d.img || undefined } : x)));
          setActivePerson(activePerson ? { ...activePerson, name: d.name, tag: d.tag, balance: d.balance, phone: d.phone || undefined, rel: d.rel, img: d.img || undefined } : null);
          showToast('Person updated');
        } else {
          setPeople((ps) => [{ id: Date.now(), name: d.name, tag: d.tag, balance: d.balance, phone: d.phone || undefined, rel: d.rel, img: d.img || undefined, txs: [] }, ...ps]);
          log('Added person: ' + d.name);
          showToast('Person added');
        }
        setSetup(null);
      }}
      onDelete={setup.mode === 'edit' ? () => {
        const id = setup.id;
        const nm = people.find((x) => x.id === id)?.name || 'this person';
        if (!window.confirm('Delete ' + nm + ' and all their transactions?')) return;
        setPeople((ps) => ps.filter((x) => x.id !== id));
        setActivePerson(null);
        setSetup(null);
        log('Deleted person: ' + nm);
        showToast('Person deleted');
      } : undefined}
      onClose={() => setSetup(null)}
    />
  ) : null;

  if (activePerson) {
    const p = people.find((x) => x.id === activePerson.id) || activePerson;
    const txs = (p.txs || []).slice().sort((a, b) => b.date.localeCompare(a.date));
    const owes = p.balance >= 0;
    const editTxObj = txForm && txForm.mode === 'edit' ? (p.txs || []).find((t) => t.id === (txForm as { id: number }).id) : undefined;
    const txModal = txForm ? (
      <TxModal
        cur={cur}
        initial={editTxObj
          ? { amount: String(editTxObj.amount), type: editTxObj.type, desc: editTxObj.desc, date: editTxObj.date, due: editTxObj.due || '' }
          : { amount: '', type: 'gave', desc: '', date: todayIso(), due: '' }}
        onSave={(d) => editTxObj ? updateTx(p.id, editTxObj.id, d) : addTx(p.id, d)}
        onDelete={editTxObj ? () => deleteTx(p.id, editTxObj.id) : undefined}
        onClose={() => setTxForm(null)}
      />
    ) : null;
    return (
      <>
        <div className="overlay-head" style={{ padding: '4px 0 10px' }}>
          <IconBtn onClick={() => setActivePerson(null)}><ChevronLeft size={18} /></IconBtn>
          <h2 style={{ fontSize: 17 }}>{p.name}</h2>
          <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
            <IconBtn label="edit person" onClick={() => setSetup({ mode: 'edit', id: p.id })}><Pencil size={15} /></IconBtn>
          </span>
        </div>
        <div className="panel inset" style={{ textAlign: 'center', padding: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 10 }}>
            {p.img ? <img src={p.img} alt={p.name} style={{ width: 56, height: 56, borderRadius: '50%', objectFit: 'cover', cursor: 'pointer' }} onClick={() => window.open(p.img, '_blank')} /> : <Avatar url={p.img || ''} name={p.name} size={56} />}          </div>
          <div className="muted" style={{ fontSize: 12 }}>{owes ? 'Owes you' : 'You owe'}</div>
          <div className="mono" style={{ fontSize: 30, fontWeight: 600, color: owes ? 'var(--success)' : 'var(--danger)' }}>
            {fmt(cur, Math.abs(p.balance))}
          </div>
          <div className="row-sub">{[p.rel, p.tag].filter(Boolean).join(' - ') || 'Friends'}</div>
        </div>
        <div className="panel inset" style={{ padding: '4px 8px', marginTop: 10 }}>
          <div className="stmt-row" style={{ borderBottom: 'none' }}>
            <div className="row-title">Phone</div>
            {editingPhone ? (
              <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input className="input" placeholder="+91..." inputMode="tel" value={phoneInput} onChange={(e) => setPhoneInput(e.target.value.replace(/[^+0-9]/g, ''))} style={{ padding: '6px 10px', minWidth: 120 }} />
                <button className="icon-btn" onClick={() => {
                  const v = phoneInput.trim();
                  setPeople((ps) => ps.map((x) => (x.id === p.id ? { ...x, phone: v || undefined } : x)));
                  setEditingPhone(false);
                  showToast(v ? 'Phone saved' : 'Phone cleared');
                }}><Check size={15} /></button>
              </span>
            ) : (
              <button className="btn" style={{ padding: '5px 10px', fontSize: 12 }} onClick={() => { setPhoneInput(p.phone || ''); setEditingPhone(true); }}>
                {p.phone || 'Add phone'} <Pencil size={11} style={{ verticalAlign: -2 }} />
              </button>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, marginBottom: 6 }}>
          <div className="sec-title" style={{ margin: 0 }}>RECENT TRANSACTIONS</div>
          <button className="btn" style={{ padding: '5px 10px', fontSize: 12 }} onClick={() => setTxForm({ mode: 'new' })}><Plus size={12} style={{ verticalAlign: -2 }} /> Add transaction</button>
        </div>
        <div className="panel" style={{ padding: '0 12px' }}>
          {txs.length === 0 && <div className="muted" style={{ padding: '14px 2px', fontSize: 12.5 }}>No transactions yet. Tap "Add transaction" to start tracking.</div>}
          {txs.map((t) => {
            const st = txStatus(t);
            const gave = t.type === 'gave';
            return (
              <div key={t.id} className="stmt-row" style={{ opacity: t.settled ? 0.62 : 1 }}>
                <span className="row-ico" style={{ color: gave ? 'var(--danger)' : 'var(--success)' }}>{gave ? <ArrowUpRight size={15} /> : <ArrowDownRight size={15} />}</span>
                <div className="row-main">
                  <div className="row-title">{t.desc}</div>
                  <div className="row-sub">{t.date}{t.due ? ' - due ' + t.due : ''}{t.settled ? ' - settled' : ''}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="amt" style={{ color: gave ? 'var(--danger)' : 'var(--success)' }}>{(gave ? '+' : '\u2212') + fmt(cur, t.amount)}</div>
                  {st && <span className="pill" style={{ color: st.color, fontSize: 10, padding: '2px 8px', marginTop: 4 }}>{st.label}</span>}
                </div>
                <button className="icon-btn" title={t.settled ? 'Mark unsettled' : 'Mark settled'} onClick={() => settleTx(p.id, t.id)} style={{ color: t.settled ? 'var(--success)' : 'var(--sub)' }}><Check size={15} /></button>
                <button className="icon-btn" title="Edit" onClick={() => setTxForm({ mode: 'edit', id: t.id })}><Pencil size={13} /></button>
              </div>
            );
          })}
        </div>
        <SectionLabel>ACTIONS</SectionLabel>
        <div className="act-row">
          <button className="act-tile" onClick={() => shareLedger(p)}><span className="ai-ico"><FileText size={16} /></span>PDF</button>
          <button className="act-tile" onClick={() => setCompose('remind')}><span className="ai-ico"><Bell size={16} /></span>Remind</button>
          <button className="act-tile" onClick={() => setCompose('message')}><span className="ai-ico"><MessageSquare size={16} /></span>Message</button>
        </div>
        <button className="btn block" style={{ marginTop: 8 }} onClick={() => { mutateTx(p.id, (txs) => txs.map((t) => ({ ...t, settled: true }))); showToast('All transactions settled'); }}>Settle all transactions</button>
        {p.phone && (
          <button className="btn block" style={{ marginTop: 8 }} onClick={() => { window.open('tel:' + String(p.phone).replace(/[^0-9+]/g, ''), '_self'); }}>
            Call {p.name}
          </button>
        )}
        {aiText && <div className="note" style={{ marginTop: 12 }}><Sparkles size={13} color="var(--accent)" style={{ verticalAlign: -2 }} /> <strong>AI track:</strong> {aiText}</div>}
        <button className="btn accent block" style={{ marginTop: 10 }} onClick={() => track(p)} disabled={aiBusy}>
          {aiBusy ? <Loader2 size={14} className="spin" style={{ verticalAlign: -2 }} /> : <Sparkles size={14} style={{ verticalAlign: -2 }} />} Ask AI to track this relationship
        </button>
        {txModal}
        {compose && <ComposeModal mode={compose} person={p} cur={cur} notif={notif} templates={templates} onClose={() => setCompose(null)} onToast={showToast} />}
        {personModal}
      </>
    );
  }
  const owed = people.filter((p) => p.balance > 0).reduce((s, p) => s + p.balance, 0);
  const owe = people.filter((p) => p.balance < 0).reduce((s, p) => s + Math.abs(p.balance), 0);
  const q = search.trim().toLowerCase();
  let shown = (cat === 'All' ? people : people.filter((p) => (p.rel || 'Friends') === cat))
    .filter((p) => !q || p.name.toLowerCase().includes(q) || (p.tag || '').toLowerCase().includes(q) || (p.rel || '').toLowerCase().includes(q));
  if (sortMode === 'balanceDesc') shown = shown.slice().sort((a, b) => b.balance - a.balance);
  else if (sortMode === 'balanceAsc') shown = shown.slice().sort((a, b) => a.balance - b.balance);
  else shown = shown.slice().sort((a, b) => a.name.localeCompare(b.name));  return (
    <>
      <div className="panel inset" style={{ padding: '14px 8px' }}>
        <div className="nw-cols" style={{ marginTop: 0 }}>
          <div className="nw-col">
            <div className="l"><ArrowDownRight size={12} color="var(--success)" /> Owed to you</div>
            <div className="v green">{fmt(cur, owed)}</div>
          </div>
          <div className="nw-col">
            <div className="l"><ArrowUpRight size={12} color="var(--danger)" /> You owe</div>
            <div className="v red">{fmt(cur, owe)}</div>
          </div>
        </div>
      </div>
      <input className="input" placeholder="Search people..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ marginBottom: 8 }} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '0 0 8px' }}>
        {(['name', 'balanceDesc', 'balanceAsc'] as const).map((s) => (
          <button key={s} className={`chip ${sortMode === s ? 'active' : ''}`} onClick={() => { setSortMode(s); }}>
            {s === 'name' ? 'Name' : s === 'balanceDesc' ? 'Balance ↓' : 'Balance ↑'}
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '6px 0 6px' }}>
        {(['All', 'Friends', 'Family', 'Others'] as const).map((c) => (
          <button key={c} className={`chip ${cat === c ? 'active' : ''}`} onClick={() => setCat(c)}>
            {c}{c !== 'All' ? ` (${people.filter((p) => (p.rel || 'Friends') === c).length})` : ''}
          </button>
        ))}
      </div>
      {shown.map((p) => (
        <button key={p.id} className="panel raised" style={{ marginTop: 12, width: '100%', border: 'none', display: 'flex', gap: 12, alignItems: 'center', textAlign: 'left', color: 'var(--text)', fontFamily: 'Inter' }}
          onClick={() => { setActivePerson(p); setAiText(null); }}>
          <Avatar url={p.img || ''} name={p.name} size={40} />
          <div className="row-main">
            <div className="row-title">{p.name}</div>
            <div className="row-sub">{p.rel || 'Friends'}{p.tag ? ' - ' + p.tag : ''}</div>
          </div>
          <span className="amount" style={{ fontFamily: "'IBM Plex Mono', monospace", fontWeight: 700, color: p.balance > 0 ? 'var(--success)' : p.balance < 0 ? 'var(--danger)' : 'var(--sub)' }}>{signed(cur, p.balance)}</span>
          <ChevronRight size={15} style={{ color: 'var(--muted)' }} />
        </button>
      ))}
      {shown.length === 0 && <div className="muted center" style={{ padding: '22px 0', fontSize: 13 }}>No {cat === 'All' ? 'people' : cat.toLowerCase()} yet.</div>}
      <button className="btn accent block" style={{ marginTop: 14 }} onClick={() => setSetup({ mode: 'new' })}>
        <Plus size={14} style={{ verticalAlign: -2 }} /> Add person
      </button>
      {aiOverview && <div className="note" style={{ marginTop: 12 }}><Sparkles size={13} color="var(--accent)" style={{ verticalAlign: -2 }} /> <strong>AI overview:</strong> {aiOverview}</div>}
      <button className="btn block" style={{ marginTop: 10 }} onClick={overview} disabled={aiOvBusy}>
        {aiOvBusy ? <Loader2 size={14} className="spin" style={{ verticalAlign: -2 }} /> : <Sparkles size={14} style={{ verticalAlign: -2 }} />} Ask AI for an overview of {cat === 'All' ? 'all contacts' : cat.toLowerCase()}
      </button>
      {personModal}
    </>
  );
}

/* ================= EXPENSE ================= */
function ExpenseScreen({ ui, expenses, loans, setLoans, addingExpense, setAddingExpense, newExpense, setNewExpense, onAdd, onDelete, onEdit, geminiKey }: {
  ui: UI; expenses: Expense[]; setExpenses: Dispatch<SetStateAction<Expense[]>>;
  loans: Loan[]; setLoans: Dispatch<SetStateAction<Loan[]>>;
  addingExpense: boolean; setAddingExpense: (v: boolean) => void;
  newExpense: { name: string; amount: string; due: string; cat: string; recurring: string; subsc: boolean };
  setNewExpense: Dispatch<SetStateAction<{ name: string; amount: string; due: string; cat: string; recurring: string; subsc: boolean }>>;
  onAdd: (name: string, amount: number, extra: { due?: string; cat?: string; recurring?: string; subsc?: boolean; img?: string; audio?: string }) => void;
  onDelete: (id: number) => void; onEdit?: (e: Expense) => void; geminiKey: string;
}) {
  const { cur, showToast } = ui;
  const [img, setImg] = useState<string | null>(null);
  const [audio, setAudio] = useState<{ dataUrl: string; len: string } | null>(null);
  const [recording, setRecording] = useState(false);
  const [aiText, setAiText] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [catFilter, setCatFilter] = useState('All');
  const [viewImg, setViewImg] = useState<string | null>(null);
  const [loanForm, setLoanForm] = useState<{ on: boolean; name: string; total: string; perMonth: string }>({ on: false, name: '', total: '', perMonth: '' });
  const fileRef = useRef<HTMLInputElement>(null);
  const todayIso = () => {
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${m}-${dd}`;
  };

  const total = expenses.reduce((s, e) => s + e.amount, 0);
  const subs = expenses.filter((e) => e.subsc);
  const subTotal = subs.reduce((s, e) => s + e.amount, 0);

  const mic = async () => {
    if (Capacitor.getPlatform() !== 'android' || recording) return;
    try {
      setRecording(true);
      const a = await AudioRecorder.start();
      if (a.started) {
        showToast('Recording... tap mic to stop');
      } else { setRecording(false); showToast('Microphone not started'); }
    } catch { setRecording(false); showToast('Could not start microphone'); }
  };
  const stopMic = async () => {
    if (!recording) return;
    try {
      const r = await AudioRecorder.stop();
      setAudio({ dataUrl: r.dataUrl, len: (r.lengthMs / 1000).toFixed(1) + 's' });
    } catch { /* ignore */ }
    setRecording(false);
  };

  const filePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      setImg(await scaleImageFile(f, 900));
    } catch { showToast('Could not read that image'); }
  };

  const aiInsights = async () => {
    setAiBusy(true); setAiText(null);
    const cats = [...new Set(expenses.map((e) => e.cat || 'Other'))];
    const per = cats.map((c) => ({ c, s: expenses.filter((e) => (e.cat || 'Other') === c).reduce((t, e) => t + e.amount, 0) }));
    const top = per.sort((a, b) => b.s - a.s)[0];
    if (geminiKey.trim()) {
      const q = `Give concise spending insights (3-4 short sentences): total ${fmt(cur, total)} across ${expenses.length} expenses, biggest category ${top?.c ?? 'none'} at ${top ? fmt(cur, top.s) : 0}, ${subTotal} in subscriptions/month. Suggest 2 specific cuts.`;
      try {
        setAiText(await askGemini(geminiKey.trim(), q, { incomes: [], expenses, people: [], assets: [], wallet: 0, cur }));
      } catch (e) { setAiText(`Could not reach Gemini: ${geminiErrorMessage(e)}`); }
    } else if (top) {
      const pct = Math.round((top.s / total) * 100);
      setAiText(`${top.c} is ${pct}% of your spend (${fmt(cur, top.s)}). Subscriptions cost ${fmt(cur, subTotal)}/month. Cut ${top.c} by 10% to save ${fmt(cur, Math.round(top.s * 0.1))} per cycle.`);
    } else {
      setAiText('No expenses logged yet to analyse.');
    }
    setAiBusy(false);
  };

  if (addingExpense) {
    return (
      <>
        <div className="overlay-head" style={{ padding: '4px 0 10px' }}>
          <IconBtn onClick={() => setAddingExpense(false)}><ChevronLeft size={18} /></IconBtn>
          <h2 style={{ fontSize: 17 }}>Add expense</h2>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          {EXP_CATS.map((c) => (
            <button key={c} className={`chip ${newExpense.cat === c ? 'active' : ''}`} style={{ background: newExpense.cat === c ? CAT_COLORS[c] : undefined, color: newExpense.cat === c ? '#fff' : undefined }} onClick={() => setNewExpense({ ...newExpense, cat: c })}>{c}</button>
          ))}
        </div>
        <input className="input" placeholder="Name" value={newExpense.name} onChange={(e) => setNewExpense({ ...newExpense, name: e.target.value })} style={{ marginBottom: 10 }} />
        <input className="input" placeholder="Amount" inputMode="numeric" value={newExpense.amount} onChange={(e) => setNewExpense({ ...newExpense, amount: e.target.value.replace(/[^0-9.]/g, '') })} style={{ marginBottom: 10 }} />
        <input className="input" type="date" value={newExpense.due} onChange={(e) => setNewExpense({ ...newExpense, due: e.target.value })} style={{ marginBottom: 10 }} />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          {RECUR_OPTS.map((c) => (
            <button key={c} className={`chip ${newExpense.recurring === c ? 'active' : ''}`} onClick={() => setNewExpense({ ...newExpense, recurring: c, ...(c === 'Monthly' ? { subsc: true } : {}) })}>{c}</button>
          ))}
        </div>
        {newExpense.recurring === 'Monthly' && (
          <button className={`chip ${newExpense.subsc ? 'active' : ''}`} style={{ marginBottom: 10 }} onClick={() => setNewExpense({ ...newExpense, subsc: !newExpense.subsc })}>Treat as a subscription</button>
        )}
        <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
          <button className="btn" style={{ flex: 1 }} onClick={() => fileRef.current?.click()}><Camera size={14} style={{ verticalAlign: -2 }} /> Receipt</button>
          <button className="btn" style={{ flex: 1 }} onClick={() => (recording ? stopMic() : mic())} disabled={recording && Capacitor.getPlatform() !== 'android'}>
            {recording ? <StopCircle size={14} style={{ verticalAlign: -2 }} /> : <Mic size={14} style={{ verticalAlign: -2 }} />} {recording ? 'Stop' : 'Voice'}
          </button>
        </div>
        {(img || audio) && (
          <div style={{ display: 'flex', gap: 10, marginBottom: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            {img && <img src={img} alt="receipt" style={{ width: 64, height: 64, borderRadius: 10, objectFit: 'cover' }} />}
            {audio && <><Mic size={14} /> <span className="muted" style={{ fontSize: 12 }}>voice note {audio.len}</span></>}
            <button className="btn" style={{ padding: '4px 10px', fontSize: 11 }} onClick={() => { setImg(null); setAudio(null); }}>Clear</button>
          </div>
        )}
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={filePick} />
        <button className="btn accent block" style={{ marginTop: 12 }} onClick={() => {
          const amt = parseFloat(newExpense.amount);
          if (!newExpense.name.trim() || !amt) return;
          onAdd(newExpense.name.trim(), amt, {
            ...(newExpense.due ? { due: newExpense.due } : {}),
            ...(newExpense.cat && newExpense.cat !== 'Other' ? { cat: newExpense.cat } : {}),
            ...(newExpense.recurring && newExpense.recurring !== 'One-time' ? { recurring: newExpense.recurring } : {}),
            ...(newExpense.subsc ? { subsc: true } : {}),
            ...(img ? { img } : {}),
            ...(audio ? { audio: audio.dataUrl } : {}),
          });
          setNewExpense({ name: '', amount: '', due: '', cat: 'Food', recurring: 'One-time', subsc: false });
          setImg(null); setAudio(null);
          setAddingExpense(false); showToast('Expense added');
        }}>Save expense</button>
      </>
    );
  }

  const byCat = EXP_CATS.map((c) => ({ c, s: expenses.filter((e) => (e.cat || 'Other') === c).reduce((t, e) => t + e.amount, 0) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  const maxCat = byCat[0]?.s ?? 1;

  return (
    <>
      <div className="panel" style={{ textAlign: 'center', marginBottom: 14 }}>
        <div className="muted" style={{ fontSize: 12 }}>Total this cycle</div>
        <div className="mono" style={{ fontSize: 28, fontWeight: 600, color: 'var(--danger)' }}>{fmt(cur, total)}</div>
        {subTotal > 0 && <div className="day" style={{ fontSize: 11 }}>{fmt(cur, subTotal)}/month in subscriptions</div>}
      </div>

      <SectionLabel>BY CATEGORY</SectionLabel>
      <div className="panel inset" style={{ padding: '14px 16px', marginBottom: 14 }}>
        {byCat.length === 0 && <div className="muted" style={{ fontSize: 12 }}>No spending yet - add an expense.</div>}
        {byCat.map((x) => (
          <div key={x.c} style={{ marginBottom: 9 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, marginBottom: 4 }}>
              <span>{x.c}</span><span className="mono">{fmt(cur, x.s)}</span>
            </div>
            <div className="bar-track"><div className="bar-fill" style={{ width: `${Math.round((x.s / maxCat) * 100)}%`, background: CAT_COLORS[x.c] || 'var(--accent)' }} /></div>
          </div>
        ))}
      </div>

      {subs.length > 0 && (
        <>
          <SectionLabel>SUBSCRIPTIONS</SectionLabel>
          <div className="panel" style={{ padding: '0 12px', marginBottom: 14 }}>
            {subs.map((s) => (
              <div key={s.id} className="stmt-row">
                <span className="row-ico" style={{ color: CAT_COLORS['Subscriptions'] }}><TrendingDown size={15} /></span>
                <div className="row-main">
                  <div className="row-title">{s.name}</div>
                  <div className="row-sub">{s.recurring} billing</div>
                </div>
                <span className="amt red">{fmt(cur, s.amount)}</span>
              </div>
            ))}
          </div>
        </>
      )}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '6px 0 6px' }}>
        {['All', ...EXP_CATS].map((c) => (
          <button key={c} className={`chip ${catFilter === c ? 'active' : ''}`} onClick={() => setCatFilter(c)}>{c}</button>
        ))}
      </div>
      <SectionLabel>EXPENSES</SectionLabel>
      {(catFilter === 'All' ? expenses : expenses.filter((x) => (x.cat || 'Other') === catFilter)).map((x) => {
        const overdue = !!x.due && !(x.paid === false) && x.due < todayIso();
        return (
          <div key={x.id} className="panel raised" style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
               {x.img ? <img src={x.img} alt={x.name} style={{ width: 40, height: 40, borderRadius: 9, objectFit: 'cover', cursor: 'pointer' }} onClick={() => setViewImg(x.img || null)} /> : (
                <span className="row-ico"><TrendingDown size={16} color={CAT_COLORS[x.cat || 'Other']} /></span>
              )}
              <div className="row-main">
                <div className="row-title">{x.name}</div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center', marginTop: 2 }}>
                  {(x.cat && x.cat !== 'Other') && <span className="pill" style={{ background: CAT_COLORS[x.cat], color: '#fff' }}>{x.cat}</span>}
                  {x.recurring && x.recurring !== 'One-time' && <span className="pill" style={{ background: 'var(--accent)', color: 'var(--accentText)' }}>{x.recurring}</span>}
                  {x.subsc && <span className="pill" style={{ background: CAT_COLORS['Subscriptions'], color: '#fff' }}>Subscription</span>}
                  {x.paid === false && <span className="pill" style={{ background: 'var(--danger)', color: '#fff' }}>Unpaid</span>}
                  {x.due && <span className={`pill due${overdue ? ' overdue' : ''}`} style={overdue ? { background: 'var(--danger)', color: '#fff' } : undefined}>{x.due}</span>}
                  {x.audio && <Mic size={12} style={{ color: 'var(--muted)' }} />}
                </div>
              </div>
              <span className="amt red">{fmt(cur, x.amount)}</span>
              {onEdit && <button className="icon-btn" style={{ width: 30, height: 30 }} onClick={() => onEdit(x)}><Pencil size={14} color="var(--accent)" /></button>}
              <button className="icon-btn" style={{ width: 30, height: 30 }} onClick={() => onDelete(x.id)}><Trash2 size={14} color="var(--danger)" /></button>
            </div>
            {x.audio && <audio className="play-a" src={x.audio} controls style={{ marginTop: 8 }} />}
          </div>
        );
      })}
      <button className="btn block" style={{ marginTop: 6 }} onClick={() => { setAddingExpense(true); }}><Plus size={15} style={{ verticalAlign: -2 }} /> Add expense</button>

      <SectionLabel>LOANS & EMI PROGRESS</SectionLabel>
      {loans.map((l) => {
        const pct = l.total > 0 ? Math.min(100, Math.round((l.paid / l.total) * 100)) : 0;
        const left = l.total - l.paid;
        return (
          <div key={l.id} className="panel inset" style={{ padding: '14px 16px', marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <div className="row-title">{l.name}</div>
              <span className="row-sub mono">{fmt(cur, l.paid)} / {fmt(cur, l.total)}</span>
            </div>
            <div className="bar-track" style={{ marginBottom: 6 }}>
              <div className="bar-fill" style={{ width: `${pct}%`, background: 'var(--success)' }} />
            </div>
            <div className="day" style={{ fontSize: 11 }}>{pct}% cleared - {fmt(cur, Math.max(0, left))} left{left > 0 && l.perMonth > 0 ? ` (~${Math.ceil(left / l.perMonth)} more EMI at ${fmt(cur, l.perMonth)})` : ''}</div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <button className="btn" style={{ flex: 1 }} onClick={() => setLoans((ls) => ls.map((x) => (x.id === l.id ? { ...x, paid: Math.min(x.total, x.paid + (l.perMonth || 0)) } : x)))}>+1 EMI</button>
              <button className="btn" style={{ flex: 1 }} onClick={() => setLoans((ls) => ls.map((x) => (x.id === l.id ? { ...x, paid: x.total } : x)))}>Mark settled</button>
              <button className="icon-btn" style={{ width: 30, height: 30 }} onClick={() => setLoans((ls) => ls.filter((x) => x.id !== l.id))}><Trash2 size={14} color="var(--danger)" /></button>
            </div>
          </div>
        );
      })}
      {loanForm.on ? (
        <div className="panel" style={{ marginBottom: 12 }}>
          <input className="input" placeholder="Loan name (e.g. Car loan)" value={loanForm.name} onChange={(e) => setLoanForm({ ...loanForm, name: e.target.value })} style={{ marginBottom: 8 }} />
          <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
            <input className="input" placeholder="Total amount" inputMode="numeric" value={loanForm.total} onChange={(e) => setLoanForm({ ...loanForm, total: e.target.value.replace(/[^0-9.]/g, '') })} style={{ flex: 1 }} />
            <input className="input" placeholder="EMI/month" inputMode="numeric" value={loanForm.perMonth} onChange={(e) => setLoanForm({ ...loanForm, perMonth: e.target.value.replace(/[^0-9.]/g, '') })} style={{ flex: 1 }} />
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn accent" style={{ flex: 1 }} onClick={() => {
              const totalAmt = parseFloat(loanForm.total);
              const per = parseFloat(loanForm.perMonth) || 0;
              if (!loanForm.name.trim() || !totalAmt) { showToast('Enter the loan name and total'); return; }
              setLoans((ls) => [...ls, { id: Date.now(), name: loanForm.name.trim(), total: totalAmt, paid: 0, perMonth: per }]);
              setLoanForm({ on: false, name: '', total: '', perMonth: '' });
              showToast('Loan added');
            }}>Save loan</button>
            <button className="btn" onClick={() => setLoanForm({ on: false, name: '', total: '', perMonth: '' })}>Cancel</button>
          </div>
        </div>
      ) : (
        <button className="btn block" style={{ marginBottom: 12 }} onClick={() => setLoanForm({ on: true, name: '', total: '', perMonth: '' })}><Plus size={15} style={{ verticalAlign: -2 }} /> Track a loan / EMI</button>
      )}

      {aiText && <div className="note" style={{ marginBottom: 12 }}><Sparkles size={13} color="var(--accent)" style={{ verticalAlign: -2 }} /> <strong>AI insight:</strong> {aiText}</div>}
      <button className="btn accent block" onClick={aiInsights} disabled={aiBusy}>
        {aiBusy ? <Loader2 size={14} className="spin" style={{ verticalAlign: -2 }} /> : <Sparkles size={14} style={{ verticalAlign: -2 }} />} Ask AI for spending insights
      </button>
      <button className="btn block" style={{ marginTop: 8 }} onClick={async () => {
        const rows = [['Name', 'Amount', 'Category', 'Due', 'Recurring']];
        (catFilter === 'All' ? expenses : expenses.filter((x) => (x.cat || 'Other') === catFilter)).forEach((x) => rows.push([x.name, String(x.amount), x.cat || 'Other', x.due || '', x.recurring || '']));
        const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
        const ok = await shareTextFile(`expenses-${todayShort().replace(/\s/g, '-')}.csv`, csv, 'text/csv');
        ui.showToast(ok ? 'Expenses exported' : 'Could not export');
      }}><FileSpreadsheet size={14} style={{ verticalAlign: -2 }} /> Export expenses</button>
    {viewImg && (
      <div className="modal-back" onClick={() => setViewImg(null)} style={{ zIndex: 9999 }}>
        <img src={viewImg} alt="receipt" style={{ maxWidth: '90vw', maxHeight: '90vh', borderRadius: 12 }} onClick={(e) => e.stopPropagation()} />
      </div>
    )}
    </>
  );
}

/* ================= INCOME ================= */
function IncomeScreen({ ui, incomes, expenseTotal, addingIncome, setAddingIncome, newIncome, setNewIncome, onAdd, onDelete, onEdit, onMarkReceived, geminiKey }: {
  ui: UI; incomes: Income[]; expenseTotal: number;
  addingIncome: boolean; setAddingIncome: (v: boolean) => void;
  newIncome: { source: string; amount: string; cycle: string; expected: string; status: 'expected' | 'received'; subsc: boolean };
  setNewIncome: Dispatch<SetStateAction<{ source: string; amount: string; cycle: string; expected: string; status: 'expected' | 'received'; subsc: boolean }>>;
  onAdd: (source: string, amount: number, cycle: string, extra: { expected?: string; status?: 'expected' | 'received'; img?: string; audio?: string; subsc?: boolean }) => void;
  onDelete: (id: number) => void; onEdit?: (i: Income) => void; onMarkReceived: (id: number) => void; geminiKey: string;
}) {
  const { cur, showToast } = ui;
  const [img, setImg] = useState<string | null>(null);
  const [audio, setAudio] = useState<{ dataUrl: string; len: string } | null>(null);
  const [recording, setRecording] = useState(false);
  const [aiText, setAiText] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'All' | 'received' | 'expected'>('All');
  const [cycleFilter, setCycleFilter] = useState('All');
  const [viewImg, setViewImg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const received = incomes.filter((i) => (i.status ?? 'received') !== 'expected' && (statusFilter === 'All' || statusFilter === 'received') && (cycleFilter === 'All' || i.cycle === cycleFilter));
  const expected = incomes.filter((i) => (i.status ?? 'received') === 'expected' && (statusFilter === 'All' || statusFilter === 'expected') && (cycleFilter === 'All' || i.cycle === cycleFilter));  const total = received.reduce((s, i) => s + i.amount, 0);
  const expectedTotal = expected.reduce((s, i) => s + i.amount, 0);
  const profit = total - expenseTotal;

  const mic = async () => {
    if (Capacitor.getPlatform() !== 'android' || recording) return;
    try {
      setRecording(true);
      const a = await AudioRecorder.start();
      if (a.started) {
        showToast('Recording... tap mic to stop');
      } else { setRecording(false); showToast('Microphone not started'); }
    } catch { setRecording(false); showToast('Could not start microphone'); }
  };
  const stopMic = async () => {
    if (!recording) return;
    try {
      const r = await AudioRecorder.stop();
      setAudio({ dataUrl: r.dataUrl, len: (r.lengthMs / 1000).toFixed(1) + 's' });
    } catch { /* ignore */ }
    setRecording(false);
  };
  const filePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try { setImg(await scaleImageFile(f, 900)); } catch { showToast('Could not read that image'); }
  };

  const aiInsights = async () => {
    setAiBusy(true); setAiText(null);
    if (geminiKey.trim()) {
      const q = `Give concise income insights (3 sentences): received ${fmt(cur, total)}, expected ${fmt(cur, expectedTotal)}, expenses ${fmt(cur, expenseTotal)}, profit ${fmt(cur, profit)}. Suggest how to raise profit or chase expected income.`;
      try { setAiText(await askGemini(geminiKey.trim(), q, { incomes, expenses: [], people: [], assets: [], wallet: 0, cur })); }
      catch (e) { setAiText(`Could not reach Gemini: ${geminiErrorMessage(e)}`); }
    } else {
      setAiText(`You have made ${fmt(cur, total)} and spent ${fmt(cur, expenseTotal)}, so profit so far is ${fmt(cur, profit)} (${Math.round((expenseTotal / (total || 1)) * 100)}% spend ratio). ${expectedTotal > 0 ? `Another ${fmt(cur, expectedTotal)} is still expected.` : 'No expected income pending.'}`);
    }
    setAiBusy(false);
  };

  if (addingIncome) {
    return (
      <>
        <div className="overlay-head" style={{ padding: '4px 0 10px' }}>
          <IconBtn onClick={() => setAddingIncome(false)}><ChevronLeft size={18} /></IconBtn>
          <h2 style={{ fontSize: 17 }}>Add income</h2>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          {['Salary', 'Freelance', 'Business', 'Investment', 'Rental', 'Interest', 'Other'].map((c) => (
            <button key={c} className={`chip ${newIncome.source === c ? 'active' : ''}`} onClick={() => setNewIncome({ ...newIncome, source: c })}>{c}</button>
          ))}
        </div>
        <input className="input" placeholder="Source" value={newIncome.source} onChange={(e) => setNewIncome({ ...newIncome, source: e.target.value })} style={{ marginBottom: 10 }} />
        <input className="input" placeholder="Amount" inputMode="numeric" value={newIncome.amount} onChange={(e) => setNewIncome({ ...newIncome, amount: e.target.value.replace(/[^0-9.]/g, '') })} style={{ marginBottom: 10 }} />
        <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
          {['Monthly', 'Weekly', 'Variable', 'One-time'].map((c) => (
            <button key={c} className={`chip ${newIncome.cycle === c ? 'active' : ''}`} onClick={() => setNewIncome({ ...newIncome, cycle: c })}>{c}</button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, marginBottom: 10, alignItems: 'center' }}>
          <input className="input" type="date" value={newIncome.expected} onChange={(e) => setNewIncome({ ...newIncome, expected: e.target.value })} style={{ flex: 1 }} />
          <button className={`chip ${newIncome.status === 'expected' ? 'active' : ''}`} onClick={() => setNewIncome({ ...newIncome, status: newIncome.status === 'expected' ? 'received' : 'expected' })}>Expected</button>
        </div>
         {newIncome.cycle === 'Monthly' && (
           <button className={`chip ${newIncome.subsc ? 'active' : ''}`} style={{ marginBottom: 10 }} onClick={() => setNewIncome({ ...newIncome, subsc: !newIncome.subsc })}>Treat as a subscription</button>
         )}
         <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <button className="btn" style={{ flex: 1 }} onClick={() => fileRef.current?.click()}><Camera size={14} style={{ verticalAlign: -2 }} /> Payslip</button>
          <button className="btn" style={{ flex: 1 }} onClick={() => (recording ? stopMic() : mic())} disabled={recording && Capacitor.getPlatform() !== 'android'}>
            {recording ? <StopCircle size={14} style={{ verticalAlign: -2 }} /> : <Mic size={14} style={{ verticalAlign: -2 }} />} {recording ? 'Stop' : 'Voice'}
          </button>
        </div>
        {(img || audio) && (
          <div style={{ display: 'flex', gap: 10, marginBottom: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            {img && <img src={img} alt="payslip" style={{ width: 64, height: 64, borderRadius: 10, objectFit: 'cover' }} />}
            {audio && <><Mic size={14} /> <span className="muted" style={{ fontSize: 12 }}>voice note {audio.len}</span></>}
            <button className="btn" style={{ padding: '4px 10px', fontSize: 11 }} onClick={() => { setImg(null); setAudio(null); }}>Clear</button>
          </div>
        )}
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={filePick} />
        <button className="btn accent block" style={{ marginTop: 12 }} onClick={() => {
          const amt = parseFloat(newIncome.amount);
          if (!newIncome.source.trim() || !amt) return;
           onAdd(newIncome.source.trim(), amt, newIncome.cycle, {
             ...(newIncome.expected ? { expected: newIncome.expected } : {}),
             ...(newIncome.status === 'expected' ? { status: 'expected' as const } : {}),
             ...(newIncome.subsc ? { subsc: true } : {}),
             ...(img ? { img } : {}),
             ...(audio ? { audio: audio.dataUrl } : {}),
           });
           setNewIncome({ source: '', amount: '', cycle: 'Monthly', expected: '', status: 'received', subsc: false });
          setImg(null); setAudio(null);
          setAddingIncome(false); showToast('Income added');
        }}>Save income</button>
      </>
    );
  }

  const byFreq = ['Monthly', 'Weekly', 'Variable', 'One-time'].map((c) => ({ c, s: incomes.filter((i) => i.cycle === c).reduce((t, i) => t + i.amount, 0) })).filter((x) => x.s > 0);
  const maxFreq = byFreq[0]?.s ?? 1;

  return (
    <>
      <div className="panel" style={{ textAlign: 'center', marginBottom: 8 }}>
        <div className="muted" style={{ fontSize: 12 }}>Received this cycle</div>
        <div className="mono" style={{ fontSize: 28, fontWeight: 600, color: 'var(--success)' }}>{fmt(cur, total)}</div>
        {expectedTotal > 0 && <div className="day" style={{ fontSize: 11 }}>+ {fmt(cur, expectedTotal)} still expected</div>}
      </div>
      <div className="panel inset" style={{ textAlign: 'center', padding: 14, marginBottom: 14 }}>
        <div className="row-sub" style={{ marginBottom: 4 }}>Profit (income - expenses)</div>
        <div className={`mono`} style={{ fontSize: 26, fontWeight: 600, color: profit >= 0 ? 'var(--success)' : 'var(--danger)' }}>
          {profit >= 0 ? '+' : '\u2212'}{fmt(cur, Math.abs(profit))}
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '6px 0 6px' }}>
        {(['All', 'received', 'expected'] as const).map((s) => (
          <button key={s} className={`chip ${statusFilter === s ? 'active' : ''}`} onClick={() => setStatusFilter(s)}>{s === 'All' ? 'All' : s === 'received' ? 'Received' : 'Expected'}</button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '0 0 8px' }}>
        {(['All', 'Monthly', 'Weekly', 'Variable', 'One-time'] as const).map((s) => (
          <button key={s} className={`chip ${cycleFilter === s ? 'active' : ''}`} onClick={() => setCycleFilter(s)}>{s}</button>
        ))}
      </div>
      <SectionLabel>BY FREQUENCY</SectionLabel>
      <div className="panel inset" style={{ padding: '14px 16px', marginBottom: 14 }}>
        {byFreq.length === 0 && <div className="muted" style={{ fontSize: 12 }}>No income yet - add one above.</div>}
        {byFreq.map((x) => (
          <div key={x.c} style={{ marginBottom: 9 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, marginBottom: 4 }}>
              <span>{x.c}</span><span className="mono">{fmt(cur, x.s)}</span>
            </div>
            <div className="bar-track"><div className="bar-fill" style={{ width: `${Math.round((x.s / maxFreq) * 100)}%`, background: 'var(--success)' }} /></div>
          </div>
        ))}
      </div>

      <SectionLabel>EXPECTED PAYMENTS</SectionLabel>
      {expected.length === 0 && <div className="muted" style={{ fontSize: 12, marginBottom: 14 }}>Nothing expected right now.</div>}
      {expected.map((i) => (
        <div key={i.id} className="panel raised" style={{ marginBottom: 12 }}>
           <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
             {i.img ? <img src={i.img} alt={i.source} style={{ width: 40, height: 40, borderRadius: 9, objectFit: 'cover', cursor: 'pointer' }} onClick={() => setViewImg(i.img || null)} /> : (
               <span className="row-ico" style={{ color: 'var(--gold)' }}><TrendingUp size={16} /></span>
             )}
             <div className="row-main">
               <div className="row-title">{i.source}</div>
               <div className="row-sub">{i.cycle}{i.expected ? `  \u2022  due ${i.expected}` : ''}{i.subsc ? '  \u2022  Subscription' : ''}</div>
               {i.audio && <Mic size={12} style={{ color: 'var(--muted)' }} />}
             </div>
             <span className="amt" style={{ color: 'var(--gold)' }}>{fmt(cur, i.amount)}</span>
           </div>
             {i.audio && <audio className="play-a" src={i.audio} controls style={{ marginTop: 8 }} />}
            {onEdit && <button className="btn" style={{ marginTop: 8 }} onClick={() => onEdit(i)}><Pencil size={14} style={{ verticalAlign: -2 }} /> Edit</button>}
            <button className="btn" style={{ marginTop: 10 }} onClick={() => onMarkReceived(i.id)}><Check size={14} style={{ verticalAlign: -2 }} /> Mark as received</button>
        </div>
      ))}

      <SectionLabel>RECEIVED</SectionLabel>
      {received.map((i) => (
        <div key={i.id} className="panel raised" style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            {i.img ? <img src={i.img} alt={i.source} style={{ width: 40, height: 40, borderRadius: 9, objectFit: 'cover', cursor: 'pointer' }} onClick={() => setViewImg(i.img || null)} /> : (
              <span className="row-ico"><TrendingUp size={16} color="var(--success)" /></span>
            )}
            <div className="row-main">
              <div className="row-title">{i.source}</div>
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center', marginTop: 2 }}>
                <span className="pill" style={{ background: 'var(--success)', color: '#fff' }}>Received</span>
                 <span className="pill">{i.cycle}</span>
                {i.subsc && <span className="pill" style={{ background: CAT_COLORS['Subscriptions'], color: '#fff' }}>Subscription</span>}
                {i.audio && <Mic size={12} style={{ color: 'var(--muted)' }} />}

              </div>
            </div>
            <span className="amt green">{fmt(cur, i.amount)}</span>
            {onEdit && <button className="icon-btn" style={{ width: 30, height: 30 }} onClick={() => onEdit(i)}><Pencil size={14} color="var(--accent)" /></button>}
            <button className="icon-btn" style={{ width: 30, height: 30 }} onClick={() => onDelete(i.id)}><Trash2 size={14} color="var(--danger)" /></button>
          </div>
          {i.audio && <audio className="play-a" src={i.audio} controls style={{ marginTop: 8 }} />}
        </div>
      ))}
      <button className="btn block" style={{ marginTop: 6 }} onClick={() => setAddingIncome(true)}><Plus size={15} style={{ verticalAlign: -2 }} /> Add income</button>

      {aiText && <div className="note" style={{ marginTop: 12 }}><Sparkles size={13} color="var(--accent)" style={{ verticalAlign: -2 }} /> <strong>AI insight:</strong> {aiText}</div>}
      <button className="btn accent block" style={{ marginTop: 12 }} onClick={aiInsights} disabled={aiBusy}>
         {aiBusy ? <Loader2 size={14} className="spin" style={{ verticalAlign: -2 }} /> : <Sparkles size={14} style={{ verticalAlign: -2 }} />} Ask AI for income insights
       </button>
       <button className="btn block" style={{ marginTop: 8 }} onClick={async () => {
         const rows = [['Source', 'Amount', 'Cycle', 'Status']];
         incomes.forEach((i) => rows.push([i.source, String(i.amount), i.cycle, i.status || 'received']));
         const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
         const ok = await shareTextFile(`income-${todayShort().replace(/\s/g, '-')}.csv`, csv, 'text/csv');
         ui.showToast(ok ? 'Income exported' : 'Could not export');
        }}><FileSpreadsheet size={14} style={{ verticalAlign: -2 }} /> Export income</button>
    {viewImg && (
      <div className="modal-back" onClick={() => setViewImg(null)} style={{ zIndex: 9999 }}>
        <img src={viewImg} alt="payslip" style={{ maxWidth: '90vw', maxHeight: '90vh', borderRadius: 12 }} onClick={(e) => e.stopPropagation()} />
      </div>
    )}
      </>
    );
  }


/* ================= PAYMENT APPS ================= */
function PaymentsScreen({ ui, payApps, setPayApps, currency }: {
  ui: UI; payApps: PayApp[]; setPayApps: Dispatch<SetStateAction<PayApp[]>>; currency: string;
}) {
  const { showToast } = ui;
  const [editing, setEditing] = useState<PayApp | null>(null);
  const [adding, setAdding] = useState(false);
  const [detected, setDetected] = useState<{ name: string; pkg: string }[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanInfo, setScanInfo] = useState('');

  const scan = async () => {
    if (Capacitor.getPlatform() !== 'android') { setScanInfo('platform=' + Capacitor.getPlatform()); return; }
    if (!Capacitor.isPluginAvailable('PayOpen')) { setScanInfo('Plugin PayOpen NOT available in this build'); return; }
    setScanning(true);
    setScanInfo('');
    try {
      const r = await PayOpen.installed();
      const apps = (r && r.apps) || [];
      setDetected(apps);
      setScanInfo('Found ' + apps.length + ' app(s) [probe=' + (r?.probe ?? '?') + ', known=' + (r?.known ?? '?') + ']');
    } catch (e) {
      setDetected([]);
      setScanInfo('Error: ' + (e instanceof Error ? e.message : String(e)));
    }
    setScanning(false);
  };

  useEffect(() => { scan(); }, []);

  const addApp = (a: PayApp) => {
    setPayApps((ps) => ps.some((x) => (x.pkg && x.pkg === a.pkg) || x.name.toLowerCase() === a.name.toLowerCase()) ? ps : [...ps, a]);
  };
  const addDetected = (d: { name: string; pkg: string }) => {
    addApp({ id: Date.now(), name: d.name, upi: '', number: '', color: payBrandColor(d.name), pkg: d.pkg });
    ui.log('Added payment app: ' + d.name);
    showToast(d.name + ' added');
  };
  const addAllDetected = () => {
    const fresh = detected.filter((d) => !payApps.some((x) => (x.pkg && x.pkg === d.pkg) || x.name.toLowerCase() === d.name.toLowerCase()));
    if (!fresh.length) return;
    setPayApps((ps) => [...ps, ...fresh.map((d, i) => ({ id: Date.now() + i, name: d.name, upi: '', number: '', color: payBrandColor(d.name), pkg: d.pkg }))]);
    ui.log('Added ' + fresh.length + ' payment apps from device');
    showToast(fresh.length + ' payment apps added');
  };
  const alreadyAdded = (d: { name: string; pkg: string }) => payApps.some((x) => (x.pkg && x.pkg === d.pkg) || x.name.toLowerCase() === d.name.toLowerCase());
  const openPicker = () => { setPickerOpen(true); setQuery(''); scan(); };

  const upiLink = (a: PayApp): string => {
    const pa = a.upi || a.number;
    const q = `pa=${encodeURIComponent(pa)}&pn=${encodeURIComponent(a.name)}&cu=INR`;
    const n = a.name.toLowerCase();
    if (n.includes('google') || n.includes('gpay') || n.includes('tez')) return `tez://upi/pay?${q}`;
    if (n.includes('phonepe')) return `phonepe://pay?${q}`;
    if (n.includes('paytm')) return `paytmmp://upi/pay?${q}`;
    if (n.includes('cred')) return `credpay://upi/pay?${q}`;
    return `upi://pay?${q}`;
  };

  const pay = async (a: PayApp) => {
    if (!a.upi && !a.number && !a.pkg) { showToast('Add a UPI ID, phone number or pick an installed app first'); return; }
    if (Capacitor.getPlatform() === 'android') {
      try {
        const url = (a.upi || a.number) ? upiLink(a) : 'upi://pay?cu=INR';
        const r = await PayOpen.open({ url, ...(a.pkg ? { pkg: a.pkg } : {}) });
        if (!r.opened) showToast('No payment app found for ' + a.name + '. Is it installed?');
      } catch {
        showToast('Could not open ' + a.name + ' right now');
      }
      return;
    }
    window.open(upiLink(a), '_blank');
  };

  const editModal = (
    <div className="modal-back" onClick={() => { setEditing(null); setAdding(false); }}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ fontSize: 16, display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
          <Wallet size={16} color="var(--accent)" /> {editing ? 'Edit payment app' : 'Add payment app'}
        </h3>
        <div className="muted" style={{ fontSize: 12.5, marginBottom: 12 }}>Name your app and add its UPI ID or phone number.</div>

        {!editing && (
          <>
            <div className="sec-title" style={{ margin: '6px 0 6px' }}>QUICK PICK</div>
            <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginBottom: 10 }}>
              {PAY_BRANDS.map(([n, c]) => (
                <button key={n} className="chip" style={{ display: 'flex', gap: 6, alignItems: 'center', padding: '6px 12px' }}
                  onClick={() => setEditing({ id: Date.now(), name: n, upi: '', number: '', color: c })}>
                  <span style={{ width: 14, height: 14, borderRadius: '50%', background: c, display: 'inline-block' }} /> {n}
                </button>
              ))}
            </div>
          </>
        )}

        <input className="input block" placeholder="App name (e.g. Google Pay)" value={editing?.name ?? ''}
          onChange={(e) => { const base = editing ?? { id: Date.now(), name: '', upi: '', number: '', color: PAY_COLORS[0] }; setEditing({ ...base, name: e.target.value }); }} style={{ marginBottom: 10 }} />
        <input className="input block" placeholder="UPI ID (e.g. name@okhdfc)" value={editing?.upi ?? ''}
          onChange={(e) => setEditing((ed) => ({ ...(ed ?? { id: Date.now(), name: '', upi: '', number: '', color: PAY_COLORS[0] }), upi: e.target.value }))} style={{ marginBottom: 10 }} />
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <span className="muted" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{phoneDial(currency)}</span>
          <input className="input block" placeholder="Phone number" inputMode="tel" value={editing?.number ?? ''}
            onChange={(e) => setEditing((ed) => ({ ...(ed ?? { id: Date.now(), name: '', upi: '', number: '', color: PAY_COLORS[0] }), number: e.target.value.replace(/[^0-9]/g, '').slice(0, phoneLen(currency)) }))} style={{ flex: 1 }} />
        </div>

        <div className="sec-title" style={{ margin: '12px 0 6px' }}>COLOR</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {PAY_COLORS.map((c) => (
            <button key={c} onClick={() => setEditing((ed) => ({ ...(ed ?? { id: Date.now(), name: '', upi: '', number: '', color: c }), color: c }))}
              style={{ width: 34, height: 34, borderRadius: 12, border: 'none', cursor: 'pointer', background: c, boxShadow: (editing?.color === c ? '0 0 0 2px var(--text), 0 0 0 4px ' + c : '2px 2px 5px var(--shadowD)') }}
              aria-label={c} />
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
          <button className="btn accent" style={{ flex: 1 }} disabled={!editing?.name?.trim()}
            onClick={() => {
              if (!editing?.name?.trim()) return;
              const app: PayApp = { ...editing, name: editing.name.trim() };
              if (adding) setPayApps((ps) => [...ps, app]);
              else setPayApps((ps) => ps.map((x) => x.id === app.id ? app : x));
              setEditing(null); setAdding(false);
              showToast(adding ? 'Payment app added' : 'Payment app updated');
            }}>{editing ? 'Save app' : 'Add app'}</button>
          <button className="btn" onClick={() => { setEditing(null); setAdding(false); }}>Cancel</button>
          {!adding && editing && (
            <button className="icon-btn" style={{ color: 'var(--danger)' }} title="Remove"
              onClick={() => {
                setPayApps((ps) => ps.filter((x) => x.id !== editing.id));
                setEditing(null); setAdding(false);
                showToast('Payment app removed');
              }}><Trash2 size={16} /></button>
          )}
        </div>
      </div>
    </div>
  );

  const pickerModal = (
    <div className="modal-back" onClick={() => setPickerOpen(false)}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ fontSize: 16, display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
          <Wallet size={16} color="var(--accent)" /> Add app
        </h3>
        <div className="muted" style={{ fontSize: 12.5, marginBottom: 12 }}>Pick a payment app installed on this phone.</div>

        {Capacitor.getPlatform() !== 'android'
          ? <div className="empty">Detecting installed apps works on Android. Use "Add payment app manually" instead.</div>
          : (
            <>
              <input className="input block" placeholder="Search installed apps" value={query} onChange={(e) => setQuery(e.target.value)} style={{ marginBottom: 12 }} />
              {scanInfo && !scanInfo.startsWith('Found') && <div className="muted" style={{ fontSize: 11.5, marginBottom: 8, color: 'var(--danger)' }}>{scanInfo}</div>}
              {scanning && <div className="muted" style={{ fontSize: 12.5, marginBottom: 10 }}>Scanning installed apps...</div>}
              {!scanning && detected.length === 0 && <div className="muted" style={{ fontSize: 12.5, marginBottom: 10 }}>No UPI payment apps detected on this phone.</div>}
              <div style={{ maxHeight: 320, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {detected.filter((d) => d.name.toLowerCase().includes(query.trim().toLowerCase())).map((d) => {
                  const added = alreadyAdded(d);
                  return (
                    <div key={d.pkg} className="pay-app pay-row">
                      <span className="pay-badge" style={{ background: payBrandColor(d.name), width: 34, height: 34, borderRadius: 11, fontSize: 14 }}>{d.name.slice(0, 1).toUpperCase()}</span>
                      <span className="pay-name">{d.name}</span>
                      <button className="btn" style={{ padding: '7px 14px', marginLeft: 'auto' }} disabled={added} onClick={() => addDetected(d)}>{added ? 'Added' : 'Add'}</button>
                    </div>
                  );
                })}
              </div>
            </>
          )}

        <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
          <button className="btn accent" style={{ flex: 1 }} disabled={Capacitor.getPlatform() !== 'android' || scanning || !detected.length} onClick={addAllDetected}>Add all</button>
          <button className="btn" onClick={() => setPickerOpen(false)}>Done</button>
        </div>
      </div>
    </div>
  );
  return (
    <>
      <div className="panel inset" style={{ textAlign: 'center', padding: 16, marginBottom: 14 }}>
        <div className="nw-label"><Wallet size={12} color="var(--accent)" style={{ verticalAlign: -1 }} /> PAYMENT APPS</div>
        <div className="muted" style={{ fontSize: 12, marginTop: 6, lineHeight: 1.5 }}>Tap <strong>Add app</strong> to add a payment app installed on this phone, then pay straight through UPI.</div>
      </div>
      <SectionLabel>MY PAYMENT APPS</SectionLabel>
      {payApps.length === 0 && <div className="empty">No payment apps yet. Tap Add app to add the ones on this phone.</div>}
      <div className="book-grid">
        {payApps.map((a) => (
          <div key={a.id} className="pay-app">
            <button className="pay-app-main" onClick={() => { setEditing(a); setAdding(false); }}>
              <span className="pay-badge" style={{ background: a.color }}>{a.name.slice(0, 1).toUpperCase()}</span>
              <span className="pay-name">{a.name}</span>
              <span className="muted" style={{ fontSize: 10.5 }}>{a.upi || a.number || (a.pkg ? 'Installed app' : 'No UPI yet')}</span>
            </button>
            <button className="icon-btn" style={{ width: 30, height: 30, color: 'var(--accent)' }} onClick={() => pay(a)} aria-label={'Pay with ' + a.name}>
              <ArrowUpRight size={16} />
            </button>
          </div>
        ))}
      </div>
      <button className="btn accent block" style={{ marginTop: 14 }} onClick={openPicker}>
        <Plus size={15} style={{ verticalAlign: -2 }} /> Add app
      </button>
      {(editing || adding) && editModal}
      {pickerOpen && pickerModal}
    </>
  );
}

/* ================= DOCUMENTS ================= */
function DocumentsScreen({ ui, documents, setDocuments, geminiKey }: {
  ui: UI; documents: Doc[]; setDocuments: Dispatch<SetStateAction<Doc[]>>; geminiKey: string;
}) {
  const { showToast, cur } = ui;
  const [docCat, setDocCat] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const [preview, setPreview] = useState<Doc | null>(null);
  const [fullImg, setFullImg] = useState<string | null>(null);
  const [aiText, setAiText] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const docFileRef = useRef<HTMLInputElement>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingName, setPendingName] = useState('');

  const add = async (name?: string, file?: File) => {
    const final = (name ?? '').trim();
    if (!final) return;
    const cat = docCat ?? categorize(final);
    let img = '';
    if (file) {
      if (file.type.startsWith('image/')) {
        try { img = await scaleImageFile(file, 900); } catch { img = ''; }
      } else if (file.size > 8 * 1024 * 1024) {
        showToast('File too large - max 8 MB');
        return;
      } else {
        try {
          img = await new Promise<string>((res, rej) => {
            const fr = new FileReader();
            fr.onload = () => res(String(fr.result));
            fr.onerror = rej;
            fr.readAsDataURL(file);
          });
        } catch { img = ''; }
      }
    }
    setDocuments((ds) => [{ id: Date.now(), name: final, cat, date: todayShort(), ...(img ? { img } : {}) }, ...ds]);
    setDocCat(null);
    showToast(`Filed under ${cat}`);
  };
  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setPendingFile(f);
    setPendingName(f.name.replace(/\.[^/.]+$/, ''));
  };
  const onDocFile = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setPendingFile(f);
    setPendingName(f.name.replace(/\.[^/.]+$/, ''));
  };
  const confirmAdd = async () => {
    if (!pendingFile) return;
    const ext = pendingFile.name.includes('.') ? '.' + pendingFile.name.split('.').pop() : '';
    const nm = pendingName.trim() ? pendingName.trim() + ext : pendingFile.name;
    await add(nm, pendingFile);
    setPendingFile(null);
    setPendingName('');
  };

  const visible = documents.filter((d) => {
    if (d.private && !showHidden) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return d.name.toLowerCase().includes(q) || d.cat.toLowerCase().includes(q);
  });

  const aiFiling = async () => {
    setAiBusy(true); setAiText(null);
    if (geminiKey.trim()) {
      const q = `I have these documents: ${documents.map((d) => d.name).join(', ')}. Suggest in 2-3 short sentences what important documents I might be missing (IDs, insurance, certificates) and how to organise them better.`;
      try { setAiText(await askGemini(geminiKey.trim(), q, { incomes: [], expenses: [], people: [], assets: [], wallet: 0, cur })); }
      catch (e) { setAiText(`Could not reach Gemini: ${geminiErrorMessage(e)}`); }
    } else {
      const cats = DOC_CATS.filter((c) => documents.some((d) => d.cat === c));
      const missing = DOC_CATS.filter((c) => !documents.some((d) => d.cat === c));
      setAiText(`${documents.length} documents filed across ${cats.length} categories.${missing.length ? ` Nothing yet under: ${missing.join(', ')} - add your IDs, insurance policies and certificates there.` : ' Every category is covered - nice work.'}`);
    }
    setAiBusy(false);
  };

  const isImageSrc = (src: string) => /^data:image\//.test(src) || /^blob:/.test(src);
  const mimeOf = (src: string) => {
    const m = src.match(/^data:([^;,]+)/);
    return m ? m[1] : 'application/octet-stream';
  };
  const openDocFile = async (d: Doc) => {
    if (!d.img) return;
    if (Capacitor.getPlatform() === 'android') {
      const p = await saveToDownloads(d.img, d.name, mimeOf(d.img));
      showToast(p ? 'Saved to ' + p : 'Could not save file');
    } else {
      const a = document.createElement('a');
      a.href = d.img;
      a.download = d.name;
      a.click();
    }
  };

  if (preview) {
    const moveCat = () => {
      const idx = DOC_CATS.indexOf(preview.cat);
      const next = DOC_CATS[(idx + 1) % DOC_CATS.length];
      setDocuments((ds) => ds.map((x) => (x.id === preview.id ? { ...x, cat: next } : x)));
      setPreview({ ...preview, cat: next });
      showToast(`Moved to ${next}`);
    };
    return (
      <>
        <div className="overlay-head" style={{ padding: '4px 0 10px' }}>
          <IconBtn onClick={() => setPreview(null)}><ChevronLeft size={18} /></IconBtn>
          <h2 style={{ fontSize: 17 }}>Preview</h2>
        </div>
        <div className="panel" style={{ padding: 0, overflow: 'hidden', marginBottom: 12 }}>
          {preview.img
            ? (isImageSrc(preview.img)
              ? <img src={preview.img} alt={preview.name} onClick={() => setFullImg(preview.img!)} style={{ width: '100%', maxHeight: 300, objectFit: 'contain', background: 'var(--bg)', cursor: 'zoom-in' }} />
              : <div style={{ padding: '30px 14px', textAlign: 'center' }}><FileText size={40} style={{ color: 'var(--muted)' }} /><div className="muted" style={{ fontSize: 12, marginTop: 8 }}>{preview.name}</div></div>)
            : <div style={{ padding: '38px 0', textAlign: 'center' }}><FileText size={40} style={{ color: 'var(--muted)' }} /></div>}
        </div>
        {preview.img && isImageSrc(preview.img) && <div className="muted" style={{ fontSize: 11.5, textAlign: 'center', margin: '-4px 0 10px' }}>Tap the image to view full screen</div>}
        <div className="panel inset" style={{ padding: '6px 12px', marginBottom: 12 }}>
          <div className="stmt-row"><div className="row-title">File</div><span className="amt" style={{ fontSize: 12.5 }}>{preview.name}</span></div>
          <div className="stmt-row"><div className="row-title">Category</div><span className="amt accent" style={{ fontSize: 12.5 }}>{preview.cat}</span></div>
          <div className="stmt-row"><div className="row-title">Added</div><span className="amt" style={{ fontSize: 12.5 }}>{preview.date}</span></div>
          <div className="stmt-row"><div className="row-title">Security</div><span className="amt" style={{ fontSize: 12.5, color: preview.private ? 'var(--danger)' : 'var(--success)' }}>{preview.private ? 'Hidden / locked' : 'Visible'}</span></div>
        </div>
        {preview.img && !isImageSrc(preview.img) && (
          <button className="btn block" style={{ marginBottom: 8 }} onClick={() => openDocFile(preview)}><Download size={14} style={{ verticalAlign: -2 }} /> Save / open file</button>
        )}
        <button className="btn block" style={{ marginBottom: 8 }} onClick={moveCat}><FolderSync size={14} style={{ verticalAlign: -2 }} /> Move to another category</button>
        <button className="btn block" style={{ marginBottom: 8 }} onClick={() => {
          const next = !preview.private;
          setDocuments((ds) => ds.map((x) => (x.id === preview.id ? { ...x, private: next } : x)));
          setPreview({ ...preview, private: next });
          showToast(next ? 'Document locked - hidden from the list' : 'Document unlocked');
        }}>
          {preview.private ? <Eye size={14} style={{ verticalAlign: -2 }} /> : <Lock size={14} style={{ verticalAlign: -2 }} />} {preview.private ? 'Unlock document' : 'Lock document (hide it)'}
        </button>
        <button className="btn danger block" onClick={() => {
          setDocuments((ds) => ds.filter((x) => x.id !== preview.id));
          setPreview(null); showToast('Document removed');
        }}><Trash2 size={14} style={{ verticalAlign: -2 }} /> Delete document</button>
        {fullImg && (
          <div onClick={() => setFullImg(null)} style={{ position: 'fixed', inset: 0, zIndex: 3000, background: 'rgba(0,0,0,0.95)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
            <img src={fullImg} alt={preview.name} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
            <button aria-label="Close" onClick={(e) => { e.stopPropagation(); setFullImg(null); }} style={{ position: 'absolute', top: 18, right: 18, width: 38, height: 38, borderRadius: 19, border: 'none', background: 'rgba(255,255,255,0.16)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
              <X size={20} />
            </button>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      {pendingFile && (
        <div className="panel" style={{ marginBottom: 12 }}>
          <div className="sec-title">Name this document</div>
          <input className="input" value={pendingName} onChange={(e) => setPendingName(e.target.value)} placeholder="Document name" autoFocus />
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button className="btn ghost" style={{ flex: 1 }} onClick={() => { setPendingFile(null); setPendingName(''); }}>Cancel</button>
            <button className="btn" style={{ flex: 1 }} onClick={confirmAdd}><Check size={14} style={{ verticalAlign: -2 }} /> Save</button>
          </div>
        </div>
      )}
      <div style={{ position: 'relative', marginBottom: 10 }}>
        <Search size={15} style={{ position: 'absolute', left: 12, top: 12, color: 'var(--muted)' }} />
        <input className="input" placeholder="Search by name or category..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ paddingLeft: 36 }} />
      </div>
      <button className="btn block" style={{ marginTop: 10 }} onClick={() => fileRef.current?.click()}>
        <ImagePlus size={15} style={{ verticalAlign: -2 }} /> Pick document photo from gallery
      </button>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={onFile} />
      <button className="btn block" style={{ marginTop: 8 }} onClick={() => docFileRef.current?.click()}>
        <FileDown size={15} style={{ verticalAlign: -2 }} /> Add by filename
      </button>
      <input ref={docFileRef} type="file" accept="image/*,application/pdf,.doc,.docx,.txt,.csv,.xls,.xlsx" hidden onChange={onDocFile} />
      <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', margin: '14px 0' }}>
        {DOC_CATS.map((c) => (
          <button key={c} className={`chip ${docCat === c ? 'active' : ''}`} onClick={() => setDocCat(docCat === c ? null : c)} style={{ fontSize: 11, padding: '6px 11px' }}>{c}</button>
        ))}
      </div>
      <div className="sec-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span>FILES ({visible.length})</span>
        <button className="btn" style={{ padding: '3px 10px', fontSize: 11 }} onClick={() => { setShowHidden(!showHidden); showToast(showHidden ? 'Locked files hidden' : 'Locked files shown'); }}>
          {showHidden ? <EyeOff size={11} style={{ verticalAlign: -2 }} /> : <Eye size={11} style={{ verticalAlign: -2 }} />} {showHidden ? 'Hide locked' : 'Show locked'}
        </button>
      </div>
      {visible.length === 0 && <div className="empty">{search ? 'No files match your search.' : 'No documents yet - add one above.'}</div>}
      {visible.map((d) => (
        <div key={d.id} className="panel raised" style={{ marginBottom: 10 }} onClick={() => setPreview(d)}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            {d.img && isImageSrc(d.img) ? <img src={d.img} alt={d.name} style={{ width: 40, height: 40, borderRadius: 8, objectFit: 'cover' }} /> : (
              <span className="row-ico"><FileText size={16} /></span>
            )}
            <div className="row-main">
              <div className="row-title">{d.name}</div>
              <div className="row-sub">{d.cat} - {d.date}</div>
            </div>
            {d.private && <Lock size={13} color="var(--danger)" />}
            <ChevronRight size={15} style={{ color: 'var(--muted)' }} />
          </div>
        </div>
      ))}

      {aiText && <div className="note" style={{ marginTop: 6 }}><Sparkles size={13} color="var(--accent)" style={{ verticalAlign: -2 }} /> <strong>AI filing tip:</strong> {aiText}</div>}
      <button className="btn accent block" style={{ marginTop: 12 }} onClick={aiFiling} disabled={aiBusy}>
        {aiBusy ? <Loader2 size={14} className="spin" style={{ verticalAlign: -2 }} /> : <Sparkles size={14} style={{ verticalAlign: -2 }} />} Ask AI for filing suggestions
      </button>
    </>
  );
}

/* ================= UTILITY ================= */
function UtilityScreen({ ui, wallet, incomes, expenses, onChangeMoney }: {
  ui: UI; wallet: number; incomes: Income[]; expenses: Expense[]; onChangeMoney: (n: number) => void;
}) {
  const { cur, showToast } = ui;
  const [amount, setAmount] = useState('');
  const move = (dir: 1 | -1) => {
    const n = parseFloat(amount);
    if (!n || n <= 0) { showToast('Enter an amount'); return; }
    if (dir === -1 && n > wallet) { showToast('You only have ' + fmt(cur, wallet) + ' cash'); return; }
    onChangeMoney(dir * n);
    setAmount('');
    showToast((dir === 1 ? 'Added ' : 'Deducted ') + fmt(cur, n));
  };

  const now = new Date();
  const inMonth = (ts: number, d: Date) => {
    const x = new Date(ts);
    return x.getFullYear() === d.getFullYear() && x.getMonth() === d.getMonth();
  };
  const months = Array.from({ length: 3 }, (_, idx) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (2 - idx), 1);
    const credit = incomes.filter((i) => i.status === 'received' && inMonth(i.id, d)).reduce((s, i) => s + i.amount, 0);
    const debit = expenses.filter((x) => inMonth(x.id, d)).reduce((s, x) => s + x.amount, 0);
    return { key: `${d.getFullYear()}-${d.getMonth()}`, label: d.toLocaleString('en', { month: 'short' }), credit, debit };
  });
  const maxMonth = Math.max(1, ...months.map((m) => Math.max(m.credit, m.debit)));
  const totalCredit = months.reduce((s, m) => s + m.credit, 0);
  const totalDebit = months.reduce((s, m) => s + m.debit, 0);
  const barH = (v: number) => (v <= 0 ? 0 : Math.max(4, Math.round((v / maxMonth) * 96)));

  return (
    <>
      <div className="panel inset" style={{ textAlign: 'center', marginBottom: 16 }}>
        <div className="nw-label"><Wallet size={12} color="var(--accent)" style={{ verticalAlign: -1 }} /> CASH IN HAND</div>
        <div className="mono" style={{ fontSize: 28, fontWeight: 600, marginTop: 4 }}>{fmt(cur, wallet)}</div>
        <div className="muted" style={{ fontSize: 11.5, marginTop: 4 }}>Only the cash you add here</div>
      </div>

      <div className="panel" style={{ padding: 12 }}>
        <div className="nw-label" style={{ marginBottom: 8 }}>CASH AMOUNT</div>
        <input className="input" placeholder="Enter amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} onKeyDown={(e) => { if (e.key === 'Enter') move(1); }} />
        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
          <button className="btn accent" style={{ flex: 1 }} onClick={() => move(1)}>
            <Plus size={16} style={{ verticalAlign: -2 }} /> Add
          </button>
          <button className="btn" style={{ flex: 1 }} onClick={() => move(-1)}>
            <Minus size={16} style={{ verticalAlign: -2 }} /> Deduct
          </button>
        </div>
      </div>

      <div className="panel" style={{ marginTop: 16 }}>
        <div className="nw-label" style={{ marginBottom: 10 }}>LAST 3 MONTHS - CREDIT / DEBIT</div>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 120 }}>
          {months.map((m) => (
            <div key={m.key} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', gap: 6, height: '100%' }}>
              <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: 4, width: '100%', flex: 1 }}>
                <div title={`Credited ${fmt(cur, m.credit)}`} style={{ width: '34%', height: barH(m.credit), background: 'var(--success)', borderRadius: '6px 6px 3px 3px' }} />
                <div title={`Debited ${fmt(cur, m.debit)}`} style={{ width: '34%', height: barH(m.debit), background: 'var(--danger)', borderRadius: '6px 6px 3px 3px' }} />
              </div>
              <div className="chart-lbl">{m.label}</div>
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 16, marginTop: 10, fontSize: 11.5 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}><span style={{ width: 8, height: 8, borderRadius: 4, background: 'var(--success)' }} /> Credited {fmt(cur, totalCredit)}</span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}><span style={{ width: 8, height: 8, borderRadius: 4, background: 'var(--danger)' }} /> Debited {fmt(cur, totalDebit)}</span>
        </div>
      </div>
    </>
  );
}

/* ================= STATEMENTS ================= */
function StatementsScreen({ ui, incomes, expenses, people, assets }: {
  ui: UI; incomes: Income[]; expenses: Expense[]; people: Person[]; assets: Asset[];
}) {
  const { cur, S, showToast } = ui;
  const totalIn = incomes.reduce((s, i) => s + i.amount, 0);
  const totalOut = expenses.reduce((s, x) => s + x.amount, 0);
  const count = incomes.length + expenses.length + people.length + assets.length;

  const grouped: { title: string; icon: ReactNode; color: string; rows: { name: string; sub: string; amt: string; amtColor: string }[] }[] = [
    { title: 'income'.toUpperCase(), icon: <TrendingUp size={15} />, color: 'var(--success)', rows: incomes.map((i) => ({ name: i.source, sub: i.cycle, amt: signed(cur, i.amount), amtColor: 'var(--success)' })) },
    { title: 'expense'.toUpperCase(), icon: <TrendingDown size={15} />, color: 'var(--danger)', rows: expenses.map((x) => ({ name: x.name, sub: x.due ? `Due ${x.due}` : 'Paid', amt: signed(cur, -x.amount), amtColor: 'var(--danger)' })) },
    { title: 'network'.toUpperCase(), icon: <Users size={15} />, color: 'var(--accent)', rows: people.map((p) => ({ name: p.name, sub: p.tag, amt: signed(cur, p.balance), amtColor: p.balance >= 0 ? 'var(--success)' : 'var(--danger)' })) },
    { title: 'assets'.toUpperCase(), icon: <Gem size={15} />, color: 'var(--gold)', rows: assets.map((a) => ({ name: a.name, sub: a.cat, amt: signed(cur, a.value), amtColor: 'var(--gold)' })) },
  ];

  const share = async () => {
    const lines: string[] = [
      'LEDGEENTRY - STATEMENTS',
      'Generated ' + new Date().toLocaleString(),
      `Currency ${cur}`,
      '',
      `Total in: ${fmt(cur, totalIn)}`,
      `Total out: ${fmt(cur, totalOut)}`,
      `Entries: ${count}`,
      '',
    ];
    for (const g of grouped) {
      lines.push('=== ' + g.title + ' ===');
      if (g.rows.length === 0) lines.push('(none)');
      for (const r of g.rows) lines.push(`${r.name}  |  ${r.sub}  |  ${r.amt}`);
      lines.push('');
    }
    const ok = await sharePdf(`ledgeentry-statements-${todayShort().replace(/\s/g, '-')}.pdf`, 'LedgeEntry statements', 'LEDGEENTRY STATEMENTS', lines);
    showToast(ok ? 'Statement generated - sharing now' : 'Could not create the PDF');
  };

  return (
    <>
      <div className="greet" style={{ marginBottom: 8 }}>
        <div className="g2" style={{ fontSize: 22 }}>{S.statements}</div>
        <div className="g1" style={{ fontSize: 12.5 }}>Every entry separated by type - share as PDF anytime.</div>
      </div>
      <button className="btn accent block" style={{ marginBottom: 12 }} onClick={share}>
        <Download size={15} style={{ verticalAlign: -2 }} /> Share as PDF
      </button>
      <div className="stmt-sum">
        <div><div className="muted" style={{ fontSize: 11 }}>Total in</div><div className="sv green">{fmt(cur, totalIn)}</div></div>
        <div><div className="muted" style={{ fontSize: 11 }}>Total out</div><div className="sv red">{fmt(cur, totalOut)}</div></div>
        <div><div className="muted" style={{ fontSize: 11 }}>Entries</div><div className="sv">{count}</div></div>
      </div>
      {grouped.map((g) => (
        <div key={g.title}>
          <div className="sec-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ color: g.color }}>{g.icon}</span> {g.title}
          </div>
          <div className="panel" style={{ padding: '6px 12px' }}>
            {g.rows.length === 0
              ? <div className="empty" style={{ padding: '14px 8px' }}>No {g.title.toLowerCase()} entries yet</div>
              : g.rows.map((r, i) => (
                <div key={i} className="stmt-row">
                  <div className="row-main"><div className="row-title">{r.name}</div><div className="row-sub">{r.sub}</div></div>
                  <span className="amt" style={{ color: r.amtColor }}>{r.amt}</span>
                </div>
              ))}
          </div>
        </div>
      ))}
    </>
  );
}

/* ================= AI ================= */
type AIState = { incomes: Income[]; expenses: Expense[]; people: Person[]; assets: Asset[]; wallet: number; cur: string };

function aiAnswer(q: string, st: AIState): string {
  const t = q.toLowerCase();
  const r = (v: number) => st.cur + Math.round(Math.abs(v)).toLocaleString('en-IN');
  const totalIn = st.incomes.reduce((s, i) => s + i.amount, 0);
  const totalOut = st.expenses.reduce((s, x) => s + x.amount, 0);
  const owed = st.people.filter((p) => p.balance > 0).reduce((s, p) => s + p.balance, 0);
  const owe = st.people.filter((p) => p.balance < 0).reduce((s, p) => s + Math.abs(p.balance), 0);
  const assetTotal = st.assets.reduce((s, a) => s + a.value, 0);
  const topExp = st.expenses.slice().sort((a, b) => b.amount - a.amount)[0];
  const topInc = st.incomes.slice().sort((a, b) => b.amount - a.amount)[0];
  const received = st.incomes.filter((i) => i.status === 'received').reduce((s, i) => s + i.amount, 0);
  const netWorth = st.wallet + assetTotal + owed - owe + received - totalOut;

  if (/(spend|expense|where.*(money|go)|shopping|kharcha|spending|spent|bill)/.test(t)) {
    if (!topExp) return 'No expenses logged yet. Open the Expense tool to add your first one.';
    const pct = Math.round((topExp.amount / totalOut) * 100);
    return `This cycle you have spent ${r(totalOut)}. ${topExp.name} is your biggest expense at ${r(topExp.amount)} â€” that is ${pct}% of the total. Cutting it by 10% saves you ${r(Math.round(topExp.amount * 0.1))} every cycle.`;
  }
  if (/(asset|gold|silver|diamond|jewel|sell|worth|property|ring)/.test(t)) {
    if (!st.assets.length) return 'You have no assets logged yet. Open Assets and photograph what you own.';
    const best = st.assets.slice().sort((a, b) => b.value - a.value)[0];
    return `You own ${st.assets.length} asset${st.assets.length === 1 ? '' : 's'} valued at ${r(assetTotal)}. ${best.name} (${best.cat}) is your most valuable piece at ${r(best.value)}. If sold today, a realistic resale figure would be about ${r(Math.round(assetTotal * 0.93))}.`;
  }
  if (/(owe|debt|due|network|friend|borrow|lend|pending)/.test(t)) {
    if (!st.people.length) return 'Your network is empty. Add people who owe you or whom you owe.';
    const givers = st.people.filter((p) => p.balance > 0);
    let out = `Friends owe you ${r(owed)} and you owe ${r(owe)}. `;
    if (givers.length) out += `Biggest receivable is ${givers[0]?.name} with ${r(givers[0]?.balance ?? 0)}. `;
    out += 'Send a Remind or export a ledger to settle up.';
    return out;
  }
  if (/(income|salary|earn|revenue|pay\b|money in)/.test(t)) {
    if (!topInc) return 'No income logged yet. Open the Income tool to add your salary or earnings.';
    const pct = Math.round((topInc.amount / totalIn) * 100);
    return `You earn ${r(totalIn)} this cycle. ${topInc.source} is your top source at ${r(topInc.amount)} (${pct}% of income). Keep it steady and your savings rate stays healthy.`;
  }
  if (/(save|budget|reduce|less|plan)/.test(t)) {
    if (!totalOut) return 'Log some expenses first and I can show you exactly where to save.';
    if (!topExp) return 'Log some expenses first and I can show you exactly where to save.';
    const ten = Math.round(topExp.amount * 0.1);
    return `Your biggest lever is ${topExp.name} (${r(topExp.amount)}). A 10% trim frees ${r(ten)} per cycle â€” over a year that is ${r(ten * 12)} in savings. Try negotiating or a cheaper alternative.`;
  }
  if (/(net.?worth|balance|total|all|overview|summary|status)/.test(t)) {
    return `Hereâ€™s your position: net worth ${r(netWorth)} = cash ${r(st.wallet)} + assets ${r(assetTotal)} + income ${r(received)} - expenses ${r(totalOut)} + received ${r(owed)} - owed ${r(owe)}.`;
  }
  return `Your net worth is ${r(netWorth)}, with ${r(totalIn)} income and ${r(totalOut)} spend this cycle${topExp ? `, biggest expense ${topExp.name} (${r(topExp.amount)})` : ''}.`;
}

function geminiThinkingLevel(model: string): string | null {
  if (model === 'gemini-flash-latest') return 'low';
  if (/^gemini-3\.8/.test(model)) return 'low';
  if (/flash-lite/.test(model)) return 'minimal';
  if (/^gemini-3(?:\.\d)?-flash/.test(model)) return 'minimal';
  if (/^gemini-(3|4)(?:[.\-]|$)/.test(model)) return 'low';
  return null;
}

let geminiLastGood: { key: string; model: string } | null = null;

async function askGemini(apiKey: string, question: string, st: AIState): Promise<string> {
  const key = (apiKey || '').trim();
  if (!key) throw new Error('No Gemini API key set. Add one in the AI Assistant panel.');
  if (!/^[A-Za-z0-9._-]{20,}$/.test(key)) throw new Error('That does not look like a valid Gemini API key.');

  const totalIn = st.incomes.reduce((s, i) => s + i.amount, 0);
  const totalOut = st.expenses.reduce((s, x) => s + x.amount, 0);
  const owed = st.people.filter((p) => p.balance > 0).reduce((s, p) => s + p.balance, 0);
  const owe = st.people.filter((p) => p.balance < 0).reduce((s, p) => s + Math.abs(p.balance), 0);
  const assetTotal = st.assets.reduce((s, a) => s + a.value, 0);
  const received = st.incomes.filter((i) => i.status === 'received').reduce((s, i) => s + i.amount, 0);
  const netWorth = st.wallet + assetTotal + owed - owe + received - totalOut;
  const incomeLines = st.incomes.map((i) => `${i.source}:${i.amount}(${i.status}${i.cycle ? ',' + i.cycle : ''})`).join('; ');
  const expenseLines = st.expenses.map((x) => `${x.name}:${x.amount}(${x.cat || 'Other'}${x.due ? ',due ' + x.due : ''})`).join('; ');
  const peopleLines = st.people.map((p) => `${p.name}:${p.balance > 0 ? 'owed ' + p.balance : p.balance < 0 ? 'owe ' + Math.abs(p.balance) : 'settled'}${p.tag ? ' [' + p.tag + ']' : ''}`).join('; ');
  const assetLines = st.assets.map((a) => `${a.name}:${a.value}(${a.cat}${a.weight ? ',' + a.weight : ''})`).join('; ');
  const ctx = `You are LedgeEntry AI, a personal finance assistant with full access to the user's data. Answer concisely in 1-4 lines, plain text, no markdown, in the user's currency ${st.cur}. Summary: netWorth=${netWorth}, cash=${st.wallet}, totalIncome=${totalIn}, totalExpense=${totalOut}, owedToYou=${owed}, youOwe=${owe}, assets=${assetTotal}, receivedIncome=${received}. Incomes: ${incomeLines || 'none'}. Expenses: ${expenseLines || 'none'}. People: ${peopleLines || 'none'}. Assets: ${assetLines || 'none'}. Question: ${question}`;

  // Discover an available model for this key (cached after first success).
  let model = (geminiLastGood && geminiLastGood.key === key) ? geminiLastGood.model : null;
  if (!model) {
    try {
      const listRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`);
      if (listRes.ok) {
        const listData = await listRes.json();
        const available = (listData?.models ?? []).filter((m: { supportedGenerationMethods?: string[] }) =>
          Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent')
        );
        const preferred =
          available.find((m: { name?: string }) => /flash/i.test(m.name || '') && /lite/i.test(m.name || '')) ||
          available.find((m: { name?: string }) => /flash/i.test(m.name || '')) ||
          available[0];
        if (preferred?.name) model = String(preferred.name).replace(/^models\//, '');
      }
    } catch { /* fall through to default guess */ }
  }
  if (!model) model = 'gemini-2.0-flash';

  const generationConfig: Record<string, unknown> = { maxOutputTokens: 512 };
  const level = geminiThinkingLevel(model);
  if (level) generationConfig.thinkingConfig = { thinkingLevel: level };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: ctx }] }],
        generationConfig,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      let detail = '';
      try {
        const j = await res.json();
        detail = String(j?.error?.message ?? '');
      } catch { /* ignore parse errors */ }

      if (/API key not valid|API_KEY_INVALID|api[_ ]?key.*(invalid|not valid)/i.test(detail)) {
        throw new Error('Gemini says the API key is invalid. Create a new key at aistudio.google.com/apikey.');
      }
      if (res.status === 401 || res.status === 403) {
        throw new Error(detail || `Gemini rejected the request (${res.status}). Check your API key.`);
      }
      if (res.status === 429) {
        throw new Error('Gemini quota or rate limit reached (429). Try again later or use another key.');
      }
      throw new Error(detail || `Gemini error ${res.status}.`);
    }

    const data = await res.json();
    const parts = data?.candidates?.[0]?.content?.parts ?? [];
    const text = parts.map((p: { text?: string }) => p.text || '').join('').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    if (text) {
      geminiLastGood = { key, model };
      return text;
    }

    const blockReason = data?.promptFeedback?.blockReason;
    if (blockReason) throw new Error(`Gemini blocked the request (${blockReason}).`);
    throw new Error('Gemini returned an empty response.');
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw new Error('Gemini took too long to respond.');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

function geminiErrorMessage(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  return msg || 'Could not reach Gemini.';
}

const AI_QUICK_QS = [
  'Who built this app?',
  'Where did my money go this cycle?',
  'What is my net worth right now?',
  'Who owes me money?',
  'How can I save more?',
  'How much are my assets worth?',
  'Any bills due soon?',
  'Show my loan and EMI progress',
  'What income is still expected?',
  'Summarise my reminders',
  'How are my expenses by category?',
];

function AIScreen({ aiMsgs, setAiMsgs, onAsk, aiProvider, setAiProvider, hasGeminiKey }: {
  aiMsgs: AiMsg[]; setAiMsgs: Dispatch<SetStateAction<AiMsg[]>>; onAsk: (q: string) => Promise<string>;
  aiProvider: 'local' | 'gemini'; setAiProvider: Dispatch<SetStateAction<'local' | 'gemini'>>;
  hasGeminiKey: boolean;
}) {
  const [aiInput, setAiInput] = useState('');
  const [busy, setBusy] = useState(false);
  const listEnd = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listEnd.current?.scrollIntoView({ behavior: 'smooth' });
  }, [aiMsgs, busy]);
  const send = async (preset?: string) => {
    const text = (preset ?? aiInput).trim();
    if (!text || busy) return;
    setAiMsgs((m) => [...m, { role: 'me', text }]);
    setAiInput('');
    setBusy(true);
    try {
      const answer = await onAsk(text);
      setAiMsgs((m) => [...m, { role: 'ai', text: answer }]);
    } catch {
      setAiMsgs((m) => [...m, { role: 'ai', text: 'Something went wrong.' }]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div className="greet" style={{ marginBottom: 4 }}>
        <div className="g2" style={{ fontSize: 22 }}>AI Assistant</div>
      </div>
      <div className="panel" style={{ padding: 12, marginBottom: 8 }}>
        <div className="row-title" style={{ marginBottom: 8, display: 'flex', gap: 7, alignItems: 'center' }}>
          <Sparkles size={14} color="var(--accent)" /> AI provider
        </div>
        <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
          <button className={`chip ${aiProvider === 'local' ? 'active' : ''}`} onClick={() => setAiProvider('local')}>Built-in (offline)</button>
          <button className={`chip ${aiProvider === 'gemini' ? 'active' : ''}`} onClick={() => setAiProvider('gemini')}>Google Gemini</button>
        </div>
        {aiProvider === 'gemini' && (
          <div style={{ marginTop: 10 }}>
            <div className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
              {hasGeminiKey ? 'API key configured. Gemini is ready.' : 'No API key set. Set it in Security \u2192 API KEY.'}
            </div>
          </div>
        )}
      </div>
      {aiProvider === 'local' && (
        <div className="ai-quick-scroll" style={{ display: 'flex', gap: 7, overflowX: 'auto', paddingBottom: 4, marginBottom: 6, WebkitOverflowScrolling: 'touch' }}>
          {AI_QUICK_QS.map((q) => (
            <button key={q} className="chip" style={{ fontSize: 11, padding: '6px 11px', whiteSpace: 'nowrap', flex: '0 0 auto' }} onClick={() => send(q)} disabled={busy}>{q}</button>
          ))}
        </div>
      )}
      <div className="msg-list">
        {aiMsgs.map((m, i) => (
          <div key={i} className={`msg ${m.role === 'ai' ? 'ai' : 'me'}`}>{m.text}</div>
        ))}
        {busy && <div className="msg ai"><Loader2 size={14} className="spin" /></div>}
        <div ref={listEnd} />
      </div>
      <div className="chat-input">
        <input className="input" placeholder="Ask..." value={aiInput} onChange={(e) => setAiInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
        <button className="icon-btn" style={{ background: 'var(--accent)', color: 'var(--accentText)' }} disabled={busy || !aiInput.trim()} onClick={() => send()}><Send size={17} /></button>
      </div>
    </div>
  );
}

/* ================= PROFILE ================= */
function ProfileScreen({ ui, profile, passwordLock, onSettings, onGuide, onGuideSettings, onSecuritySettings, onAvatar, onAccount, onTemplates, onExport }: {
  ui: UI; profile: Profile; passwordLock: boolean;
  onSettings: () => void; onGuide: () => void; onGuideSettings: () => void; onSecuritySettings: () => void;
  onAvatar?: (dataUrl: string) => void; onAccount: () => void;
  onTemplates: (kind: 'invoice' | 'message' | 'reminder') => void;
  onExport: (kind: 'csv' | 'txt' | 'excel') => void;}) {
  const menu: [string, ReactNode, string, () => void, boolean][] = [
    ['Settings', <Settings size={16} />, 'Preferences & tools', onSettings, false],
    ['Guide', <Sparkles size={16} />, 'Name, look & tips', onGuideSettings, false],
    ['Security', <ShieldCheck size={16} />, passwordLock ? 'Passcode on' : 'Passcode off', onSecuritySettings, false],
    ['How LedgeEntry works', <HelpCircle size={16} />, 'Step-by-step feature guide', onGuide, false],
  ];
  return (
    <>
      <button className="panel acct-card" onClick={onAccount}>
        {onAvatar
          ? <Avatar url={profile.avatar} name={profile.name} size={46} onPick={onAvatar} onError={(m) => ui.showToast(m)} />
          : <span className="row-ico" style={{ width: 46, height: 46 }}><User size={21} /></span>}
        <div className="row-main">
          <div className="row-title" style={{ fontSize: 15.5, fontFamily: 'Sora' }}>{profile.name}</div>
          <div className="row-sub">{profile.user ? '@' + profile.user : 'On-device account'}</div>
        </div>
        <ChevronRight size={17} color="var(--muted)" />
      </button>
      <div className="panel" style={{ marginTop: 14, padding: '4px 14px' }}>
        {menu.map(([t, ic, sub, fn, danger]) => (
          <Row key={t} icon={ic} title={t} sub={sub} onClick={fn} muted={danger}
            right={danger ? <ChevronRight size={17} color="var(--danger)" /> : undefined} />
        ))}
      </div>

      <div className="sec-title">TEMPLATES</div>
      <div className="panel" style={{ padding: '4px 14px' }}>
        <Row icon={<FileSpreadsheet size={16} />} title="Invoice template" sub="Edit layout & branding" onClick={() => onTemplates('invoice')} />
        <Row icon={<MessageSquare size={16} />} title="Message templates" sub="For messages to contacts" onClick={() => onTemplates('message')} />
        <Row icon={<Bell size={16} />} title="Reminder templates" sub="Default reminder wording" onClick={() => onTemplates('reminder')} />
      </div>

      <div className="sec-title">EXPORT</div>
      <div style={{ display: 'flex', gap: 9 }}>
        <button className="btn" style={{ flex: 1 }} onClick={() => onExport('excel')}><FileSpreadsheet size={15} style={{ verticalAlign: -2 }} /> Excel</button>        <button className="btn" style={{ flex: 1 }} onClick={() => onExport('csv')}><FileText size={15} style={{ verticalAlign: -2 }} /> CSV</button>
        <button className="btn" style={{ flex: 1 }} onClick={() => onExport('txt')}><Download size={15} style={{ verticalAlign: -2 }} /> PDF</button>
      </div>

      <div className="sec-title">ABOUT</div>
      <div className="panel" style={{ padding: '4px 14px' }}>
        <Row icon={<Smartphone size={16} />} title="App version" sub={`v${APP_VERSION} (build ${APP_BUILD})`} onClick={() => checkAppUpdate(ui)} />
        <Row icon={<ShieldCheck size={16} />} title="LedgeEntry App Made By" sub={<>REEHAN AHMED SHARIFF . S<br />reehanahmedshariffs2125@gmail.com<br />Bachelor Of Computer Science (BCA)</>} right={<span />} />
      </div>
      <div style={{ height: 30 }} />
    </>
  );
}

/* ================= AUDIT OVERLAY ================= */
function AuditOverlay({ audit, onClose, onClear }: { audit: AuditEntry[]; onClose: () => void; onClear: () => void }) {
  return (
    <div className="overlay guide">
      <div className="overlay-head">
        <IconBtn onClick={onClose}><ChevronLeft size={18} /></IconBtn>
        <div>
          <h2 style={{ fontSize: 18 }}>Audit log</h2>
          <div className="muted" style={{ fontSize: 12 }}>Recent activity on this device.</div>
        </div>
      </div>
      <div className="overlay-body">
        {audit.length > 0 && (
          <button className="btn block" style={{ marginBottom: 12 }} onClick={onClear}>Clear all history</button>
        )}
        {audit.length === 0
          ? <div className="empty">No activity recorded yet.</div>
          : audit.slice().reverse().map((e) => (
            <div key={e.id} className="row">
              <span className="row-ico"><History size={16} /></span>
              <div className="row-main">
                <div className="row-title" style={{ fontSize: 13.5 }}>{e.text}</div>
                <div className="row-sub">{e.ts ? new Date(e.ts).toLocaleString() : ''}</div>
              </div>
            </div>
          ))}
        <div style={{ height: 24 }} />
      </div>
    </div>
  );
}

/* ================= ACCOUNT DRAWER ================= */
function AccountDrawer({ ui, profile, audit, onClose, onEdit, onDelete, onAvatar, currency }: {
  ui: UI; profile: Profile; audit: AuditEntry[]; onClose: () => void; onEdit: (patch: Partial<Profile>) => void;
  onDelete: () => void; onAvatar?: (dataUrl: string) => void; currency: string;
}) {
  const [field, setField] = useState<null | 'name' | 'user' | 'email' | 'phone' | 'dob'>(null);
  const [draft, setDraft] = useState('');
  const [showAudit, setShowAudit] = useState(false);
  const begin = (f: 'name' | 'user' | 'email' | 'phone' | 'dob') => {
    setDraft(f === 'name' ? profile.name : f === 'user' ? profile.user : f === 'email' ? profile.email : f === 'phone' ? profile.phone : profile.dob);
    setField(f);
  };
  const commit = () => {
    if (field === 'name') { const n = draft.trim(); if (n) onEdit({ name: n }); }
    else if (field === 'user') onEdit({ user: draft.trim().replace(/[^A-Za-z0-9._-]/g, '') });
    else if (field === 'email') onEdit({ email: draft.trim() });
    else if (field === 'phone') onEdit({ phone: draft.trim().replace(/[^0-9]/g, '').slice(0, phoneLen(currency)) });
    else if (field === 'dob') onEdit({ dob: draft.trim() });
    setField(null);
  };
  const editRow = (f: 'name' | 'user' | 'email' | 'phone' | 'dob', icon: ReactNode, title: string, value: string, prefix = '', type = 'text') => (
    <div className="row">
      <span className="row-ico">{icon}</span>
      <div className="row-main">
        <div className="row-title">{title}</div>
        {field === f
          ? <input className="input" autoFocus type={type} value={draft} onChange={(e) => setDraft(f === 'phone' ? e.target.value.replace(/[^0-9]/g, '').slice(0, phoneLen(currency)) : e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setField(null); }}
              style={{ marginTop: 6, fontSize: 13, padding: '7px 9px' }} />
          : <div className="row-sub">{value ? prefix + value : 'Not set'}</div>}
      </div>
      <button className="icon-btn" onClick={() => (field === f ? commit() : begin(f))} aria-label={field === f ? 'Save' : 'Edit'}>
        {field === f ? <Check size={16} color="var(--accent)" /> : <Pencil size={15} />}
      </button>
    </div>
  );
  if (showAudit) return <AuditOverlay audit={audit} onClose={() => setShowAudit(false)} onClear={() => { /* no-op */ }} />;
  return (
    <div className="overlay guide">
      <div className="overlay-head">
        <IconBtn onClick={onClose}><ChevronLeft size={18} /></IconBtn>
        <div>
          <h2 style={{ fontSize: 18 }}>On-device account</h2>
          <div className="muted" style={{ fontSize: 12 }}>Stored only on this device.</div>
        </div>
      </div>
      <div className="overlay-body">
        <div className="panel" style={{ display: 'flex', gap: 13, alignItems: 'center', marginBottom: 6 }}>
          {onAvatar
            ? <Avatar url={profile.avatar} name={profile.name} size={54} onPick={onAvatar} onError={(m) => ui.showToast(m)} />
            : <span className="row-ico" style={{ width: 54, height: 54 }}><User size={24} /></span>}
          <div className="row-main">
            <div className="row-title" style={{ fontFamily: 'Sora', fontSize: 16 }}>{profile.name}</div>
            <div className="row-sub" style={{ fontSize: 12 }}>{profile.user ? '@' + profile.user : 'On-device account'}</div>
          </div>
        </div>
        <SectionLabel>ACCOUNT DETAILS</SectionLabel>
        <div className="panel" style={{ padding: '4px 14px' }}>
          {editRow('name', <User size={16} />, 'Name', profile.name)}
          {editRow('user', <UserCircle size={16} />, 'Username', profile.user, '@')}
          {editRow('email', <Mail size={16} />, 'Email', profile.email)}
          {editRow('phone', <Smartphone size={16} />, 'Phone', profile.phone, phoneDial(currency) + ' ')}
          {editRow('dob', <Calendar size={16} />, 'Date of birth', profile.dob, '', 'date')}
           <div className="row" style={{ display: 'block' }}>
             <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
               <span className="row-ico"><Users size={16} /></span>
               <div className="row-title">Gender</div>
             </div>
             {profile.gender ? (
               <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingBottom: 6 }}>
                 <span className="pill active">{profile.gender}</span>
                 <button className="btn" style={{ padding: '4px 10px', fontSize: 11 }} onClick={() => onEdit({ gender: '' })}>Change</button>
               </div>
             ) : (
               <div style={{ display: 'flex', gap: 8, paddingBottom: 6 }}>
                 {['Male', 'Female', 'Other'].map((g) => (
                   <button key={g} className="chip" onClick={() => onEdit({ gender: g })}>{g}</button>
                 ))}
               </div>
             )}
           </div>
          <Row icon={<History size={16} />} title="Created" sub={profile.created || 'â€”'} />
        </div>
        <SectionLabel>DANGER ZONE</SectionLabel>
        <div className="panel" style={{ padding: '4px 14px' }}>
          <Row icon={<Trash2 size={16} />} title="Delete account & data" sub="Erase this account completely" onClick={onDelete} muted
            right={<ChevronRight size={17} color="var(--danger)" />} />
        </div>
        <div style={{ height: 24 }} />
      </div>
    </div>
  );
}

/* ================= CURRENCY PICKER ================= */
function CurrencyDrawer({ currency, busy, onPick, onClose }: {
  currency: string; busy: boolean; onPick: (code: string) => void; onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  const list = CURRENCIES.filter((c) => !query || c.code.toLowerCase().includes(query) || c.name.toLowerCase().includes(query));
  return (
    <div className="overlay settings">
      <div className="overlay-head">
        <IconBtn onClick={onClose}><ChevronLeft size={18} /></IconBtn>
        <h2>Currency</h2>
      </div>
      <div className="overlay-body">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Search size={16} color="var(--sub)" />
          <input className="input block" placeholder="Search currency" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {busy && <div className="muted" style={{ fontSize: 11.5, marginTop: 10 }}><Loader2 size={11} className="spin" style={{ verticalAlign: -2 }} /> Converting amounts...</div>}
        <div className="panel" style={{ padding: '4px 14px', marginTop: 12 }}>
          {list.length === 0
            ? <div className="muted" style={{ fontSize: 12, padding: '12px 0' }}>No currency matches.</div>
            : list.map((c) => (
              <Row key={c.code} icon={<span style={{ fontSize: 18 }}>{c.flag}</span>} title={c.name} sub={`${c.code} \u00b7 ${c.sym.trim()}`}
                onClick={() => onPick(c.code)} right={currency === c.code ? <Check size={17} color="var(--accent)" /> : undefined} />
            ))}
        </div>
        <div style={{ height: 24 }} />
      </div>
    </div>
  );
}

/* ================= LANGUAGE PICKER ================= */
function LanguageDrawer({ language, onPick, onClose }: { language: string; onPick: (code: string) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  const list = LANGS.filter((l) => !query || l.toLowerCase().includes(query));
  return (
    <div className="overlay settings">
      <div className="overlay-head">
        <IconBtn onClick={onClose}><ChevronLeft size={18} /></IconBtn>
        <h2>Language</h2>
      </div>
      <div className="overlay-body">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Search size={16} color="var(--sub)" />
          <input className="input block" placeholder="Search language" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="panel" style={{ padding: '4px 14px', marginTop: 12 }}>
          {list.length === 0
            ? <div className="muted" style={{ fontSize: 12, padding: '12px 0' }}>No language matches.</div>
            : list.map((l) => (
              <Row key={l} icon={<Globe size={16} />} title={l} onClick={() => onPick(l)} right={language === l ? <Check size={17} color="var(--accent)" /> : undefined} />
            ))}
        </div>
        <div style={{ height: 24 }} />
      </div>
    </div>
  );
}

/* ================= TEMPLATE EDITORS ================= */
type Templates = { invoiceBiz: string; invoiceNote: string; invoiceTerms: string; messageBody: string; reminderBody: string };

function TemplateDrawer({ kind, templates, onChange, onClose, currency }: {
  kind: 'invoice' | 'message' | 'reminder'; templates: Templates; onChange: (t: Templates) => void; onClose: () => void; currency: string;
}) {
  const [draft, setDraft] = useState<Templates>(templates);
  const [saved, setSaved] = useState(false);
  const [phone, setPhone] = useState('');
  const set = (k: keyof Templates, v: string) => { setDraft((d) => ({ ...d, [k]: v })); setSaved(false); };
  const save = () => { onChange(draft); setSaved(true); };
  const body = kind === 'message' ? draft.messageBody : draft.reminderBody;
  const sendWa = () => {
    onChange(draft); setSaved(true);
    const text = body.replace(/\{name\}/g, 'there').replace(/\{amount\}/g, 'the amount');
    const digits = phone.replace(/[^0-9]/g, '');
    const url = digits ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
  };
  const title = kind === 'invoice' ? 'Invoice template' : kind === 'message' ? 'Message templates' : 'Reminder templates';
  return (
    <div className="overlay settings">
      <div className="overlay-head">
        <IconBtn onClick={onClose}><ChevronLeft size={18} /></IconBtn>
        <h2>{title}</h2>
      </div>
      <div className="overlay-body">
        {kind === 'invoice' && (
          <>
            <div className="sec-title">BRANDING</div>
            <div className="panel" style={{ padding: '12px 14px' }}>
              <div className="row-title" style={{ marginBottom: 6 }}>Business name</div>
              <input className="input block" placeholder="e.g. Sharma Traders" value={draft.invoiceBiz} onChange={(e) => set('invoiceBiz', e.target.value)} />
              <div className="row-title" style={{ margin: '12px 0 6px' }}>Header note</div>
              <input className="input block" placeholder="e.g. GSTIN: 29ABCDE1234F1Z5" value={draft.invoiceNote} onChange={(e) => set('invoiceNote', e.target.value)} />
              <div className="row-title" style={{ margin: '12px 0 6px' }}>Footer / terms</div>
              <textarea className="input block" style={{ minHeight: 72 }} placeholder="e.g. Payment due within 15 days. Thank you!" value={draft.invoiceTerms} onChange={(e) => set('invoiceTerms', e.target.value)} />
            </div>
          </>
        )}
        {kind === 'message' && (
          <>
            <div className="sec-title">MESSAGE WORDING</div>
            <div className="muted" style={{ fontSize: 11.5, margin: '0 4px 8px' }}>Used as the default text when messaging a contact. Placeholders: {'{name}'}, {'{amount}'}.</div>
            <div className="panel" style={{ padding: '12px 14px' }}>
              <textarea className="input block" style={{ minHeight: 110 }} value={draft.messageBody} onChange={(e) => set('messageBody', e.target.value)} />
            </div>
          </>
        )}
        {kind === 'reminder' && (
          <>
            <div className="sec-title">REMINDER WORDING</div>
            <div className="muted" style={{ fontSize: 11.5, margin: '0 4px 8px' }}>Default text for reminders. Placeholders: {'{name}'}, {'{amount}'}.</div>
            <div className="panel" style={{ padding: '12px 14px' }}>
              <textarea className="input block" style={{ minHeight: 110 }} value={draft.reminderBody} onChange={(e) => set('reminderBody', e.target.value)} />
            </div>
          </>
        )}
        {(kind === 'message' || kind === 'reminder') && (
          <>
            <div className="sec-title">SEND ON WHATSAPP</div>
            <div className="panel" style={{ padding: '12px 14px' }}>
              <div className="row-title" style={{ marginBottom: 6 }}>Phone number</div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span className="muted" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{phoneDial(currency)}</span>
                <input className="input block" type="tel" placeholder="Leave blank to pick a contact in WhatsApp" value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^0-9]/g, '').slice(0, phoneLen(currency)))} style={{ flex: 1 }} />
              </div>
            </div>
          </>
        )}
        <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
          <button className="btn accent" style={{ flex: 1 }} onClick={save}>{saved ? 'Saved' : 'Save template'}</button>
          <button className="btn" onClick={onClose}>Close</button>
        </div>
        {(kind === 'message' || kind === 'reminder') && (
          <button className="btn block" style={{ marginTop: 8 }} onClick={sendWa}><MessageSquare size={14} style={{ verticalAlign: -2 }} /> Send on WhatsApp</button>
        )}
        <div style={{ height: 24 }} />
      </div>
    </div>
  );
}

/* ================= SETTINGS DRAWER ================= */
type SettingsState = {
  currency: string; setCurrency: (code: string) => void; currencyBusy: boolean;
  language: string; setLanguage: Dispatch<SetStateAction<string>>;
  textSize: 'small' | 'medium' | 'large'; setTextSize: Dispatch<SetStateAction<'small' | 'medium' | 'large'>>;
  darkMode: boolean; setDarkMode: Dispatch<SetStateAction<boolean>>;
  passwordLock: boolean; setPasswordLock: Dispatch<SetStateAction<boolean>>;
  faceLock: boolean; setFaceLock: Dispatch<SetStateAction<boolean>>;
  notif: { push: boolean; whatsapp: boolean; sms: boolean; email: boolean }; setNotif: Dispatch<SetStateAction<{ push: boolean; whatsapp: boolean; sms: boolean; email: boolean }>>;
  templates: { invoiceBiz: string; invoiceNote: string; invoiceTerms: string; messageBody: string; reminderBody: string };
  setTemplates: Dispatch<SetStateAction<{ invoiceBiz: string; invoiceNote: string; invoiceTerms: string; messageBody: string; reminderBody: string }>>;
  aiProvider: 'local' | 'gemini'; setAiProvider: Dispatch<SetStateAction<'local' | 'gemini'>>;
  geminiApiKey: string; setGeminiApiKey: Dispatch<SetStateAction<string>>;
  guideOn: boolean; setGuideOn: Dispatch<SetStateAction<boolean>>;
  guideName: string; setGuideName: Dispatch<SetStateAction<string>>;
  guideStyle: string; setGuideStyle: Dispatch<SetStateAction<string>>;
};
const APP_VERSION = '1.0';
const APP_BUILD = '01';
const APP_BUILD_NUM = parseInt(APP_BUILD, 10) || 1;
const SHOWCASE_URL = 'https://ledgeentry.vercel.app';
const VERSION_JSON_URL = SHOWCASE_URL + '/version.json';

async function checkAppUpdate(ui: { showToast: (m: string) => void }) {
  ui.showToast('Checking for updates...');
  try {
    const res = await fetch(VERSION_JSON_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error('fetch failed');
    const j = await res.json();
    const remoteCode = Number(j?.versionCode ?? 0);
    const remoteName = String(j?.versionName ?? '');
    const apkUrl = String(j?.apkUrl ?? '');
    if (remoteCode > APP_BUILD_NUM) {
      const msg = `Update available: v${remoteName} (build ${remoteCode}). Download now?`;
      if (window.confirm(msg)) {
        const url = apkUrl ? (apkUrl.startsWith('http') ? apkUrl : SHOWCASE_URL + '/' + apkUrl) : SHOWCASE_URL;
        window.open(url, '_blank');
      }
    } else {
      ui.showToast('You are on the latest version.');
      window.open(SHOWCASE_URL, '_blank');
    }
  } catch {
    ui.showToast('Could not check for updates. Opening website...');
    window.open(SHOWCASE_URL, '_blank');
  }
}

function SettingsDrawer({ ui, s, onClose }: { ui: UI; s: SettingsState; onClose: () => void;
}) {
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const [languageOpen, setLanguageOpen] = useState(false);
  return (
    <>
    <div className="overlay settings">
      <div className="overlay-head">
        <IconBtn onClick={onClose}><ChevronLeft size={18} /></IconBtn>
        <h2>Settings</h2>
      </div>
      <div className="overlay-body">
        <div className="sec-title">APPEARANCE</div>
        <div className="panel" style={{ padding: '4px 14px' }}>
          <Row icon={<Moon size={16} />} title="Dark mode" sub={s.darkMode ? 'On' : 'Off'} right={<Toggle on={s.darkMode} onChange={s.setDarkMode} />} />
        </div>
        <div className="sec-title">TEXT</div>
        <div className="panel" style={{ padding: '12px 14px' }}>
          <div className="row-title" style={{ marginBottom: 8, display: 'flex', gap: 7 }}><Type size={15} color="var(--accent)" /> Text size</div>
          <div style={{ display: 'flex', gap: 7 }}>
            {(['small', 'medium', 'large'] as const).map((sz) => (
              <button key={sz} className={`chip ${s.textSize === sz ? 'active' : ''}`} onClick={() => s.setTextSize(sz)}>{sz}</button>
            ))}
          </div>
        </div>
        <div className="sec-title">CURRENCY</div>
        <div className="panel" style={{ padding: '4px 14px' }}>
          <Row icon={<DollarSign size={16} />} title="Currency" sub={`${curSymbol(s.currency)} ${CURRENCIES.find((c) => c.code === s.currency)?.name ?? s.currency}`} onClick={() => setCurrencyOpen(true)} />
        </div>
        <div className="sec-title">LANGUAGE</div>
        <div className="panel" style={{ padding: '4px 14px' }}>
          <Row icon={<Globe size={16} />} title="Language" sub={s.language} onClick={() => setLanguageOpen(true)} />
        </div>

        <div className="sec-title">NOTIFICATIONS</div>
        <div className="muted" style={{ fontSize: 11.5, margin: '0 4px 8px' }}>Turn off a channel to stop receiving reminders through it.</div>
        <div className="panel" style={{ padding: '4px 14px' }}>
          <Row icon={<Smartphone size={16} />} title="In-app push" sub="Phone notifications for reminders & dues" right={<Toggle on={s.notif.push} onChange={(v) => s.setNotif({ ...s.notif, push: v })} />} />
          <Row icon={<MessageSquare size={16} />} title="WhatsApp" sub="Offer WhatsApp when messaging" right={<Toggle on={s.notif.whatsapp} onChange={(v) => s.setNotif({ ...s.notif, whatsapp: v })} />} />
          <Row icon={<Smartphone size={16} />} title="SMS" sub="Offer SMS when messaging" right={<Toggle on={s.notif.sms} onChange={(v) => s.setNotif({ ...s.notif, sms: v })} />} />
          <Row icon={<Mail size={16} />} title="Gmail / Email" sub="Offer Email when messaging" right={<Toggle on={s.notif.email} onChange={(v) => s.setNotif({ ...s.notif, email: v })} />} />
        </div>
        <div className="sec-title">PERMISSIONS</div>
        <div className="muted" style={{ fontSize: 11.5, margin: '0 4px 8px' }}>Grant access so the app can use camera, microphone and notifications.</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '0 0 12px' }}>
          <button className="btn" style={{ flex: 1 }} onClick={async () => { try { const s = await navigator.mediaDevices.getUserMedia({ video: true }); s.getTracks().forEach((t) => t.stop()); ui.showToast('Camera access granted'); } catch { ui.showToast('Camera access denied - allow Camera for LedgeEntry in Settings'); } }}>Camera</button>
          <button className="btn" style={{ flex: 1 }} onClick={async () => { try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach((t) => t.stop()); ui.showToast('Microphone access granted'); } catch { ui.showToast('Microphone access denied - allow Microphone for LedgeEntry in Settings'); } }}>Microphone</button>
          <button className="btn" style={{ flex: 1 }} onClick={async () => { const r = await sendTestNotification('LedgeEntry', 'Notifications are working'); if (r.ok) { ui.showToast('Test notification sent'); return; } ui.showToast(notifReasonText(r.reason)); await openNotifSettings(); }}>Notifications</button>
        </div>
        <div style={{ height: 30 }} />
      </div>
    </div>
    {currencyOpen && <CurrencyDrawer currency={s.currency} busy={s.currencyBusy} onPick={(code) => { s.setCurrency(code); setCurrencyOpen(false); }} onClose={() => setCurrencyOpen(false)} />}
    {languageOpen && <LanguageDrawer language={s.language} onPick={(code) => { s.setLanguage(code); setLanguageOpen(false); }} onClose={() => setLanguageOpen(false)} />}
    </>
  );
}

/* ================= GUIDE SETTINGS ================= */
function GuideSettingsDrawer({ ui, s, onClose }: { ui: UI; s: SettingsState; onClose: () => void }) {
  return (
    <div className="overlay settings">
      <div className="overlay-head">
        <IconBtn onClick={onClose}><ChevronLeft size={18} /></IconBtn>
        <h2>Guide</h2>
      </div>
      <div className="overlay-body">
        <div className="panel" style={{ padding: '12px 14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span className="sg-ava"><GuideAvatarView style={guideStyle(s.guideStyle)} size={40} /></span>
            <div className="row-main">
              <div className="row-title">App guide</div>
              <div className="row-sub">An animated helper that follows you and explains every screen</div>
            </div>
            <Toggle on={s.guideOn} onChange={(v) => { s.setGuideOn(v); if (v) ui.showToast(`${s.guideName || 'Your guide'} is ready to help`); }} />
          </div>
          <div className="muted" style={{ fontSize: 11.5, margin: '12px 0 4px' }}>Guide name</div>
          <input className="input block" placeholder="Name your guide" maxLength={14} value={s.guideName} onChange={(e) => s.setGuideName(e.target.value)} />
          <div className="muted" style={{ fontSize: 11.5, margin: '12px 0 6px' }}>Look</div>
          <div className="sg-styles">
            {GUIDE_STYLES.map((gs) => (
              <button key={gs.id} className={`sg-style ${s.guideStyle === gs.id ? 'active' : ''}`} onClick={() => s.setGuideStyle(gs.id)}>
                <GuideAvatarView style={gs} size={40} />
                <span>{gs.name}</span>
              </button>
            ))}
          </div>
          <div className="muted" style={{ fontSize: 11, marginTop: 8 }}>Tip: drag the guide anywhere on screen. Tap it to open the walkthrough for whatever screen you are on.</div>
        </div>
        <div style={{ height: 24 }} />
      </div>
    </div>
  );
}

/* ================= SECURITY SETTINGS ================= */


function SecuritySettingsDrawer({ ui, s, hasPin, onChangePin, hasPattern, onChangePattern, onSetRecovery, onClose, onAudit, onUnlockApiKey, apiKeyUnlocked, geminiApiKey, setGeminiApiKey, onBackup, onRestoreData }: {
  ui: UI; s: SettingsState; hasPin: boolean; onChangePin: () => void; hasPattern: boolean; onChangePattern: () => void; onSetRecovery: () => void; onClose: () => void; onAudit: () => void;
  onUnlockApiKey: () => void; apiKeyUnlocked: boolean; geminiApiKey: string; setGeminiApiKey: Dispatch<SetStateAction<string>>;
  onBackup?: () => void; onRestoreData?: (data: Persisted) => void;
}) {
  const { showToast } = ui;
  const [showKey, setShowKey] = useState(false);
  const [keyInput, setKeyInput] = useState(geminiApiKey);
  const [editKey, setEditKey] = useState(false);
  const restoreRef = useRef<HTMLInputElement>(null);
  return (
    <div className="overlay settings">
      <div className="overlay-head">
        <IconBtn onClick={onClose}><ChevronLeft size={18} /></IconBtn>
        <h2>Security</h2>
      </div>
      <div className="overlay-body">
        <SectionLabel>PASSCODE</SectionLabel>
        <div className="panel" style={{ padding: '4px 14px' }}>
          <Row icon={<ShieldCheck size={16} />} title="Passcode lock" sub={s.passwordLock ? 'On' : 'Off'} right={<Toggle on={s.passwordLock} onChange={s.setPasswordLock} />} />
        </div>
        <SectionLabel>LOCK METHODS</SectionLabel>
        <div className="panel" style={{ padding: '4px 14px' }}>
          <Row icon={<KeyRound size={16} />} title={hasPin ? 'Change passcode' : 'Set passcode'} sub={hasPin ? '4-digit PIN is stored on this device' : 'Add a 4-digit PIN'} onClick={onChangePin} />
          <Row icon={<Grid3x3 size={16} />} title={hasPattern ? 'Change pattern lock' : 'Set pattern lock'} sub={hasPattern ? 'Draw-to-unlock is on' : 'Draw a pattern to unlock'} onClick={onChangePattern} />
        </div>
        <SectionLabel>RECOVERY</SectionLabel>
        <div className="panel" style={{ padding: '4px 14px' }}>
          <Row icon={<KeyRound size={16} />} title="Set / Change recovery code" sub="8-character code for forgot" onClick={onSetRecovery} />
            <Row icon={<Download size={16} />} title="Backup data" sub="Save/share all your data as a file" onClick={() => { onBackup && onBackup(); }} />
            <Row icon={<Upload size={16} />} title="Restore data" sub="Load data from a backup file" onClick={() => { if (restoreRef.current) restoreRef.current.click(); }} />
        </div>
        <input ref={restoreRef} type="file" accept="application/json,.json" style={{ display: 'none' }}
          onChange={async (e) => {
            const f = e.target.files && e.target.files[0];
            e.target.value = '';
            if (!f || !onRestoreData) return;
            try {
              const text = await f.text();
              const data = JSON.parse(text) as Persisted;
              onRestoreData(data);
            } catch {
              ui.showToast('Could not read backup file');
            }
          }} />
        <div className="muted" style={{ fontSize: 11.5, margin: '6px 4px 12px' }}>Backup creates a JSON file you can share or save. Restore replaces current data with the backup.</div>
        <SectionLabel>API KEY</SectionLabel>
        {apiKeyUnlocked ? (
          <div className="panel" style={{ padding: 12, marginBottom: 14 }}>
            <div className="row-title" style={{ marginBottom: 8, display: 'flex', gap: 7, alignItems: 'center' }}>
              <Sparkles size={14} color="var(--accent)" /> Google Gemini API key
            </div>
            {geminiApiKey && !editKey ? (
              <div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input type={showKey ? 'text' : 'password'} className="input" value={showKey ? geminiApiKey : '\u2022'.repeat(Math.min(16, geminiApiKey.length) || 16)} readOnly style={{ flex: 1 }} />
                  <button className="icon-btn" onClick={() => setShowKey(v => !v)}>{showKey ? <EyeOff size={16} /> : <Eye size={16} />}</button>
                </div>
                <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                  <button className="btn block" style={{ flex: 1 }} onClick={() => { setKeyInput(geminiApiKey); setEditKey(true); setShowKey(false); }}>Change</button>
                  <button className="btn block" style={{ flex: 1 }} onClick={() => { setGeminiApiKey(''); setKeyInput(''); setEditKey(false); setShowKey(false); }}>Remove</button>
                </div>
                {geminiApiKey.length > 4 && <div className="muted" style={{ fontSize: 11, marginTop: 6 }}>Ends with \u2022\u2022\u2022\u2022{geminiApiKey.slice(-4)}</div>}
              </div>
            ) : (
              <div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input type={showKey ? 'text' : 'password'} className="input" placeholder="Paste Gemini API key" value={keyInput} onChange={(e) => setKeyInput(e.target.value)} style={{ flex: 1 }} />
                  <button className="icon-btn" onClick={() => setShowKey(v => !v)}>{showKey ? <EyeOff size={16} /> : <Eye size={16} />}</button>
                </div>
                <button className="btn block" style={{ marginTop: 8 }} disabled={!keyInput.trim()} onClick={() => { setGeminiApiKey(keyInput.trim()); s.setAiProvider('gemini'); setShowKey(false); setKeyInput(''); setEditKey(false); ui.showToast('Gemini API key saved'); }}>Save</button>
                {editKey && <button className="btn block" style={{ marginTop: 6 }} onClick={() => { setEditKey(false); setKeyInput(geminiApiKey); setShowKey(false); }}>Cancel</button>}
              </div>
            )}
          </div>
        ) : (
          <div className="panel" style={{ padding: '4px 14px' }}>
            <Row icon={<Sparkles size={16} />} title="Google Gemini API key" sub="Manage your Gemini API key" onClick={onUnlockApiKey} />
          </div>
        )}

        <SectionLabel>ACTIVITY</SectionLabel>
        <div className="panel" style={{ padding: '4px 14px' }}>
          <Row icon={<History size={16} />} title="Audit log" sub="Recent activity" onClick={() => { showToast('Audit log opened'); onAudit(); }} />
        </div>
        <div style={{ height: 24 }} />
      </div>
    </div>
  );
}

/* ================= API KEY OVERLAY ================= */
function ApiKeyOverlay({ onUnlock, pin, pattern, hasPin, hasPattern, onClose, title }: {
  onUnlock: () => void; pin: string; pattern: string; hasPin: boolean; hasPattern: boolean; onClose: () => void; title?: string;
}) {
  const [method, setMethod] = useState<'pin' | 'pattern'>(hasPattern && !hasPin ? 'pattern' : 'pin');
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);
  const [patErr, setPatErr] = useState(false);
  const pressPin = (d: string) => {
    if (d === 'back') { setPinInput((p) => p.slice(0, -1)); setPinError(false); return; }
    if (d === 'face') return;
    const np = pinInput + d;
    setPinInput(np);
    if (np.length === 4) {
      if (np === (pin || '').trim()) { setPinInput(''); onUnlock(); onClose(); }
      else { setPinError(true); window.setTimeout(() => { setPinInput(''); setPinError(false); }, 450); }
    }
  };
  const onPatDone = (seq: string) => {
    if (seq === pattern) { setPatErr(false); onUnlock(); onClose(); }
    else { setPatErr(true); window.setTimeout(() => setPatErr(false), 600); }
  };
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ fontSize: 16, display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
          <Sparkles size={16} color="var(--accent)" /> {title || 'Unlock API key'}
        </h3>
        <div className="muted" style={{ fontSize: 12.5, marginBottom: 12 }}>Enter your passcode or pattern to continue.</div>
        <div className="panel" style={{ padding: 12, marginBottom: 14 }}>
          {true ? (
            <div>
              {hasPin && hasPattern && (
                <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                  <button className={`chip ${method === 'pin' ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => setMethod('pin')}>PIN</button>
                  <button className={`chip ${method === 'pattern' ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => setMethod('pattern')}>Pattern</button>
                </div>
              )}
              {method === 'pin' && hasPin ? (
                <div>
                  <div style={{ height: 12 }} />
                  <PinDots filled={pinInput.length} error={pinError} />
                  <div style={{ height: 14 }} />
                  <div style={{ display: 'flex', justifyContent: 'center' }}>
                    <Keypad onKey={pressPin} />
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', justifyContent: 'center' }}>
                  <PatternLock onDone={onPatDone} error={patErr} />
                </div>
              )}
              {!hasPin && !hasPattern && <div className="muted" style={{ fontSize: 12 }}>No passcode set. Set one in Lock methods.</div>}
            </div>
          ) : null}
        </div>
        <div style={{ height: 24 }} />
      </div>
    </div>
  );
}

/* ================= GUIDE DRAWER ================= */
function GuideDrawer({ onClose }: { onClose: () => void }) {
  return (
    <div className="overlay guide">
      <div className="overlay-head">
        <IconBtn onClick={onClose}><ChevronLeft size={18} /></IconBtn>
        <div>
          <h2 style={{ fontSize: 18 }}>How LedgeEntry works</h2>
          <div className="muted" style={{ fontSize: 12 }}>A quick walkthrough, step by step.</div>
        </div>
      </div>
      <div className="overlay-body">
        {GUIDE_STEPS.map(([t, b], i) => (
          <div key={i} className="step">
            <div className="step-num">{i + 1}</div>
            <div>
              <div className="step-title">{t}</div>
              <div className="step-body">{b}</div>
            </div>
          </div>
        ))}
        <div style={{ height: 24 }} />
      </div>
    </div>
  );
}

/* ================= DELETE MODAL ================= */
function DeleteModal({ onClose, onConfirm }: { onClose: () => void; onConfirm: () => void }) {
  const [deleteText, setDeleteText] = useState('');
  const valid = deleteText === 'DELETE';
  return (
    <div className="modal-back" onClick={() => { setDeleteText(''); onClose(); }}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 10 }}>
          <span className="row-ico" style={{ color: 'var(--danger)' }}><AlertTriangle size={17} /></span>
          <h3 style={{ fontSize: 16, color: 'var(--danger)' }}>Delete account & data</h3>
        </div>
        <div className="muted" style={{ fontSize: 13, lineHeight: 1.5, marginBottom: 12 }}>
          This deletes your account and all data. Type <strong>DELETE</strong> to confirm.
        </div>
        <input className="input" placeholder="Type DELETE" value={deleteText} onChange={(e) => setDeleteText(e.target.value)} style={{ marginBottom: 14 }} />
        <div style={{ display: 'flex', gap: 10 }}>
          <button className="btn" style={{ flex: 1 }} onClick={() => { setDeleteText(''); onClose(); }}>Cancel</button>
          <button className={`btn ${valid ? 'danger' : ''}`} style={{ flex: 1 }} disabled={!valid} onClick={() => { setDeleteText(''); onConfirm(); }}>
            Delete account
          </button>
        </div>
      </div>
    </div>
  );
}

/* ================= TOOL OVERLAY ================= */
function ToolOverlay({ title, headless, onBack, children }: {
  title: string; headless: boolean; onBack: () => void; children: ReactNode;
}) {
  return (
    <div className="overlay">
      {!headless && (
        <div className="overlay-head">
          <IconBtn onClick={onBack}><ChevronLeft size={18} /></IconBtn>
          <h2 style={{ fontSize: 18 }}>{title}</h2>
        </div>
      )}
      <div className="overlay-body" style={{ display: 'flex', flexDirection: 'column' }}>{children}</div>
    </div>
  );
}

/* ================= MAIN APP ================= */
function Shell({ data }: { data: Persisted }) {
  const boot = data;

  const [profile, setProfile] = useState<Profile>(() => ({ ...(boot.profile as any), recoveryCode: (boot.profile as any).recoveryCode || '' }));
  const [prefs, setPrefs] = useState<Prefs>(boot.prefs);
  const [wallet, setWallet] = useState(boot.wallet);
  const [chatBooks, setChatBooks] = useState<Book[]>(boot.chatBooks);
  const [reminders, setReminders] = useState<Reminder[]>(boot.reminders);
  const [assets, setAssets] = useState<Asset[]>(boot.assets);
  const [people, setPeople] = useState<Person[]>(boot.people);
  const [expenses, setExpenses] = useState<Expense[]>(boot.expenses);
  const [incomes, setIncomes] = useState<Income[]>(boot.incomes);
  const [loans, setLoans] = useState<Loan[]>(boot.loans);
  const [documents, setDocuments] = useState<Doc[]>(boot.documents);
  const [payApps, setPayApps] = useState<PayApp[]>(boot.payApps);
  const [aiMsgsLocal, setAiMsgsLocal] = useState<AiMsg[]>([]);
  const [aiMsgsGemini, setAiMsgsGemini] = useState<AiMsg[]>([]);
  const aiMsgs = prefs.aiProvider === 'gemini' ? aiMsgsGemini : aiMsgsLocal;
  const setAiMsgs = prefs.aiProvider === 'gemini' ? setAiMsgsGemini : setAiMsgsLocal;
  const clearAiMsgs = () => { setAiMsgsLocal([]); setAiMsgsGemini([]); };
  useEffect(() => {
    const flushSave = () => {
      try {
        const s = stateRef.current;
        if (!s) return;
        const p: Persisted = { profile: s.profile, prefs: s.prefs, wallet: s.wallet, chatBooks: s.chatBooks, reminders: s.reminders, assets: s.assets, people: s.people, expenses: s.expenses, incomes: s.incomes, loans: s.loans, documents: s.documents, payApps: s.payApps, aiMsgs: [], audit: s.audit };
        saveAll(p).catch(() => {});
      } catch {}
    };
    const clear = () => {
      try { clearAiMsgs(); } catch {}
      try { window.dispatchEvent(new Event('ledgeentry:clear-calc')); } catch {}
      flushSave();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') clear();
      else if (document.visibilityState === 'visible') {
        try { clearAiMsgs(); } catch {}
        try { window.dispatchEvent(new Event('ledgeentry:clear-calc')); } catch {}
      }
    };
    window.addEventListener('pagehide', clear);
    window.addEventListener('blur', clear);
    document.addEventListener('visibilitychange', onVisibility);
    let appHandle: { remove: () => void } | undefined;
    let cancelled = false;
    if (Capacitor.isNativePlatform()) {
      CapacitorApp.addListener('appStateChange', (state: any) => {
        if (!state || state.isActive === false) clear();
      }).then((h) => {
        if (cancelled) h.remove(); else appHandle = h;
      }).catch(() => {});
    }
    return () => {
      cancelled = true;
      appHandle?.remove();
      window.removeEventListener('pagehide', clear);
      window.removeEventListener('blur', clear);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
  const [audit, setAudit] = useState<AuditEntry[]>(boot.audit);
  const [accountOpen, setAccountOpen] = useState(false);

  const stateRef = useRef<any>(null);
  stateRef.current = { profile, prefs, wallet, chatBooks, reminders, assets, people, expenses, incomes, loans, documents, payApps, audit };

  const [unlocked, setUnlocked] = useState(() => {
    try {
      if (sessionStorage.getItem('ledgeentry_unlocked') === '1') return true;
    } catch {}
    return !((boot.profile.pin && boot.prefs.passwordLock) || boot.profile.pattern);
  });
  const [tab, setTab] = useState<TabKey>('home');
  const [slideDir, setSlideDir] = useState<1 | -1>(1);
  const [activeGrid, setActiveGrid] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideSettingsOpen, setGuideSettingsOpen] = useState(false);
  const [securityOpen, setSecurityOpen] = useState(false);
  const [apiKeyOpen, setApiKeyOpen] = useState(false);
  const [apiKeyUnlocked, setApiKeyUnlocked] = useState(false);
  const [securityUnlocked, setSecurityUnlocked] = useState(false);
  const [securityUnlockOpen, setSecurityUnlockOpen] = useState(false);
  const [documentsUnlocked, setDocumentsUnlocked] = useState(false);
  const [documentsUnlockOpen, setDocumentsUnlockOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const [tplOpen, setTplOpen] = useState<null | 'invoice' | 'message' | 'reminder'>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pinSetup, setPinSetup] = useState<null | 'set' | 'change'>(null);
  const [patternSetup, setPatternSetup] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotView, setForgotView] = useState(false);
  const [recoverySetup, setRecoverySetup] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [currencyBusy, setCurrencyBusy] = useState(false);
  const toastTimer = useRef<number | null>(null);
  const saveTimer = useRef<number | null>(null);

  const backRef = useRef<() => void>(() => {});
  backRef.current = () => {
    if (deleteOpen) { setDeleteOpen(false); return; }
    if (forgotOpen) { setForgotOpen(false); return; }
    if (forgotView) { setForgotView(false); return; }
    if (pinSetup) { setPinSetup(null); return; }
    if (patternSetup) { setPatternSetup(false); return; }
    const visible = (el: Element) => {
      const r = (el as HTMLElement).getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const modal = Array.from(document.querySelectorAll('.modal-back')).filter(visible).pop() as HTMLElement | undefined;
    if (modal) { modal.click(); return; }
    const heads = Array.from(document.querySelectorAll('.overlay-head')).filter(visible);
    const head = heads[heads.length - 1];
    if (head) {
      const hb = Array.from(head.querySelectorAll('button')).find((b) => b.getAttribute('aria-label') === 'Close' || b.querySelector('svg.lucide-chevron-left'));
      if (hb) { (hb as HTMLElement).click(); return; }
    }
    const closeBtn = Array.from(document.querySelectorAll('button[aria-label="Close"]')).filter(visible).pop() as HTMLElement | undefined;
    if (closeBtn) { closeBtn.click(); return; }
    const backBtn = (Array.from(document.querySelectorAll('button svg.lucide-chevron-left')).filter(visible).pop()?.closest('button')) as HTMLElement | null;
    if (backBtn) { backBtn.click(); return; }
    if (activeGrid) { setActiveGrid(null); return; }
    if (settingsOpen) { setSettingsOpen(false); return; }
    if (accountOpen) { setAccountOpen(false); return; }
    if (guideOpen) { setGuideOpen(false); return; }
    if (guideSettingsOpen) { setGuideSettingsOpen(false); return; }
    if (securityOpen) { setSecurityOpen(false); return; }
    if (apiKeyOpen) { setApiKeyOpen(false); return; }
    if (tplOpen) { setTplOpen(null); return; }
    if (guidePanelOpen) { setGuidePanelOpen(false); return; }
    if (tab !== 'home') { setTab('home'); return; }
    CapacitorApp.exitApp();
  };

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let handle: { remove: () => void } | undefined;
    let cancelled = false;
    CapacitorApp.addListener('backButton', () => backRef.current()).then((h) => {
      if (cancelled) h.remove(); else handle = h;
    }).catch(() => {});
    return () => { cancelled = true; handle?.remove(); };
  }, []);

  useEffect(() => {
    const p: Persisted = { profile, prefs, wallet, chatBooks, reminders, assets, people, expenses, incomes, loans, documents, payApps, aiMsgs: [], audit };
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => { saveAll(p).catch(() => { /* keep running in memory */ }); }, 300);
    return () => { if (saveTimer.current) window.clearTimeout(saveTimer.current); };
  }, [profile, prefs, wallet, chatBooks, reminders, assets, people, expenses, incomes, loans, documents, payApps, audit]);

   useEffect(() => {
     setPushEnabled(prefs.notif.push);
     if (Capacitor.getPlatform() === 'android' && prefs.notif.push) {
       requestNotifPermission().catch(() => {});
        boot.reminders.forEach((r) => devSchedule(r));
     }
     // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [prefs.notif.push]);

   useEffect(() => {
     const today = todayIso();
     const advanced = reminders.map((r) => {
       if (!r.repeat || r.repeat === 'none' || !r.date) return r;
       let d = r.date;
       while (d < today) {
         const dt = new Date(d + 'T00:00:00');
         if (r.repeat === 'daily') dt.setDate(dt.getDate() + 1);
         else if (r.repeat === 'weekly') dt.setDate(dt.getDate() + 7);
         else if (r.repeat === 'monthly') dt.setMonth(dt.getMonth() + 1);
         d = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
       }
       return d === r.date ? r : { ...r, date: d };
     });
     if (advanced.some((r, i) => r.date !== reminders[i]?.date)) {
       setReminders(advanced);
       if (Capacitor.getPlatform() === 'android' && prefs.notif.push) advanced.forEach((r) => devSchedule(r));
     }
     // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);



  useEffect(() => {
    if (profile.onboarded && (!profile.acct || !profile.created)) {
      setProfile((p) => ({ ...p, acct: p.acct || genAcct(), created: p.created || todayIso() }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.onboarded]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', prefs.darkMode ? 'dark' : 'light');
    document.documentElement.setAttribute('data-size', prefs.textSize);
    const z = prefs.textSize === 'large' ? '1.12' : prefs.textSize === 'small' ? '0.9' : '1';
    document.querySelectorAll('.app').forEach((el) => {
      (el as HTMLElement).style.zoom = z;
      (el as HTMLElement).style.setProperty('font-size', `calc(14px * ${z})`);
    });
    document.body.style.background = prefs.darkMode ? dark.bg : light.bg;
  }, [prefs.darkMode, prefs.textSize]);

  const { currency, language, textSize, darkMode: darkModeP } = prefs;
  const cur = curSymbol(currency);
  const S: Lang = STRINGS[language] ?? STRINGS.English;

  function showToast(m: string) {
    setToast(m);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2200);
    // also surface the message as a system (status-bar) notification
    pushSystemNotify('LedgeEntry', m);
  }
  function logAudit(m: string) {
    setAudit((a) => [{ id: Date.now() + Math.floor(Math.random() * 1000), ts: new Date().toISOString(), text: m }, ...a].slice(0, 300));
  }
  const ui: UI = { cur, curCode: currency, S, showToast, log: logAudit };

  const totalAssets = assets.reduce((s, a) => s + a.value, 0);
  const expenseTotal = expenses.reduce((s, x) => s + x.amount, 0);
  const owedToYou = people.filter((p) => p.balance > 0).reduce((s, p) => s + p.balance, 0);
  const youOwe = people.filter((p) => p.balance < 0).reduce((s, p) => s + Math.abs(p.balance), 0);
  const incomeReceived = incomes.filter((i) => i.status === 'received').reduce((s, i) => s + i.amount, 0);
  const netWorth = totalAssets + wallet + owedToYou - youOwe + incomeReceived - expenseTotal;

  const addExpense = (name: string, amount: number, extra: { due?: string; cat?: string; recurring?: string; subsc?: boolean; img?: string; audio?: string } = {}) => {
    const id = Date.now();
    setExpenses((xs) => [...xs, { id, name, amount, ...(extra.due ? { due: extra.due } : {}), ...(extra.cat ? { cat: extra.cat } : {}), ...(extra.recurring ? { recurring: extra.recurring } : {}), ...(extra.subsc ? { subsc: true } : {}), ...(extra.img ? { img: extra.img } : {}), ...(extra.audio ? { audio: extra.audio } : {}) }]);
    if (extra.due) {
      devSchedule({ id, title: `Expense due: ${name}`, date: extra.due, time: '09:00', note: `${fmt(cur, amount)} to pay` });
    }
    logAudit(`Added expense: ${name} (${fmt(cur, amount)})`);
  };
  const updateExpense = (id: number, name: string, amount: number, extra: { due?: string; cat?: string; recurring?: string; subsc?: boolean; img?: string; audio?: string } = {}) => {
    setExpenses((xs) => xs.map((x) => x.id === id ? { ...x, name, amount, due: extra.due, cat: extra.cat, recurring: extra.recurring, subsc: extra.subsc, img: extra.img ?? x.img, audio: extra.audio ?? x.audio } : x));
    if (extra.due) devSchedule({ id, title: `Expense due: ${name}`, date: extra.due, time: '09:00', note: `${fmt(cur, amount)} to pay` });
    logAudit(`Updated expense: ${name} (${fmt(cur, amount)})`);
    showToast('Expense updated');
  };
  const addOrEditExpense = (name: string, amount: number, extra: { due?: string; cat?: string; recurring?: string; subsc?: boolean; img?: string; audio?: string } = {}) => {
    if (editingExpenseId) {
      updateExpense(editingExpenseId, name, amount, extra);
      setEditingExpenseId(null);
      setAddingExpense(false);
    } else {
      addExpense(name, amount, extra);
    }
  };
  const deleteExpense = (id: number) => {
    setExpenses((xs) => xs.filter((x) => x.id !== id));
    devCancel(id);
    showToast('Expense removed');
  };
  const addIncome = (source: string, amount: number, cycle: string, extra: { expected?: string; status?: 'expected' | 'received'; img?: string; audio?: string; subsc?: boolean } = {}) => {
    const id = Date.now();
    const status = extra.status ?? 'received';
    setIncomes((is) => [...is, { id, source, amount, cycle, ...(extra.expected ? { expected: extra.expected } : {}), status, ...(extra.subsc ? { subsc: true } : {}), ...(extra.img ? { img: extra.img } : {}), ...(extra.audio ? { audio: extra.audio } : {}) }]);    if (extra.expected && status === 'expected') {
      devSchedule({ id, title: `Expected income: ${source}`, date: extra.expected, time: '10:00', note: `${fmt(cur, amount)} expected` });
    }
  };
  const updateIncome = (id: number, source: string, amount: number, cycle: string, extra: { expected?: string; status?: 'expected' | 'received'; img?: string; audio?: string; subsc?: boolean } = {}) => {
    setIncomes((is) => is.map((x) => x.id === id ? { ...x, source, amount, cycle, expected: extra.expected, status: extra.status ?? x.status, img: extra.img ?? x.img, audio: extra.audio ?? x.audio, subsc: extra.subsc } : x));
    showToast('Income updated');
  };
  const addOrEditIncome = (source: string, amount: number, cycle: string, extra: { expected?: string; status?: 'expected' | 'received'; img?: string; audio?: string; subsc?: boolean } = {}) => {
    if (editingIncomeId) {
      updateIncome(editingIncomeId, source, amount, cycle, extra);
      setEditingIncomeId(null);
      setAddingIncome(false);
    } else {
      addIncome(source, amount, cycle, extra);
    }
  };
  const markIncomeReceived = (id: number) => {
    setIncomes((is) => is.map((x) => {
      if (x.id !== id) return x;
      return { ...x, status: 'received' };
    }));
    devCancel(id);
    showToast('Marked received');
  };
  const deleteIncome = (id: number) => {
    setIncomes((is) => is.filter((x) => x.id !== id));
    devCancel(id);
    showToast('Income removed');
  };

  const closeOverlay = () => {
    setActiveGrid(null);
    setSettingsOpen(false);
    setGuideOpen(false);
    setDeleteOpen(false);
    setForgotOpen(false);
    setForgotView(false);
    setRecoverySetup(false);
    setPinSetup(null);
    setActiveBook(null);
    setActivePerson(null);
    setAddingReminder(false);
    setAddingExpense(false);
    setAddingIncome(false);
  };
  const [activeBook, setActiveBook] = useState<number | null>(null);
  const [activePerson, setActivePerson] = useState<Person | null>(null);
   const [addingReminder, setAddingReminder] = useState(false);
   useEffect(() => {
     if (!addingReminder) {
       setEditingReminderId(null);
       setNewReminder({ title: '', date: '', note: '', time: '', repeat: 'none' });
     }
   }, [addingReminder]);
  const [newReminder, setNewReminder] = useState({ title: '', date: '', note: '', time: '', repeat: 'none' as 'none' | 'daily' | 'weekly' | 'monthly' });
  const [editingReminderId, setEditingReminderId] = useState<number | null>(null);  const [activeCat, setActiveCat] = useState('Gold');
   const [addingExpense, setAddingExpense] = useState(false);
   const [editingExpenseId, setEditingExpenseId] = useState<number | null>(null);
   useEffect(() => { if (!addingExpense) setEditingExpenseId(null); }, [addingExpense]);
  const [newExpense, setNewExpense] = useState({ name: '', amount: '', due: '', cat: 'Food', recurring: 'One-time', subsc: false });
   const [addingIncome, setAddingIncome] = useState(false);
   useEffect(() => { if (!addingIncome) setEditingIncomeId(null); }, [addingIncome]);
   const [newIncome, setNewIncome] = useState({ source: '', amount: '', cycle: 'Monthly', expected: '', status: 'received' as 'expected' | 'received', subsc: false });
   const [editingIncomeId, setEditingIncomeId] = useState<number | null>(null);
  const openGrid = (k: string) => {
    if (k === 'documents' && (profile.pin || profile.pattern) && !documentsUnlocked) {
      setDocumentsUnlockOpen(true);
      return;
    }
    setSettingsOpen(false);
    setGuideOpen(false);
    setActiveBook(null);
    setActivePerson(null);
    setActiveGrid(k);
  };
  const goTab = (k: TabKey) => {
    if (k !== tab) {
      const from = TAB_ORDER.indexOf(tab);
      const to = TAB_ORDER.indexOf(k);
      if (to !== from) setSlideDir(to > from ? 1 : -1);
    }
    setTab(k);
    setActiveGrid(null);
  };

  const swipeRef = useRef<{ x: number; y: number; at: number; fromNav: boolean } | null>(null);
  const swallowClickRef = useRef(0);
  const [navDrag, setNavDrag] = useState<number | null>(null);

  const swipeBlocked = () =>
    activeGrid !== null || settingsOpen || guideOpen || guideSettingsOpen || securityOpen || apiKeyOpen ||
    tplOpen !== null || deleteOpen || pinSetup !== null || patternSetup || forgotOpen || forgotView || accountOpen || guidePanelOpen ||
    document.querySelector('.modal-back') !== null;

  const onSwipeStart = (e: TouchEvent<HTMLDivElement>) => {
    swipeRef.current = null;
    if (e.touches.length !== 1 || swipeBlocked()) return;
    const el = e.target as Element;
    if (el.closest('input, textarea, select, [contenteditable="true"], .fg-root, .ai-quick-scroll')) return;
    const t = e.touches[0];
    swipeRef.current = { x: t.clientX, y: t.clientY, at: Date.now(), fromNav: !!el.closest('.bottom-nav') };
  };

  const navIndexAt = (clientX: number) => {
    const bar = document.querySelector('.bottom-nav');
    if (!bar) return null;
    const r = bar.getBoundingClientRect();
    return Math.max(0, Math.min(TAB_ORDER.length - 1, Math.floor(((clientX - r.left) / r.width) * TAB_ORDER.length)));
  };

  const onSwipeMove = (e: TouchEvent<HTMLDivElement>) => {
    const s = swipeRef.current;
    if (!s || !s.fromNav || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - s.x;
    const dy = t.clientY - s.y;
    if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy)) return;
    const idx = navIndexAt(t.clientX);
    if (idx !== null && idx !== navDrag) setNavDrag(idx);
  };

  const onSwipeEnd = (e: TouchEvent<HTMLDivElement>) => {
    const s = swipeRef.current;
    swipeRef.current = null;
    setNavDrag(null);
    if (!s || e.changedTouches.length === 0) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - s.x;
    const dy = t.clientY - s.y;
    if (Date.now() - s.at > (s.fromNav ? 4000 : 900)) return;
    if (Math.abs(dx) < 55 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
    if (s.fromNav) {
      const idx = navIndexAt(t.clientX);
      if (idx === null) return;
      const target = TAB_ORDER[idx];
      if (target === tab) return;
      swallowClickRef.current = Date.now() + 400;
      goTab(target);
      return;
    }
    const i = TAB_ORDER.indexOf(tab);
    const next = i + (dx < 0 ? 1 : -1);
    if (next < 0 || next >= TAB_ORDER.length) return;
    swallowClickRef.current = Date.now() + 400;
    goTab(TAB_ORDER[next]);
  };

  const onSwipeCancel = () => { swipeRef.current = null; setNavDrag(null); };

  const onAppClickCapture = (e: MouseEvent<HTMLDivElement>) => {
    if (Date.now() < swallowClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
      swallowClickRef.current = 0;
    }
  };

  const guideStyleObj = guideStyle(prefs.guideStyle);
  const guideName = prefs.guideName.trim() || 'Guide';
  const guidePos: GuidePos = (() => {
    try {
      const q = JSON.parse(prefs.guidePos || '[]');
      if (Array.isArray(q) && typeof q[0] === 'number' && typeof q[1] === 'number') return { x: q[0], y: q[1] };
    } catch { /* default position */ }
    return { x: 0.87, y: 0.79 };
  })();
  const setGuidePos = (p: GuidePos) => setPrefs((prev) => ({ ...prev, guidePos: JSON.stringify([p.x, p.y]) }));
  const [guideTip, setGuideTip] = useState<string | null>(null);
  const [guidePanelOpen, setGuidePanelOpen] = useState(false);
  const [guidePanelCtx, setGuidePanelCtx] = useState<string | null>(null);

  const guideCtx: string | null =
    guidePanelOpen ? null :
    pinSetup || patternSetup || deleteOpen ? null :
    accountOpen ? 'account' :
    securityOpen ? 'security' :
    settingsOpen ? 'settings' :
    tplOpen !== null ? 'templates' :
    activeBook !== null ? 'book' :
    activePerson !== null ? 'person' :
    addingReminder ? 'reminder-add' :
    addingExpense ? 'expense-add' :
    addingIncome ? 'income-add' :
    activeGrid ? activeGrid :
    tab;

  const guideCtxRef = useRef<string | null>(null);
  useEffect(() => {
    if (!profile.onboarded || !unlocked) return;
    if (!prefs.guideOn || !guideCtx) { setGuideTip(null); return; }
    if (guideCtxRef.current === guideCtx) return;
    const first = guideCtxRef.current === null;
    guideCtxRef.current = guideCtx;
    const tip = tipFor(guideCtx);
    if (!tip) { setGuideTip(null); return; }
    const nm = prefs.guideName.trim() || 'your guide';
    setGuideTip(first ? `Hi, I'm ${nm}. ${tip.body}` : tip.body);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guideCtx, prefs.guideOn, profile.onboarded, unlocked]);

  useEffect(() => {
    if (!prefs.guideOn) guideCtxRef.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.guideOn]);

  useEffect(() => {
    if (!guideTip) return;
    const t = window.setTimeout(() => setGuideTip(null), 7000);
    return () => window.clearTimeout(t);
  }, [guideTip]);

  useEffect(() => {
    if (!prefs.guideOn) return;
    let last = Date.now();
    const reset = () => { last = Date.now(); };
    window.addEventListener('pointerdown', reset, true);
    const iv = window.setInterval(() => {
      if (guidePanelOpen || settingsOpen || accountOpen || activeGrid) return;
      if (Date.now() - last > 30000) {
        last = Date.now();
        setGuideTip(GUIDE_NUDGES[Math.floor(Math.random() * GUIDE_NUDGES.length)]);
      }
    }, 6000);
    return () => { window.removeEventListener('pointerdown', reset, true); window.clearInterval(iv); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.guideOn, guidePanelOpen, settingsOpen, accountOpen, activeGrid]);

  const setPasswordLockSafe: Dispatch<SetStateAction<boolean>> = (v) => {
    const next = typeof v === 'function' ? v(prefs.passwordLock) : v;
    if (next && !profile.pin) { setPinSetup('set'); return; }
    if (!next) { setUnlocked(true); try { sessionStorage.setItem('ledgeentry_unlocked', '1'); } catch {} }
    setPrefs((p) => ({ ...p, passwordLock: next }));
    if (next) showToast('Passcode lock enabled');
  };
  const onSetPin = (pin: string) => {
    const wasChange = pinSetup === 'change';
    setProfile((p) => ({ ...p, pin }));
    setPrefs((p) => ({ ...p, passwordLock: true }));
    setUnlocked(true);
    try { sessionStorage.setItem('ledgeentry_unlocked', '1'); } catch {}
    setPinSetup(null);
    logAudit(wasChange ? 'Changed passcode' : 'Set passcode');
    showToast(wasChange ? 'Passcode updated' : 'Passcode saved');
    if (wasChange) setTimeout(() => setSecurityOpen(true), 40);
  };
  const onSetPattern = (pat: string) => {
    const wasChange = !!profile.pattern && patternSetup;
    setProfile((p) => ({ ...p, pattern: pat }));
    setUnlocked(true);
    try { sessionStorage.setItem('ledgeentry_unlocked', '1'); } catch {}
    setPatternSetup(false);
    logAudit(wasChange ? 'Changed pattern lock' : 'Set pattern lock');
    showToast(wasChange ? 'Pattern updated' : 'Pattern lock saved');
    if (wasChange) setTimeout(() => setSecurityOpen(true), 40);
  };
  const setFaceLockSafe: Dispatch<SetStateAction<boolean>> = (v) => {
    const next = typeof v === 'function' ? v(prefs.faceLock) : v;
    if (next && !profile.pin) { showToast('Set a passcode first'); return; }
    setPrefs((p) => ({ ...p, faceLock: next }));
  };

  const exportData = async (kind: 'csv' | 'txt' | 'excel') => {
    const rows: (string | number)[][] = [
      ['Type', 'Name', 'Amount', 'Detail'],
      ...incomes.map((i) => ['Income', i.source, i.amount, i.cycle]),
      ...expenses.map((x) => ['Expense', x.name, x.amount, x.due ?? 'Paid']),
      ...people.map((p) => [p.balance >= 0 ? 'Receivable' : 'Payable', p.name, Math.abs(p.balance), p.tag]),
      ...assets.map((a) => ['Asset', a.name, a.value, a.cat]),
      ...loans.map((l) => ['Loan', l.name, l.paid, `of ${l.total}`]),
    ];
    const stamp = todayShort().replace(/\s/g, '-');
    if (kind === 'csv') {
      const fname = `ledgeentry-${stamp}.csv`;
      const ok = await shareTextFile(fname, toCsv(rows), 'text/csv');
      showToast(ok ? 'Exported as CSV' : 'Could not export');
    } else if (kind === 'excel') {
      const fname = `ledgeentry-${stamp}.xls`;
      const ok = await shareTextFile(fname, toExcelXml(rows), 'application/vnd.ms-excel');
      showToast(ok ? 'Exported as Excel' : 'Could not export');
    } else {
      const fname = `ledgeentry-${stamp}.pdf`;
      const head = prefs.templates.invoiceBiz ? [prefs.templates.invoiceBiz, prefs.templates.invoiceNote] : ['LedgeEntry report'];
      const foot = prefs.templates.invoiceTerms ? ['', prefs.templates.invoiceTerms] : [];
      const lines = [...head, '', ...rows.map((r) => r.map((c, i) => String(c).padEnd(i === 2 ? 12 : 18).slice(0, i === 2 ? 12 : 18)).join(' | ')), ...foot];
      const ok = await sharePdf(fname, 'LedgeEntry report', 'LEDGEENTRY REPORT', lines);
      showToast(ok ? 'Exported as PDF' : 'Could not export');
    }
  };

  const resetAll = () => {
    try { setDeleteOpen(false); } catch {}
    try { setUnlocked(false); sessionStorage.removeItem('ledgeentry_unlocked'); } catch {}
    setProfile((p) => ({ ...p, onboarded: false }));
    setPrefs((p) => ({ ...p, passwordLock: false }));
    setWallet(0);
    clearAiMsgs();
    setDocuments([]);
    setChatBooks([]);
    setReminders([]);
    setAssets([]);
    setPeople([]);
    setExpenses([]);
    setIncomes([]);
    setLoans([]);
    setPayApps([]);
    setAudit([]);
    try { wipeAll().catch(() => {}); } catch {}
    showToast('Account deleted');
  };

  const onForgotFromLock = () => {
    setForgotView(true);
  };

  const aiGet = async (q: string): Promise<string> => {
    if (/who\s+(built|made|created|developed)\s+(this\s+)?app/i.test(q.trim())) {
      return 'REEHAN AHMED SHARIFF.S has Developed this App.';
    }
    const key = (prefs.geminiApiKey || '').trim();
    if (key) {
      try {
        return await askGemini(key, q, { incomes, expenses, people, assets, wallet, cur });
      } catch (e) {
        return `Gemini error: ${geminiErrorMessage(e)}`;
      }
    }
    if (prefs.aiProvider === 'gemini') {
      return 'Add your Gemini API key in the panel above, or switch to Built-in (offline).';
    }
    return aiAnswer(q, { incomes, expenses, people, assets, wallet, cur });
  };

  const changeCurrency = async (code: string) => {
    const from = prefs.currency;
    if (code === from) return;
    const fromName = CURRENCIES.find((c) => c.code === from)?.name ?? from;
    const toName = CURRENCIES.find((c) => c.code === code)?.name ?? code;
    if (!window.confirm(`Convert all saved amounts from ${fromName} (${from}) to ${toName} (${code}) using the latest rate? This permanently updates your data.`)) return;
    setCurrencyBusy(true);
    let rate = 1;
    let live = false;
    try {
      const res = await fetch(`https://open.er-api.com/v6/latest/${from}`);
      if (!res.ok) throw new Error('net');
      const j = (await res.json()) as { rates?: Record<string, number> };
      const r = j.rates?.[code];
      if (typeof r === 'number' && isFinite(r) && r > 0) { rate = r; live = true; } else { throw new Error('rate'); }
    } catch {
      const f = FALLBACK_RATES[from] ?? 1;
      const t = FALLBACK_RATES[code] ?? 1;
      rate = t / f;
      live = false;
    }
    const c = (n: number) => Math.round(n * rate * 100) / 100;
    setWallet((w) => c(w));
    setIncomes((xs) => xs.map((x) => ({ ...x, amount: c(x.amount) })));
    setExpenses((xs) => xs.map((x) => ({ ...x, amount: c(x.amount) })));
    setPeople((xs) => xs.map((x) => ({ ...x, balance: c(x.balance), txs: (x.txs || []).map((t) => ({ ...t, amount: c(t.amount) })) })));
    setAssets((xs) => xs.map((x) => ({ ...x, value: c(x.value) })));
    setLoans((xs) => xs.map((x) => ({ ...x, total: c(x.total), paid: c(x.paid), perMonth: c(x.perMonth) })));
    setPrefs((p) => ({ ...p, currency: code }));
    setCurrencyBusy(false);
    showToast(`${live ? 'Live' : 'Offline'} rate: 1 ${from} = ${rate.toFixed(4)} ${code}`);
    logAudit(`Currency changed to ${code}`);
  };

  const onBackup = async () => {
    const data: Persisted = { profile, prefs, wallet, chatBooks, reminders, assets, people, expenses, incomes, loans, documents, payApps, aiMsgs: [], audit };
    const json = JSON.stringify(data);
    const stamp = todayShort().replace(/\\s/g, '-');
    const fname = `ledgeentry-backup-${stamp}.json`;
    const ok = await shareTextFile(fname, json, 'application/json');
    showToast(ok ? 'Backup shared/saved' : 'Could not create backup');
    if (ok) logAudit('Created data backup');
  };
  const onRestoreData = (data: Persisted) => {
    if (!data || !data.profile) { showToast('Invalid backup file'); return; }
    if (!window.confirm('Restore will replace all current data with the backup. Continue?')) return;
    setProfile(data.profile);
    setPrefs(data.prefs ?? prefs);
    setWallet(typeof data.wallet === 'number' ? data.wallet : 0);
    setChatBooks(Array.isArray(data.chatBooks) ? data.chatBooks : []);
    setReminders(Array.isArray(data.reminders) ? data.reminders : []);
    setAssets(Array.isArray(data.assets) ? data.assets : []);
    setPeople(Array.isArray(data.people) ? data.people : []);
    setExpenses(Array.isArray(data.expenses) ? data.expenses : []);
    setIncomes(Array.isArray(data.incomes) ? data.incomes : []);
    setLoans(Array.isArray(data.loans) ? data.loans : []);
    setDocuments(Array.isArray(data.documents) ? data.documents : []);
    setPayApps(Array.isArray(data.payApps) ? data.payApps : []);
    setAudit(Array.isArray(data.audit) ? data.audit : []);
    clearAiMsgs();
    try { saveAll({ ...data, aiMsgs: [] }).catch(() => {}); } catch {}
    showToast('Data restored from backup');
    logAudit('Restored data from backup');
  };

  const settings: SettingsState = {
    currency, setCurrency: changeCurrency, currencyBusy,
    language, setLanguage: (v) => setPrefs((p) => {
      const next = typeof v === 'function' ? (v as (x: string) => string)(p.language) : v;
      if (next !== p.language) logAudit(`Language changed to ${next}`);
      return { ...p, language: next };
    }),
    textSize, setTextSize: (v) => setPrefs((p) => ({ ...p, textSize: typeof v === 'function' ? (v as (x: 'small' | 'medium' | 'large') => 'small' | 'medium' | 'large')(p.textSize) : v })),
    darkMode: darkModeP, setDarkMode: (v) => setPrefs((p) => ({ ...p, darkMode: typeof v === 'function' ? (v as (x: boolean) => boolean)(p.darkMode) : v })),
    passwordLock: prefs.passwordLock, setPasswordLock: setPasswordLockSafe,
    faceLock: prefs.faceLock, setFaceLock: setFaceLockSafe,
    notif: prefs.notif, setNotif: (v) => setPrefs((p) => {
      const next = typeof v === 'function' ? v(p.notif) : v;
      setPushEnabled(next.push);
      if (next.push && !p.notif.push) requestNotifPermission().catch(() => {});
      return { ...p, notif: next };
    }),
    templates: prefs.templates, setTemplates: (v) => setPrefs((p) => ({ ...p, templates: typeof v === 'function' ? v(p.templates) : v })),
    aiProvider: prefs.aiProvider, setAiProvider: (v) => setPrefs((p) => ({ ...p, aiProvider: typeof v === 'function' ? v(p.aiProvider) : v })),
    geminiApiKey: prefs.geminiApiKey, setGeminiApiKey: (v) => setPrefs((p) => ({ ...p, geminiApiKey: typeof v === 'function' ? v(p.geminiApiKey) : v })),
    guideOn: prefs.guideOn, setGuideOn: (v) => setPrefs((p) => ({ ...p, guideOn: typeof v === 'function' ? v(p.guideOn) : v })),
    guideName: prefs.guideName, setGuideName: (v) => setPrefs((p) => ({ ...p, guideName: typeof v === 'function' ? v(p.guideName) : v })),
    guideStyle: prefs.guideStyle, setGuideStyle: (v) => setPrefs((p) => ({ ...p, guideStyle: typeof v === 'function' ? v(p.guideStyle) : v })),
  };

  if (!profile.onboarded) {
    return (
      <Chrome showUtility={false} center>
        <WelcomeScreen initialName={profile.name} hasPin={!!profile.pin} currency={prefs.currency} onToast={showToast} onDone={(name, email, phone, pin, pattern) => {
          setProfile((p) => ({ ...p, name, email, phone, pin, pattern, onboarded: true, acct: p.acct || genAcct(), created: p.created || todayIso(), user: p.user || name.trim().split(/\s+/)[0].toLowerCase().replace(/[^a-z0-9]/g, '') }));
          logAudit('On-device account created');
          if (pin || pattern) setPrefs((p) => ({ ...p, passwordLock: !!pin }));
          setPushEnabled(true);
          setPrefs((p) => ({ ...p, notif: { ...p.notif, push: true } }));
          setUnlocked(true);
          try { sessionStorage.setItem('ledgeentry_unlocked', '1'); } catch {}
          requestNotifPermission().then((ok) => { if (ok) pushSystemNotify('Welcome', 'Hi ' + name.split(' ')[0] + ', your account is ready!'); }).catch(() => {});
          showToast('Welcome, ' + name.split(' ')[0] + '!');
        }} />
      </Chrome>
    );
  }
  if (!unlocked) {
    return (
      <Chrome showUtility={false} center>
        {forgotView ? (
          <ForgotRecoveryLock name={profile.name.split(' ')[0]} recoveryCode={profile.recoveryCode || ''} onBack={() => setForgotView(false)} onUnlockDocs={() => {
            setForgotView(false);
            setDocuments([]);
            try { clearAiMsgs(); } catch {}
            try { window.dispatchEvent(new Event('ledgeentry:clear-calc')); } catch {}
            setProfile((p) => ({ ...p, pin: '', pattern: '' }));
            setPrefs((p) => ({ ...p, passwordLock: false }));
            setUnlocked(true);
            try { sessionStorage.setItem('ledgeentry_unlocked', '1'); } catch {}
            showToast('Documents cleared. Set passcode/pattern in Security');
          }} onDeleteAccount={() => {
            setForgotView(false);
            setUnlocked(false);
            try { sessionStorage.removeItem('ledgeentry_unlocked'); } catch {}
            setProfile((p) => ({ ...p, onboarded: false }));
            setPrefs((p) => ({ ...p, passwordLock: false }));
            setDocuments([]);
            setChatBooks([]);
            setReminders([]);
            setAssets([]);
            setPeople([]);
            setExpenses([]);
            setIncomes([]);
            setLoans([]);
            setPayApps([]);
            setAudit([]);
            try { wipeAll().catch(() => {}); } catch {}
            showToast('Account deleted');
          }} />
        ) : (
          <LockScreen name={profile.name.split(' ')[0]} pin={profile.pin} pattern={profile.pattern} faceLock={prefs.faceLock} onUnlock={() => { setUnlocked(true); try { sessionStorage.setItem('ledgeentry_unlocked', '1'); } catch {} }} onReset={onForgotFromLock} />
        )}
      </Chrome>
    );
  }

  const titles: Record<string, string> = {
    books: 'Chat Books', reminders: 'Reminders', assets: 'Assets', network: 'Network',
    expense: 'Expense', income: 'Income', calculator: 'Calculator', documents: 'Documents', utility: 'Utility',
  };

  const nav: [typeof tab, string, ReactNode][] = [
    ['home', S.home, <Home size={19} />],
    ['statements', S.statements, <FileText size={19} />],
    ['pay', 'Pay', <Wallet size={19} />],
    ['ai', S.ai, <Sparkles size={19} />],
    ['profile', S.profile, <User size={19} />],
  ];

  let body: ReactNode = null;
  if (activeGrid === 'books') body = <BooksScreen ui={ui} books={chatBooks} setBooks={setChatBooks} activeBook={activeBook} setActiveBook={setActiveBook} />;
   else if (activeGrid === 'reminders') body = <RemindersScreen reminders={reminders} addingReminder={addingReminder} setAddingReminder={setAddingReminder} newReminder={newReminder} setNewReminder={setNewReminder} onAdd={() => {
     if (!newReminder.title.trim()) return;
     if (newReminder.repeat && newReminder.repeat !== 'none' && newReminder.date) {
       const today = todayIso();
       let d = newReminder.date;
       while (d < today) {
         const dt = new Date(d + 'T00:00:00');
         if (newReminder.repeat === 'daily') dt.setDate(dt.getDate() + 1);
         else if (newReminder.repeat === 'weekly') dt.setDate(dt.getDate() + 7);
         else if (newReminder.repeat === 'monthly') dt.setMonth(dt.getMonth() + 1);
         d = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
       }
       newReminder.date = d;
     }
     if (editingReminderId) {
       const r: Reminder = { id: editingReminderId, title: newReminder.title, date: newReminder.date, note: newReminder.note, ...(newReminder.time ? { time: newReminder.time } : {}), ...(newReminder.repeat && newReminder.repeat !== 'none' ? { repeat: newReminder.repeat } : {}) };
       setReminders((rs) => rs.map((x) => x.id === editingReminderId ? r : x));
       devCancel(editingReminderId);
       devSchedule(r);
       setEditingReminderId(null);
       setNewReminder({ title: '', date: '', note: '', time: '', repeat: 'none' });
       setAddingReminder(false); showToast('Reminder updated');
       return;
     }
     const r: Reminder = { id: Date.now(), title: newReminder.title, date: newReminder.date, note: newReminder.note, ...(newReminder.time ? { time: newReminder.time } : {}),      ...(newReminder.repeat && newReminder.repeat !== 'none' ? { repeat: newReminder.repeat } : {}) };

     setReminders((rs) => [...rs, r]);
     devSchedule(r);
     setNewReminder({ title: '', date: '', note: '', time: '', repeat: 'none' });
     setAddingReminder(false); showToast('Reminder set - you will be notified');
   }} onDelete={(id) => { setReminders((rs) => rs.filter((x) => x.id !== id)); devCancel(id); showToast('Reminder removed'); }} onEdit={(r) => {
     setNewReminder({ title: r.title, date: r.date, note: r.note, time: r.time || '', repeat: r.repeat || 'none' });
     setEditingReminderId(r.id);
     setAddingReminder(true);
   }} />;

  else if (activeGrid === 'assets') body = <AssetsScreen ui={ui} assets={assets} setAssets={setAssets} activeCat={activeCat} setActiveCat={setActiveCat} geminiKey={prefs.geminiApiKey} />;
  else if (activeGrid === 'network') body = <NetworkScreen ui={ui} people={people} setPeople={setPeople} activePerson={activePerson} setActivePerson={setActivePerson} geminiKey={prefs.geminiApiKey} notif={prefs.notif} templates={prefs.templates} currency={prefs.currency} />;
   else if (activeGrid === 'expense') body = <ExpenseScreen ui={ui} expenses={expenses} setExpenses={setExpenses} loans={loans} setLoans={setLoans} addingExpense={addingExpense} setAddingExpense={setAddingExpense} newExpense={newExpense} setNewExpense={setNewExpense} onAdd={addOrEditExpense} onDelete={deleteExpense} onEdit={(e) => { setNewExpense({ name: e.name, amount: String(e.amount), due: e.due || '', cat: e.cat || 'Food', recurring: e.recurring || 'One-time', subsc: !!e.subsc }); setEditingExpenseId(e.id); setAddingExpense(true); }} geminiKey={prefs.geminiApiKey} />;

   else if (activeGrid === 'income') body = <IncomeScreen ui={ui} incomes={incomes} expenseTotal={expenseTotal} addingIncome={addingIncome} setAddingIncome={setAddingIncome} newIncome={newIncome} setNewIncome={setNewIncome} onAdd={addOrEditIncome} onDelete={deleteIncome} onEdit={(i) => { setNewIncome({ source: i.source, amount: String(i.amount), cycle: i.cycle, expected: i.expected || '', status: (i.status as 'expected' | 'received') || 'received', subsc: !!i.subsc }); setEditingIncomeId(i.id); setAddingIncome(true); }} onMarkReceived={markIncomeReceived} geminiKey={prefs.geminiApiKey} />;

  else if (activeGrid === 'calculator') body = <CalcTool ui={ui} />;
  else if (activeGrid === 'documents') body = <DocumentsScreen ui={ui} documents={documents} setDocuments={setDocuments} geminiKey={prefs.geminiApiKey} />;
  else if (activeGrid === 'utility') body = <UtilityScreen ui={ui} wallet={wallet} incomes={incomes} expenses={expenses} onChangeMoney={(n) => setWallet((w) => Math.max(0, w + n))} />;

  const headless = activeGrid !== null && (
    (activeGrid === 'books' && activeBook !== null) ||
    (activeGrid === 'network' && activePerson !== null) ||
    (activeGrid === 'reminders' && addingReminder) ||
    (activeGrid === 'expense' && addingExpense) ||
    (activeGrid === 'income' && addingIncome)
  );

  return (
    <Chrome onUtility={() => setActiveGrid(activeGrid === 'utility' ? null : 'utility')}
  avatarUrl={profile.avatar} avatarName={profile.name} onAccount={() => setAccountOpen(true)}
  onTouchStart={onSwipeStart} onTouchMove={onSwipeMove} onTouchEnd={onSwipeEnd} onTouchCancel={onSwipeCancel} onClickCapture={onAppClickCapture}>
      <div className={`content tab-in-${slideDir > 0 ? 'right' : 'left'}`} key={tab}>
        {tab === 'home' && <HomeScreen ui={ui} name={profile.name} netWorth={netWorth} owedToYou={owedToYou} youOwe={youOwe} totalAssets={totalAssets} onTile={openGrid} greeting={greetingNow(language)} />}
        {tab === 'statements' && <StatementsScreen ui={ui} incomes={incomes} expenses={expenses} people={people} assets={assets} />}
        {tab === 'pay' && <PaymentsScreen ui={ui} payApps={payApps} setPayApps={setPayApps} currency={prefs.currency} />}
        {tab === 'ai' && <AIScreen aiMsgs={aiMsgs} setAiMsgs={setAiMsgs} onAsk={aiGet} aiProvider={prefs.aiProvider} setAiProvider={(v) => setPrefs((p) => ({ ...p, aiProvider: typeof v === 'function' ? v(p.aiProvider) : v }))} hasGeminiKey={!!prefs.geminiApiKey} />}
        {tab === 'profile' && <ProfileScreen ui={ui} profile={profile} passwordLock={prefs.passwordLock} onSettings={() => setSettingsOpen(true)} onGuide={() => setGuideOpen(true)} onGuideSettings={() => setGuideSettingsOpen(true)} onSecuritySettings={() => { if ((profile.pin || profile.pattern) && !securityUnlocked) { setSecurityUnlockOpen(true); } else { setSecurityOpen(true); } }} onAvatar={(d) => { setProfile((p) => ({ ...p, avatar: d })); logAudit('Updated profile photo'); }} onAccount={() => setAccountOpen(true)} onTemplates={(k) => setTplOpen(k)} onExport={exportData} />}
      </div>

      {activeGrid && body !== null && (
        <ToolOverlay title={titles[activeGrid]} headless={!!headless} onBack={closeOverlay}>{body}</ToolOverlay>
      )}
      {settingsOpen && <SettingsDrawer ui={ui} s={settings} onClose={() => setSettingsOpen(false)} />}
      {guideOpen && <GuideDrawer onClose={() => setGuideOpen(false)} />}
      {guideSettingsOpen && <GuideSettingsDrawer ui={ui} s={settings} onClose={() => setGuideSettingsOpen(false)} />}
      {auditOpen && <AuditOverlay audit={audit} onClose={() => setAuditOpen(false)} onClear={() => { setAudit([]); showToast('Audit history cleared'); }} />}
      {securityOpen && <SecuritySettingsDrawer ui={ui} s={settings} hasPin={!!profile.pin} onChangePin={() => { setSecurityOpen(false); setTimeout(() => setPinSetup('change'), 30); }} hasPattern={!!profile.pattern} onChangePattern={() => { setSecurityOpen(false); setTimeout(() => setPatternSetup(true), 30); }} onSetRecovery={() => { setSecurityOpen(false); setTimeout(() => { setRecoverySetup(true); }, 30); }} onClose={() => setSecurityOpen(false)} onAudit={() => { setSecurityOpen(false); setTimeout(() => setAuditOpen(true), 30); }} onUnlockApiKey={() => setApiKeyOpen(true)} apiKeyUnlocked={apiKeyUnlocked} geminiApiKey={prefs.geminiApiKey} setGeminiApiKey={(v) => setPrefs((p) => ({ ...p, geminiApiKey: typeof v === 'function' ? v(p.geminiApiKey) : v }))} onBackup={onBackup} onRestoreData={onRestoreData} />}
      {apiKeyOpen && <ApiKeyOverlay onUnlock={() => { setApiKeyUnlocked(true); setApiKeyOpen(false); }} pin={profile.pin || ''} pattern={profile.pattern || ''} hasPin={!!profile.pin} hasPattern={!!profile.pattern} onClose={() => setApiKeyOpen(false)} />}
      {securityUnlockOpen && <ApiKeyOverlay title="Unlock Security" onUnlock={() => { setSecurityUnlocked(true); setSecurityUnlockOpen(false); setTimeout(() => setSecurityOpen(true), 30); }} pin={profile.pin || ''} pattern={profile.pattern || ''} hasPin={!!profile.pin} hasPattern={!!profile.pattern} onClose={() => setSecurityUnlockOpen(false)} />}
      {documentsUnlockOpen && <ApiKeyOverlay title="Unlock Documents" onUnlock={() => { setDocumentsUnlocked(true); setDocumentsUnlockOpen(false); setTimeout(() => openGrid('documents'), 30); }} pin={profile.pin || ''} pattern={profile.pattern || ''} hasPin={!!profile.pin} hasPattern={!!profile.pattern} onClose={() => setDocumentsUnlockOpen(false)} />}
      {tplOpen && <TemplateDrawer kind={tplOpen} templates={(settings as any).templates} onChange={(t: any) => { if ((prefs as any).setTemplates) (prefs as any).setTemplates(t); else (settings as any).setTemplates && (settings as any).setTemplates(t); ui.showToast('Template saved'); }} onClose={() => setTplOpen(null)} currency={prefs.currency} />}
      {prefs.guideOn && !guideOpen && (
        <FloatingGuide
          style={guideStyleObj}
          name={guideName}
          onOpen={() => { setGuidePanelCtx(guideCtx); setGuidePanelOpen(true); }}
          bubble={guidePanelOpen ? null : guideTip}
          onDismissBubble={() => setGuideTip(null)}
          pos={guidePos}
          onPos={setGuidePos}
          hidden={guidePanelOpen}
        />
      )}
      {guidePanelOpen && (
        <GuidePanel
          style={guideStyleObj}
          name={guideName}
          context={guidePanelCtx}
          onClose={() => setGuidePanelOpen(false)}
          onNavigate={(t) => { if (t.grid) openGrid(t.grid); else if (t.tab) goTab(t.tab as 'home' | 'statements' | 'pay' | 'ai' | 'profile'); }}
            onCustomize={() => { setGuidePanelOpen(false); setGuideSettingsOpen(true); }}
        />
      )}
      {accountOpen && <AccountDrawer ui={ui} profile={profile} audit={audit} onClose={() => setAccountOpen(false)} onEdit={(patch) => { setProfile((p) => ({ ...p, ...patch })); const k = Object.keys(patch)[0]; logAudit('Updated ' + (k === 'user' ? 'username' : k)); }} onDelete={() => { setAccountOpen(false); setTimeout(() => setDeleteOpen(true), 50); }} onAvatar={(d) => { setProfile((p) => ({ ...p, avatar: d })); logAudit('Updated profile photo'); }} currency={prefs.currency} />}
      {forgotView && <ForgotRecoveryLock name={profile.name.split(' ')[0]} recoveryCode={profile.recoveryCode || ''} onBack={() => setForgotView(false)} onUnlockDocs={() => {
        setForgotView(false);
        setDocuments([]);
        try { clearAiMsgs(); } catch {}
        try { window.dispatchEvent(new Event('ledgeentry:clear-calc')); } catch {}
        setProfile((p) => ({ ...p, pin: '', pattern: '' }));
        setPrefs((p) => ({ ...p, passwordLock: false }));
        setUnlocked(true);
        try { sessionStorage.setItem('ledgeentry_unlocked', '1'); } catch {}
        showToast('Documents cleared. Set passcode/pattern in Security');
      }} onDeleteAccount={() => { setForgotView(false); setUnlocked(true); try { sessionStorage.setItem('ledgeentry_unlocked', '1'); } catch {}; setTimeout(() => setDeleteOpen(true), 0); }} />}
      {recoverySetup && (
        <div className="modal-back" onClick={() => setRecoverySetup(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ fontSize: 16, display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
              <KeyRound size={16} color="var(--accent)" /> Set / Change recovery code
            </h3>
            <div className="muted" style={{ fontSize: 12.5, marginBottom: 12 }}>Enter an 8-character code (letters/numbers)</div>
            <input className="input block" maxLength={8} placeholder="e.g. ABCD1234" defaultValue={(profile.recoveryCode as any) || ''} onInput={(e) => { const t = e.target as HTMLInputElement; t.value = t.value.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,8); }} id="reccode" />
            <button className="btn accent block" style={{ marginTop: 12 }} onClick={() => {
              const el = document.getElementById('reccode') as HTMLInputElement | null;
              const v = (el?.value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g,'');
              if (v.length !== 8) { showToast('Enter 8 characters'); return; }
              setProfile((p: any) => ({ ...p, recoveryCode: v }));
              setRecoverySetup(false);
              setTimeout(() => setSecurityOpen(true), 30);
              showToast('Recovery code saved');
            }}>Save</button>
            <button className="btn block" style={{ marginTop: 10 }} onClick={() => { setRecoverySetup(false); setTimeout(() => setSecurityOpen(true), 30); }}>Cancel</button>
          </div>
        </div>
      )}
      {deleteOpen && <DeleteModal onClose={() => setDeleteOpen(false)} onConfirm={resetAll} />}
      {pinSetup && <PinSetupModal title={pinSetup === 'set' ? 'Set passcode' : 'Change passcode'} onClose={() => setPinSetup(null)} onSave={onSetPin} />}
      {patternSetup && <PatternSetupModal title={profile.pattern ? 'Change pattern lock' : 'Set pattern lock'} onClose={() => setPatternSetup(false)} onSave={onSetPattern} />}

      <div className="bottom-nav">
        {nav.map(([key, label, icon], idx) => (
          <button key={key} className={`nav-tab ${tab === key ? 'active' : ''} ${navDrag === idx ? 'drop-target' : ''}`} onClick={() => goTab(key)}>
            <span className="nav-ico">{icon}</span>
            {label}
          </button>
        ))}
      </div>

      {toast && (
        <div className="toast"><span className="check"><Check size={12} /></span>{toast}</div>
      )}
    </Chrome>
  );
}

/* ================= SPLASH ================= */

function Splash({ onDone }: { onDone: () => void }) {
  const [hide, setHide] = useState(false);
  const readTheme = () => {
    try {
      const attr = document.documentElement.getAttribute('data-theme');
      if (attr === 'light') return false;
      if (attr === 'dark') return true;
    } catch {}
    try {
      const raw = localStorage.getItem('ledgeentry_prefs');
      if (raw) {
        const p = JSON.parse(raw);
        if (typeof p.darkMode === 'boolean') return p.darkMode;
      }
    } catch {}
    try {
      const all = localStorage;
      for (let i = 0; i < all.length; i++) {
        const k = all.key(i);
        if (!k) continue;
        try {
          const r = all.getItem(k);
          if (r && r.indexOf('darkMode') > -1) {
            try {
              const p = JSON.parse(r);
              if (typeof p.darkMode === 'boolean') return p.darkMode;
            } catch {}
          }
        } catch {}
      }
    } catch {}
    try {
      if (window.matchMedia) {
        if (window.matchMedia('(prefers-color-scheme: light)').matches) return false;
        if (window.matchMedia('(prefers-color-scheme: dark)').matches) return true;
      }
    } catch {}
    return true;
  };
  const [dark, setDark] = useState(() => readTheme());
  useEffect(() => {
    try {
      const read = () => {
        setDark(readTheme());
        try {
          const a = document.documentElement.getAttribute('data-theme');
          if (a === 'light' && dark) setDark(false);
          if (a === 'dark' && !dark) setDark(true);
        } catch {}
      };
      read();
      const id = window.setInterval(read, 10);
      window.addEventListener('storage', read);
      const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
      if (mq && mq.addEventListener) mq.addEventListener('change', read);
      else if (mq && (mq as any).addListener) (mq as any).addListener(read);
      return () => {
        window.clearInterval(id);
        window.removeEventListener('storage', read);
        if (mq && mq.removeEventListener) mq.removeEventListener('change', read);
        else if (mq && (mq as any).removeListener) (mq as any).removeListener(read);
      };
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dark]);
  useEffect(() => {
    const t1 = window.setTimeout(() => setHide(true), 2100);
    const t2 = window.setTimeout(onDone, 2650);
    return () => { window.clearTimeout(t1); window.clearTimeout(t2); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const bg = dark ? '#0A0E16' : '#F7F8FA';
  const ledge = dark ? '#F2F4FF' : '#1F2438';
  const entry = dark ? '#8B98F0' : '#6C7CE0';
  const name = dark ? '#939DC2' : '#3F4566';
  return (
    <div className="splash" style={{ background: bg, transition: 'opacity 550ms ease, background 250ms ease', opacity: hide ? 0 : 1, pointerEvents: hide ? 'none' : 'auto' }}>
      <style>{`
        @keyframes ledgeSlideIn { from { transform: translateX(-42vw); opacity: 0; } to { transform: translateX(0); opacity: 1; } }
        @keyframes entrySlideIn { from { transform: translateX(42vw); opacity: 0; } to { transform: translateX(0); opacity: 1; } }
        .splash { transition: background 200ms ease; }
      `}</style>
      <div className="splash-glow" style={{ opacity: dark ? undefined : 0 }} />
      <div className="splash-center">
        <div className="splash-logo" style={{ animation: 'logoIn .8s cubic-bezier(.22,.61,.36,1) .05s forwards' }}><LeLogo size={112} glow={dark} badge /></div>
        <div className="splash-text" style={{ display: 'flex', gap: 6, alignItems: 'center', justifyContent: 'center', whiteSpace: 'nowrap', filter: dark ? 'none' : 'none' }}>
          <span style={{ color: ledge, fontWeight: 800, fontFamily: "'Sora', sans-serif", transform: 'translateX(-42vw)', opacity: 0, animation: 'ledgeSlideIn 700ms cubic-bezier(.25,.8,.25,1) 80ms forwards', textShadow: dark ? '0 0 18px rgba(139,152,240,0.12)' : 'none' }}>Ledge</span>
          <span style={{ color: entry, fontWeight: 800, fontFamily: "'Sora', sans-serif", transform: 'translateX(42vw)', opacity: 0, animation: 'entrySlideIn 700ms cubic-bezier(.25,.8,.25,1) 80ms forwards' }}>Entry</span>
        </div>
      </div>
      <div className="splash-credit" style={{ animation: 'creditIn .6s ease 900ms forwards' }}>
        <div className="splash-name" style={{ color: name }}>A Personal Finance Tracking App</div>
      </div>
    </div>
  );
}

export default function App() {
  const [boot, setBoot] = useState<Persisted | null>(null);
  const [bootErr, setBootErr] = useState('');
  const [splashDone, setSplashDone] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    (async () => {
      let last: unknown = null;
      for (let i = 0; i < 3; i++) {
        try {
          await openDb();
          const d = await loadAll();
          if (alive) { setBoot(d); setBootErr(''); }
          return;
        } catch (e) {
          last = e;
          await new Promise((r) => window.setTimeout(r, 500));
        }
      }
      if (alive) {
        if (Capacitor.getPlatform() === 'web') {
          setBoot(dbDefaults());
          setBootErr('');
        } else {
          setBootErr('Could not open your saved data. ' + String(last ?? ''));
        }
      }
    })();
    return () => { alive = false; };
  }, [attempt]);

  return (
    <>
      {boot ? <Shell data={boot} /> : (
        <div className="device" style={{ background: '#0A0E16' }}>
          <div className="app" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
            {bootErr ? (
              <div style={{ textAlign: 'center' }}>
                <div className="muted" style={{ fontSize: 12, lineHeight: 1.5, marginBottom: 14 }}>{bootErr}</div>
                <button className="btn primary" onClick={() => { setBootErr(''); setAttempt((n) => n + 1); }}>Retry</button>
              </div>
            ) : (
              <div className="muted" style={{ fontSize: 12 }}>Opening your ledger...</div>
            )}
          </div>
        </div>
      )}
      {!splashDone && <Splash onDone={() => setSplashDone(true)} />}
    </>
  );
}





