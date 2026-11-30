import { describe, expect, it } from 'vitest';
import {
  captureHubRef, clearHubRef, normalizeRefCode, partnerPathBase, partnerTokenFromPath, readHubPartnerToken, readHubRef,
} from './partner';

const memoryStorage = () => {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
  };
};
const cookieDoc = () => {
  const jar = new Map<string, string>();
  return {
    get cookie() { return [...jar].map(([k, v]) => `${k}=${v}`).join('; '); },
    set cookie(raw: string) {
      const [pair, ...attrs] = raw.split(';');
      const [k, v] = pair.split('=');
      if (attrs.some((a) => a.trim() === 'Max-Age=0')) jar.delete(k.trim()); else jar.set(k.trim(), v);
    },
  };
};
const TOKEN = 'a'.repeat(64);

describe('convite de parceiro', () => {
  it('lê o token da rota no host do Hub e no system', () => {
    expect(partnerTokenFromPath(`/parceiro/${TOKEN}`)).toBe(TOKEN);
    expect(partnerTokenFromPath(`/hub/parceiro/${TOKEN.toUpperCase()}/`)).toBe(TOKEN);
    expect(partnerTokenFromPath('/parceiro/curto')).toBeNull();
    expect(partnerTokenFromPath(`/outra/parceiro/${TOKEN}`)).toBeNull();
    expect(partnerPathBase(`/hub/parceiro/${TOKEN}`)).toBe('/hub/');
    expect(partnerPathBase(`/parceiro/${TOKEN}`)).toBe('/');
  });
  it('guarda o token para depois do login e recusa lixo guardado', () => {
    const s = memoryStorage();
    expect(readHubPartnerToken(`/parceiro/${TOKEN}`, s)).toBe(TOKEN);
    expect(readHubPartnerToken('/', s)).toBe(TOKEN);
    s.setItem('wisewolf.hub.partner', 'xyz');
    expect(readHubPartnerToken('/', s)).toBeNull();
  });
});

describe('indicação (?ref=) por primeiro toque', () => {
  it('normaliza e recusa código inválido', () => {
    expect(normalizeRefCode(' JoAo2026 ')).toBe('joao2026');
    expect(normalizeRefCode('a b')).toBeNull();
    expect(normalizeRefCode('<script>')).toBeNull();
    expect(normalizeRefCode('abc')).toBeNull();
  });
  it('o primeiro código fica; um segundo ?ref= não troca', () => {
    const s = memoryStorage(); const d = cookieDoc();
    expect(captureHubRef('?ref=primeiro', s, d)).toBe('primeiro');
    expect(captureHubRef('?ref=segundo', s, d)).toBe('primeiro');
    expect(readHubRef(s, d)).toBe('primeiro');
  });
  it('sobrevive só no cookie (aba nova) e volta ao sessionStorage', () => {
    const d = cookieDoc();
    captureHubRef('?ref=primeiro', memoryStorage(), d);
    const novaAba = memoryStorage();
    expect(captureHubRef('?ref=outro', novaAba, d)).toBe('primeiro');
    expect(novaAba.getItem('wisewolf.hub.ref')).toBe('primeiro');
  });
  it('código inválido não apaga nem grava nada', () => {
    const s = memoryStorage(); const d = cookieDoc();
    expect(captureHubRef('?ref=%3Cx%3E', s, d)).toBeNull();
    expect(readHubRef(s, d)).toBeNull();
  });
  it('limpa os dois lugares depois que o servidor grava', () => {
    const s = memoryStorage(); const d = cookieDoc();
    captureHubRef('?ref=primeiro', s, d);
    clearHubRef(s, d);
    expect(readHubRef(s, d)).toBeNull();
  });
});
