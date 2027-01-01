import { useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import {
  Bell, CalendarClock, ChartNoAxesCombined, Check, CheckCheck, ChevronLeft, ChevronRight,
  CircleAlert, CreditCard, Database, Inbox, Megaphone, ShoppingBag, SlidersHorizontal, X,
} from 'lucide-react';
import { useTranslate } from '../../i18n/LanguageProvider';
import { authService, type AuthUser } from '../../services/authService';
import { badgeText, notificationMessageParts, notificationTime, notificationTooltip, pageSize, type NotificationItem } from './inbox';
import { notificationText } from './notificationText';
import { InboxController } from './inboxController';
import { eventRule, notificationPath, openNotification } from './notificationNavigation';

const icons = {
  expiry: [CalendarClock, 'bg-amber-100 text-amber-800'],
  analysis: [ChartNoAxesCombined, 'bg-indigo-100 text-indigo-700'],
  snapshot: [Database, 'bg-sky-100 text-sky-800'],
  settings: [SlidersHorizontal, 'bg-stone-100 text-stone-700'],
  order: [ShoppingBag, 'bg-emerald-100 text-emerald-800'],
  payment: [CreditCard, 'bg-teal-100 text-teal-800'],
  campaign: [Megaphone, 'bg-violet-100 text-violet-700'],
  error: [CircleAlert, 'bg-rose-100 text-rose-700'],
  default: [Bell, 'bg-stone-100 text-stone-600'],
} as const;
const button = 'inline-flex shrink-0 items-center justify-center gap-1 rounded-lg text-xs font-semibold text-[#285b46] hover:bg-[#edf5f0] focus-visible:outline-2 focus-visible:outline-[#356b54] disabled:opacity-45 disabled:hover:bg-transparent';

function Row({ row, user, controller, busy }: {
  row: NotificationItem; user: AuthUser; controller: InboxController; busy: boolean;
}) {
  const t = useTranslate();
  const { title, message, lang } = notificationText(row, t);
  const [Icon, style] = icons[eventRule(row.type)?.group ?? 'default'];
  const linked = !!notificationPath(row, user);
  function follow(current: NotificationItem) {
    const account = authService.getCurrentUser();
    if (!account || account.id !== user.id || account.role !== user.role || account.storeId !== user.storeId) return;
    const path = notificationPath(current, account);
    if (path) {
      controller.close();
      openNotification(path);
    }
  }

  return <li className={`flex items-start gap-1 pr-2 ${row.isRead ? 'bg-white' : 'bg-[#f0f7fc]'}`}>
    <button type="button" disabled={busy || (!linked && row.isRead)}
      onClick={() => void controller.mark(row, linked ? follow : undefined)}
      className="flex min-w-0 flex-1 items-start gap-3 rounded-lg py-4 pl-4 pr-1 text-left enabled:hover:bg-black/[.025] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#356b54]">
      <span className={`grid size-9 shrink-0 place-items-center rounded-full ${style}`}><Icon size={18} aria-hidden="true" /></span>
      <span className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
        <span className={`block text-sm leading-5 text-[#192e26] ${row.isRead ? 'font-medium' : 'font-bold'}`}>
          {!row.isRead && <span className="sr-only">{t('notice.unreadMark')}</span>}<span lang={lang}>{title}</span>
        </span>
        <span lang={lang} className="mt-1 block text-[13px] leading-5 text-[#465750]">
          {notificationMessageParts(message, t.language).map(part => part.date
            ? <span key={part.key} className="whitespace-nowrap">{part.text}</span>
            : part.text)}
        </span>
        <time className="mt-1.5 block text-xs text-[#5d6d66]" dateTime={row.createdAt}
          title={notificationTooltip(row.createdAt, t.language)}>{notificationTime(row.createdAt, undefined, t.language)}</time>
      </span>
    </button>
    {!row.isRead ? <button type="button" disabled={busy} aria-label={t('notice.markNamed', { title })} title={t('notice.mark')}
      className={`${button} group mt-1.5 size-10`} onClick={() => void controller.mark(row)}>
      <span className="size-2 rounded-full bg-[#2476b0] group-hover:hidden group-focus-visible:hidden" />
      <Check aria-hidden="true" size={17} className="hidden group-hover:block group-focus-visible:block" />
    </button> : <span className="w-10" />}
  </li>;
}

export function InboxPanel({ controller, user, id, trigger }: {
  controller: InboxController; user: AuthUser; id: string; trigger: RefObject<HTMLButtonElement | null>;
}) {
  const t = useTranslate();
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot, controller.snapshot);
  const { unreadOnly, count, page, data, writing, loadError, writeError } = state;
  const pages = Math.ceil((data?.totalElements ?? 0) / pageSize);
  const panel = useRef<HTMLElement>(null);
  const close = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const element = panel.current!;
    const anchorButton = trigger.current!;
    const position = () => {
      const anchor = anchorButton.getBoundingClientRect();
      const mobile = window.innerWidth < 500;
      const top = mobile ? 12 : Math.max(12, Math.min(anchor.bottom + 16, window.innerHeight - 320));
      element.style.top = top + 'px';
      const right = Math.min(window.innerWidth - element.offsetWidth - 12, window.innerWidth - anchor.right - 48);
      element.style.right = (mobile ? 12 : Math.max(12, right)) + 'px';
      element.style.maxHeight = `min(640px, calc(100dvh - ${top + 12}px))`;
    };
    const outside = (event: Event) => {
      if (event.target instanceof Node && !element.contains(event.target) && !anchorButton.contains(event.target)) controller.close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { controller.close(); anchorButton.focus(); }
    };
    const closePanel = () => controller.close();
    position();
    close.current?.focus({ preventScroll: true });
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position);
    window.addEventListener('popstate', closePanel);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position);
      window.removeEventListener('popstate', closePanel);
    };
  }, [trigger, controller]);

  return <section ref={panel} id={id} role="dialog" aria-label={t('notice.title')} lang={t.language}
    className="fixed z-[1000] flex w-[min(408px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-[#dfe5df] bg-white font-sans text-[#1e3a2f] shadow-[0_12px_48px_rgba(21,47,38,.17)]">
    <div className="shrink-0 border-b border-[#e4e8e4] px-4 pt-3">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold tracking-tight">{t('notice.title')}</h2>
        <button className={`${button} -mr-2 size-10`} ref={close} type="button" aria-label={t('notice.close')}
          onClick={() => { controller.close(); trigger.current?.focus(); }}><X size={19} /></button>
      </div>
      <div className="flex items-center justify-between gap-1">
        <div className="flex gap-3" role="group" aria-label={t('notice.filter')}>
          {(['notice.all', 'notice.unread'] as const).map((label, index) => {
            const active = unreadOnly === Boolean(index);
            return <button type="button" key={label} aria-pressed={active} disabled={writing}
              onClick={() => { if (!active) controller.show(!unreadOnly); }}
              className={`h-11 min-w-9 whitespace-nowrap border-b-2 text-sm font-semibold focus-visible:outline-2 ${active ? 'border-[#286349] text-[#20513e]' : 'border-transparent text-[#63736c] hover:text-[#20513e]'}`}>{t(label)}</button>;
          })}
        </div>
        <button type="button" className={`${button} -mr-1 min-h-10 px-1`} disabled={writing || count === 0 || count === null}
          onClick={() => void controller.mark()}><CheckCheck size={16} aria-hidden="true" />{t('notice.markAll')}</button>
      </div>
    </div>
    {writeError && <p role="alert" className="bg-rose-50 px-4 py-3 text-sm text-rose-800">{t('notice.markFailed')}</p>}
    {loadError && <div role="alert" className="flex flex-wrap items-center justify-between gap-1 bg-amber-50 px-4 py-3 text-sm text-amber-950">
      {t('notice.failed')}<button type="button" className={`${button} min-h-10 px-2 underline`} disabled={writing}
        onClick={() => void controller.refresh()}>{t('common.tryAgain')}</button>
    </div>}
    <div key={`${page}:${unreadOnly}`} className="min-h-0 overflow-y-auto overscroll-contain" aria-busy={writing || (!data && !loadError)}>
      {!data ? !loadError && <div role="status" aria-label={t('notice.loading')} className="space-y-6 p-5 motion-safe:animate-pulse">
        {[1, 2, 3].map(n => <div key={n} className="flex gap-3"><div className="size-9 rounded-full bg-stone-100" />
          <div className="flex-1 space-y-2"><div className="h-3 w-2/3 rounded bg-stone-200" /><div className="h-3 rounded bg-stone-100" /><div className="h-3 w-1/3 rounded bg-stone-100" /></div></div>)}
      </div> : !data.items.length ? <div role="status" className="grid justify-items-center gap-3 py-16 text-sm font-medium text-[#56685f]">
        {unreadOnly ? <CheckCheck size={30} /> : <Inbox size={30} />}{t(unreadOnly ? 'notice.allRead' : 'notice.empty')}
      </div> : <ul className="divide-y divide-[#e5ebe7]">
        {data.items.map(row => <Row key={row.notificationId} row={row} controller={controller} user={user} busy={writing} />)}
      </ul>}
    </div>
    {pages > 1 && <nav className="flex shrink-0 items-center justify-between border-t border-[#e4e8e4] px-3 py-1" aria-label={t('notice.pages')}>
      <button type="button" className={`${button} h-10 px-1`} disabled={writing || !page} onClick={() => controller.show(unreadOnly, page - 1)}><ChevronLeft size={16} />{t('common.previous')}</button>
      <span className="text-xs tabular-nums">{page + 1} / {pages}</span>
      <button type="button" className={`${button} h-10 px-1`} disabled={writing || page + 1 >= pages} onClick={() => controller.show(unreadOnly, page + 1)}>{t('common.next')}<ChevronRight size={16} /></button>
    </nav>}
  </section>;
}

function ScopedBell({ user }: { user: AuthUser }) {
  const t = useTranslate();
  const [controller] = useState(() => new InboxController());
  const { open, count } = useSyncExternalStore(controller.subscribe, controller.snapshot, controller.snapshot);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    const visible = () => document.visibilityState === 'visible';
    const stop = controller.start(visible());
    const change = () => controller.visibility(visible());
    document.addEventListener('visibilitychange', change);
    return () => { document.removeEventListener('visibilitychange', change); stop(); };
  }, [controller]);

  return <>
    <button ref={trigger} type="button" aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
      aria-label={count === null ? t('notice.title') : t('notice.titleUnread', { amount: count })}
      className={`${button} relative size-10 rounded-full ${open ? 'bg-[#e3efe8]' : ''}`}
      onClick={() => open ? controller.close() : controller.show()}>
      <Bell size={21} aria-hidden="true" />
      {!!count && <span aria-hidden="true" className="absolute -right-1 top-0 min-w-[18px] rounded-full border-2 border-white bg-[#c73635] px-1 text-[10px] font-bold leading-[15px] text-white">{badgeText(count)}</span>}
    </button>
    {open && createPortal(<InboxPanel id={id} controller={controller} trigger={trigger} user={user} />, document.body)}
  </>;
}

export function NotificationBell() {
  const { status, user, attention } = useSyncExternalStore(authService.subscribe, authService.getSnapshot, authService.getSnapshot);
  if (status !== 'authenticated' || !user || attention) return null;
  return <ScopedBell key={JSON.stringify([authService.getSessionId(), user.id, user.role, user.storeId])} user={user} />;
}
