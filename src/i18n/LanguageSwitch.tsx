import { languageStore, useLanguage, useTranslate } from './LanguageProvider';
import type { Language } from './translate';
import './language-switch.css';

const LANGUAGES: readonly Language[] = ['en', 'vi'];

/** "EN | VI". Where there is no room for both, one button offers the other language and keeps the focus. */
export function LanguageSwitch() {
  const t = useTranslate();
  const language = useLanguage();
  const other: Language = language === 'en' ? 'vi' : 'en';
  return <div className="language-switch" role="group" aria-label={t('language.label')}>
    {LANGUAGES.map(value => <button key={value} type="button" className="language-choice" lang={value} aria-label={t(`language.${value}`)}
      aria-pressed={language === value} onClick={() => languageStore.set(value)}>{value.toUpperCase()}</button>)}
    <button type="button" className="language-other" lang={other} aria-label={t(`language.${other}`)} onClick={() => languageStore.set(other)}>{other.toUpperCase()}</button>
  </div>;
}
