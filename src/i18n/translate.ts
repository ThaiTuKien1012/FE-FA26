import { createElement, Fragment, type ReactNode } from 'react';
import { messages } from './messages';

export type Language = 'en' | 'vi';
export type MessageKey = keyof typeof messages;

type Names<S extends string> = S extends `${string}{${infer Name}}${infer Rest}` ? Name | Names<Rest> : never;
type ParamNames<E> = E extends string ? Names<E>
  : E extends { one: infer One extends string; other: infer Other extends string } ? 'count' | Names<One> | Names<Other>
  : never;
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

/** Keys whose two languages do not use the same {parameters}. This must stay `never`. */
type Different = { [K in MessageKey]: (typeof messages)[K] extends readonly [infer En, infer Vi]
  ? Same<ParamNames<En>, ParamNames<Vi>> extends true ? never : K
  : K }[MessageKey];
const sameParameters: [Different] extends [never] ? true : Different = true;
void sameParameters;

type Value = string | number;
export type MessageParams<K extends MessageKey> = { [P in ParamNames<(typeof messages)[K][0]>]: P extends 'count' ? number : Value };
/** Keys of sentences that take no parameter. */
export type PlainKey = { [K in MessageKey]: [ParamNames<(typeof messages)[K][0]>] extends [never] ? K : never }[MessageKey];
type KeyWithParams = Exclude<MessageKey, PlainKey>;
/** A text kept in state or returned by a rule: what to say, not how it reads. It is translated when it is drawn. */
export type Text = PlainKey | { [K in KeyWithParams]: { key: K; params: MessageParams<K> } }[KeyWithParams]
  | { key: 'checkout.staleAnd' | 'checkout.reviewCart' | 'checkout.chooseAgain'; problem: Text }
  /** The server's own English words, and the key that says the same in another language. */
  | { server: string; key: PlainKey };

/** Keeps what the server says for an English page; without words from the server the key is enough. */
export const serverText = (server: unknown, key: PlainKey): Text => typeof server === 'string' && server ? { server, key } : key;

type Arguments<K extends MessageKey> = K extends PlainKey ? [] : [params: MessageParams<K>];

const INDEX = { en: 0, vi: 1 } as const;

function template(language: Language, key: MessageKey, params?: Record<string, unknown>): string {
  const entry: string | { one: string; other: string } = messages[key][INDEX[language]];
  if (typeof entry === 'string') return entry;
  return params?.count === 1 ? entry.one : entry.other;
}

export interface Translate {
  <K extends MessageKey>(key: K, ...params: Arguments<K>): string;
  language: Language;
  /** Draws a text that was kept as a code. */
  of(text: Text): string;
  /** A sentence with elements in it, such as a name in bold. */
  rich<K extends KeyWithParams>(key: K, params: Record<keyof MessageParams<K>, ReactNode>): ReactNode[];
}

function create(language: Language): Translate {
  const write = (key: MessageKey, params?: Record<string, unknown>) =>
    template(language, key, params).replace(/\{(\w+)\}/g, (_, name: string) => String(params?.[name]));
  const of = (text: Text): string => typeof text === 'string' ? write(text)
    : 'server' in text ? language === 'en' ? text.server : write(text.key)
    : 'problem' in text ? write(text.key, { problem: of(text.problem) }) : write(text.key, text.params);
  return Object.assign(write as <K extends MessageKey>(key: K, ...params: Arguments<K>) => string, {
    language,
    of,
    rich: (key: MessageKey, params: Record<string, ReactNode>) => template(language, key, params)
      .split(/\{(\w+)\}/).map((part, index) => {
        const value = index % 2 ? params[part] : part;
        return typeof value === 'object' ? createElement(Fragment, { key: index }, value) : value;
      }).filter(part => part !== ''),
  }) as Translate;
}

/** One translator per language, always the same object, so it is safe in effect dependencies. */
export const translators: Record<Language, Translate> = { en: create('en'), vi: create('vi') };
export const english = translators.en;

/** For a code that comes from outside, such as another tab. */
export const isPlainKey = (value: unknown): value is PlainKey =>
  typeof value === 'string' && Object.hasOwn(messages, value) && !/\{\w+\}/.test(JSON.stringify(messages[value as MessageKey]));
