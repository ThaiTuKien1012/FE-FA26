import { createContext, useContext, useLayoutEffect, useSyncExternalStore, type ReactNode } from 'react';
import { createLanguageStore, createSurfaceStore } from './languageStore';
import { english, translators, type Translate } from './translate';

const storage = () => window.localStorage;
export const languageStore = createLanguageStore(storage, typeof window === 'undefined' ? undefined : window);
const surfaceStore = createSurfaceStore(storage, () => typeof window === 'undefined' ? '/' : window.location.pathname);

/** English unless a customer page says otherwise, so staff pages and shared parts need no care. */
const TranslateContext = createContext<Translate>(english);
export const useTranslate = () => useContext(TranslateContext);

export const useLanguage = () => useSyncExternalStore(languageStore.subscribe, languageStore.get, languageStore.get);

type PageTitle = 'title.app' | 'title.customer';
function writeDocument(t: Translate, title: PageTitle) {
  document.documentElement.lang = t.language;
  document.title = t(title);
}

/** Before the first paint: the saved language shows at once. */
export function prepareDocument() {
  writeDocument(surfaceStore.get() === 'customer' ? translators[languageStore.get()] : english, 'title.app');
}

/** Everything of one page. Only a customer page follows the chosen language. */
export function PageLanguage({ customer, title = 'title.app', children }: { customer: boolean; title?: PageTitle; children: ReactNode }) {
  const language = useLanguage();
  const t = customer ? translators[language] : english;
  useLayoutEffect(() => { surfaceStore.set(customer ? 'customer' : 'staff'); }, [customer]);
  useLayoutEffect(() => { writeDocument(t, title); }, [t, title]);
  return <TranslateContext.Provider value={t}>{children}</TranslateContext.Provider>;
}

/** The session screens around the page: they speak the language of the page they cover. */
export function SessionLanguage({ children }: { children: (t: Translate) => ReactNode }) {
  const language = useLanguage();
  const surface = useSyncExternalStore(surfaceStore.subscribe, surfaceStore.get, surfaceStore.get);
  const t = surface === 'customer' ? translators[language] : english;
  useLayoutEffect(() => {
    document.documentElement.lang = t.language;
    // Without a page under it, nothing else renames the browser tab. A title that the page chose stays.
    if (Object.values(translators).some(language => language('title.app') === document.title)) document.title = t('title.app');
  }, [t]);
  return <TranslateContext.Provider value={t}>{children(t)}</TranslateContext.Provider>;
}
